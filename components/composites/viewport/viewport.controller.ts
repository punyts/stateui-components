import { isReported, report } from '@punyts/core';
import type { ControllerContext } from '@punyts/stateui';
import { isLeftToViewport } from '../shared/gestures/gestures.js';

interface CommandHost {
    commands?: Record<string, (value: unknown, payload: unknown) => void>;
}

interface View {
    x: number;
    y: number;
    zoom: number;
}

interface Box {
    x: number;
    y: number;
    width: number;
    height: number;
}

/** A press that may become a pan, or a pinch of two pointers */
interface Gesture {
    readonly pointers: Map<number, { x: number; y: number }>;
    /** Where the gesture started and the view then, for a pan */
    startX: number;
    startY: number;
    start: View;
    /** The distance and middle of the two pointers when the pinch started */
    distance: number;
    middle: { x: number; y: number };
    moved: boolean;
    /** The gesture started on the empty area, not on the content */
    empty: boolean;
    /** Two pointers were down at some point: the gesture pinched */
    pinched: boolean;
}

/** How far a pointer moves before a press becomes a pan, in pixels */
const SLOP = 4;
/** The factor of one zoom step */
const STEP = 1.25;
/** The space kept around the content by `fit` and around a box by `lookAt`, in pixels */
const MARGIN = 24;
/** How far an arrow key pans, in pixels */
const NUDGE = 40;
/** Elements a press acts on itself, so it never starts a pan */
const FIELDS = 'input, select, textarea, [contenteditable]';
/**
 * Content that takes the pointer itself, marked by its component: `data-own-gestures="drag"` keeps presses and drags (a
 * card a `board` moves), `"all"` the wheel as well (a live `embeddedApp`, whose app scrolls). Marked content may leave
 * one press to the viewport (`leaveToViewport`), such as a board's press on no card
 */
const OWN_DRAGS = '[data-own-gestures]';
const OWN_WHEEL = '[data-own-gestures="all"]';

/** What a press, drag, pinch or wheel was decided to be, and who takes it */
const GESTURES = 'stateui-components.gestures';
/** The view settling after a gesture or a command */
const VIEW = 'stateui-components.viewport';

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const finite = (value: unknown, fallback: number): number => (typeof value === 'number' && Number.isFinite(value) ? value : fallback);

/** A box from a command's value, or from the `box` of the event that ran it (a `treeDiagram`'s `select` and `open`) */
function boxOf(value: unknown, payload: unknown): Box | undefined {
    for (const candidate of [value, isRecord(payload) ? payload['box'] : undefined, payload]) {
        if (!isRecord(candidate)) continue;
        const [x, y, width, height] = ['x', 'y', 'width', 'height'].map((name) => candidate[name]);
        if ([x, y, width, height].every((number) => typeof number === 'number' && Number.isFinite(number))) return { x, y, width, height } as Box;
    }
    return undefined;
}

/**
 * Pans and zooms its `content` with one transform. The view is state: `x` and `y` are where the content's origin stands
 * in the viewport, in pixels, and `zoom` its scale, kept between `minZoom` and `maxZoom`; a document links them to keep
 * the view, and any write to them moves it. A drag pans (it starts once the pointer has moved a few pixels, so a press
 * on the content still reaches it, and the click that ends a drag does not); a wheel pans, and with Ctrl (a trackpad's
 * pinch) zooms around the pointer; two fingers pinch and pan. With the viewport focused the arrows pan, + and - zoom and
 * 0 resets. Content that takes the pointer itself is left alone: a press inside an element marked `data-own-gestures`
 * never pans, and with `data-own-gestures="all"` neither does the wheel. A drag selects no text and drags nothing out of the content. While a gesture runs the view is written at most once a frame, and `change` ({ x, y, zoom }) is raised when
 * it ends, and after each command. A press on the empty area, not the content, that does not pan raises `press`.
 * With `hand` on (a held Space, a hand tool) every press pans: the content, marked or not, gets neither the press nor
 * the click after it, and the focus stays where it was. The wheel is the viewport's too, over content with its own
 * gestures as well: it pans, and with Ctrl it zooms.
 *
 * `inset` ({ top, right, bottom, left } in pixels) is the part of the viewport something covers, such as a floating
 * panel: the commands work in the area it leaves free. `zoomIn` and `zoomOut` zoom by a step around the middle of that
 * area, `zoomReset` to 1; `fit` (a number value: the margin) shows the whole content, at most at zoom 1; `lookAt` brings
 * a box of the content ({ x, y, width, height }, the value or the `box` of the event's payload) into view, moving as
 * little as it can and keeping the zoom; `center` puts such a box in the middle of that area at the zoom it has. The
 * content is measured at its own size (`offsetWidth`, `offsetHeight`)
 */
export default function controller({ element, store, basePath }: ControllerContext) {
    const read = (name: string): unknown => store.get<unknown>(`${basePath}.${name}`);
    const part = (selector: string): HTMLElement | null => element.shadowRoot?.querySelector<HTMLElement>(selector) ?? null;
    /** Whether the event's target is in content of this viewport that matches `selector`: what holds the viewport itself (a live `embeddedApp` its page runs in) does not count */
    const inside = (event: Event, selector: string): boolean => {
        for (const target of event.composedPath()) {
            if (target === element) return false;
            if (target instanceof Element && target.matches(selector)) return true;
        }
        return false;
    };
    const limits = (): { min: number; max: number } => {
        const min = Math.max(0.01, finite(read('minZoom'), 0.1));
        return { min, max: Math.max(min, finite(read('maxZoom'), 4)) };
    };
    const clampZoom = (zoom: number): number => {
        const { min, max } = limits();
        return Math.min(max, Math.max(min, zoom));
    };
    const view = (): View => ({ x: finite(read('x'), 0), y: finite(read('y'), 0), zoom: clampZoom(finite(read('zoom'), 1)) });
    let disposed = false;
    let pending: View | undefined;
    let frame = 0;
    let gesture: Gesture | undefined;
    let swallowClick = false;
    let wheelEnd: ReturnType<typeof setTimeout> | undefined;

    const write = (next: View): void => {
        const now = view();
        const round = (value: number): number => Math.round(value * 100) / 100;
        const values: [keyof View, number][] = [['x', round(next.x)], ['y', round(next.y)], ['zoom', Math.round(clampZoom(next.zoom) * 10000) / 10000]];
        for (const [name, value] of values) {
            if (now[name] !== value || read(name) !== value) store.set(`${basePath}.${name}`, value);
        }
    };
    /** Writes the view on the next frame: a gesture moves it many times a frame */
    const later = (next: View): void => {
        pending = next;
        if (frame !== 0) return;
        frame = requestAnimationFrame(() => {
            frame = 0;
            if (pending !== undefined && !disposed) write(pending);
            pending = undefined;
        });
    };
    const flush = (): void => {
        if (frame !== 0) cancelAnimationFrame(frame);
        frame = 0;
        if (pending !== undefined) write(pending);
        pending = undefined;
    };
    const raise = (cause: string): void => {
        if (isReported(VIEW)) report(VIEW, 'Settled the view of %s after %s at zoom %s', [basePath, cause, view().zoom]);
        element.dispatchEvent(new CustomEvent('change', { detail: view(), bubbles: true, composed: true }));
    };
    const current = (): View => pending ?? view();

    /** The viewport's box on the screen and the area `inset` leaves free in it, in viewport pixels */
    const area = (): { rect: DOMRect; left: number; top: number; width: number; height: number } => {
        const rect = (part('.viewport') ?? element).getBoundingClientRect();
        const inset = read('inset');
        const side = (name: string): number => Math.max(0, isRecord(inset) ? finite(inset[name], 0) : 0);
        const left = side('left');
        const top = side('top');
        return { rect, left, top, width: Math.max(1, rect.width - left - side('right')), height: Math.max(1, rect.height - top - side('bottom')) };
    };
    /** The view zoomed to `zoom` with the point `px`, `py` of the viewport staying where it is */
    const zoomAround = (from: View, zoom: number, px: number, py: number): View => {
        const next = clampZoom(zoom);
        const factor = next / from.zoom;
        return { x: px - (px - from.x) * factor, y: py - (py - from.y) * factor, zoom: next };
    };
    const middle = (): { x: number; y: number } => {
        const free = area();
        return { x: free.left + free.width / 2, y: free.top + free.height / 2 };
    };
    const zoomBy = (factor: number): void => {
        const at = middle();
        const from = current();
        write(zoomAround(from, from.zoom * factor, at.x, at.y));
        raise('a zoom');
    };

    const fit = (value: unknown): void => {
        const content = part('.world');
        if (content === null) return;
        const width = content.offsetWidth;
        const height = content.offsetHeight;
        if (width <= 0 || height <= 0) return;
        const margin = Math.max(0, finite(value, MARGIN));
        const free = area();
        const zoom = clampZoom(Math.min(1, (free.width - 2 * margin) / width, (free.height - 2 * margin) / height));
        write({ x: free.left + (free.width - width * zoom) / 2, y: free.top + (free.height - height * zoom) / 2, zoom });
        raise('fit');
    };

    /** Moves the view as little as it can for the box to stand inside the free area, its leading edges first */
    const lookAt = (value: unknown, payload: unknown): void => {
        const box = boxOf(value, payload);
        if (box === undefined) return;
        const free = area();
        const now = current();
        const shift = (start: number, size: number, areaStart: number, areaSize: number): number => {
            const low = areaStart + MARGIN;
            const high = areaStart + areaSize - MARGIN;
            if (start < low || size > high - low) return low - start;
            if (start + size > high) return high - (start + size);
            return 0;
        };
        const dx = shift(now.x + box.x * now.zoom, box.width * now.zoom, free.left, free.width);
        const dy = shift(now.y + box.y * now.zoom, box.height * now.zoom, free.top, free.height);
        if (dx === 0 && dy === 0) return;
        write({ x: now.x + dx, y: now.y + dy, zoom: now.zoom });
        raise('lookAt');
    };

    /** Puts the box in the middle of the free area at the zoom it has; a box larger than the area keeps its leading edges in view */
    const center = (value: unknown, payload: unknown): void => {
        const box = boxOf(value, payload);
        if (box === undefined) return;
        const free = area();
        const now = current();
        const place = (start: number, size: number, areaStart: number, areaSize: number): number =>
            size + 2 * MARGIN > areaSize ? areaStart + MARGIN - start * now.zoom : areaStart + (areaSize - size) / 2 - start * now.zoom;
        const x = place(box.x, box.width * now.zoom, free.left, free.width);
        const y = place(box.y, box.height * now.zoom, free.top, free.height);
        if (x === now.x && y === now.y) return;
        write({ x, y, zoom: now.zoom });
        raise('center');
    };

    const host = element as Element & CommandHost;
    host.commands = {
        zoomIn: () => zoomBy(STEP),
        zoomOut: () => zoomBy(1 / STEP),
        zoomReset: () => zoomBy(1 / current().zoom),
        fit: (value) => fit(value),
        lookAt: (value, payload) => lookAt(value, payload),
        center: (value, payload) => center(value, payload)
    };

    /** The click that ends a pan is the pan's, not the content's, and with `hand` on every click is */
    const onClickCapture = (event: Event): void => {
        if (!swallowClick && read('hand') !== true) return;
        swallowClick = false;
        event.stopPropagation();
        event.preventDefault();
    };
    element.addEventListener('click', onClickCapture, true);

    /** A drag pans: it never drags a link, an image or a picture out of the content */
    const onDragStart = (event: Event): void => {
        if (read('pannable') !== false) event.preventDefault();
    };
    element.addEventListener('dragstart', onDragStart, true);

    const local = (event: PointerEvent | WheelEvent): { x: number; y: number } => {
        const rect = area().rect;
        return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    };
    const pinchOf = (pointers: Map<number, { x: number; y: number }>): { distance: number; middle: { x: number; y: number } } => {
        const [a, b] = [...pointers.values()] as [{ x: number; y: number }, { x: number; y: number }];
        return { distance: Math.hypot(a.x - b.x, a.y - b.y), middle: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
    };
    /** Starts the gesture again from where it is: when a second finger comes or one of two lifts */
    const restart = (state: Gesture): void => {
        state.start = current();
        const first = [...state.pointers.values()][0];
        if (first !== undefined) {
            state.startX = first.x;
            state.startY = first.y;
        }
        if (state.pointers.size === 2) Object.assign(state, pinchOf(state.pointers));
    };
    /**
     * The window follows the pointers of an open gesture too: a pointer the viewport has not captured (it captures one
     * only once a drag starts, and the browser may refuse) can move onto content over the canvas, a panel, at once, and
     * be lifted there. Each event may then come twice, through the viewport and the window; both handlers take that
     */
    const ownWindow = element.ownerDocument.defaultView;
    const follow = (on: boolean): void => {
        const listeners: [string, (event: PointerEvent) => void][] = [['pointermove', onPointerMove], ['pointerup', onPointerEnd], ['pointercancel', onPointerEnd]];
        for (const [type, listener] of listeners) {
            if (on) ownWindow?.addEventListener(type, listener as EventListener, true);
            else ownWindow?.removeEventListener(type, listener as EventListener, true);
        }
    };
    /** A pointer moved: past the slop a press becomes a pan (capturing the pointer), and two pointers pinch */
    const onPointerMove = (event: PointerEvent): void => {
        const state = gesture;
        if (state === undefined || !state.pointers.has(event.pointerId)) return;
        const at = local(event);
        state.pointers.set(event.pointerId, at);
        if (state.pointers.size >= 2) {
            const pinch = pinchOf(state.pointers);
            const zoomed = zoomAround(state.start, state.start.zoom * (pinch.distance / Math.max(1, state.distance)), state.middle.x, state.middle.y);
            state.moved = true;
            later({ ...zoomed, x: zoomed.x + pinch.middle.x - state.middle.x, y: zoomed.y + pinch.middle.y - state.middle.y });
            return;
        }
        const dx = at.x - state.startX;
        const dy = at.y - state.startY;
        if (!state.moved && Math.hypot(dx, dy) < SLOP) return;
        if (!state.moved) {
            state.moved = true;
            try {
                part('.viewport')?.setPointerCapture(event.pointerId);
            } catch (error) {
                //a pointer the browser does not let it capture: the pan goes on, followed through the window
                if (isReported(GESTURES)) report(GESTURES, 'Could not capture the pointer of a pan in %s: %s', [basePath, error instanceof Error ? error.name : 'unknown']);
            }
            part('.viewport')?.setAttribute('data-panning', '');
            if (isReported(GESTURES)) report(GESTURES, 'Started a pan in %s by %s', [basePath, event.pointerType || 'pointer']);
        }
        later({ x: state.start.x + dx, y: state.start.y + dy, zoom: state.start.zoom });
    };
    /** A pointer lifted or lost: it leaves the gesture, and the last one ends it, as a press, a pan or a pinch */
    const onPointerEnd = (event: PointerEvent): void => {
        const state = gesture;
        if (state === undefined || !state.pointers.delete(event.pointerId)) return;
        if (state.pointers.size > 0) {
            restart(state);
            return;
        }
        gesture = undefined;
        follow(false);
        part('.viewport')?.removeAttribute('data-panning');
        if (!state.moved) {
            if (isReported(GESTURES)) report(GESTURES, 'Took a press in %s as %s', [basePath, state.empty ? 'a press on the empty area' : 'a press on the content']);
            if (state.empty) element.dispatchEvent(new CustomEvent('press', { detail: {}, bubbles: true, composed: true }));
            return;
        }
        swallowClick = event.type === 'pointerup';
        //the click, if one comes, follows this event in the same task
        setTimeout(() => {
            swallowClick = false;
        }, 0);
        flush();
        raise(state.pinched ? 'a pinch' : 'a pan');
    };

    /** A pointer went down for a pan or a pinch; `empty`: on the empty area, where a press that does not pan raises `press` */
    const begin = (event: PointerEvent, empty: boolean): void => {
        const at = local(event);
        if (gesture === undefined) {
            gesture = { pointers: new Map(), startX: at.x, startY: at.y, start: current(), distance: 0, middle: at, moved: false, empty, pinched: false };
            follow(true);
        }
        gesture.pointers.set(event.pointerId, at);
        if (gesture.pointers.size === 2 && !gesture.pinched) {
            gesture.pinched = true;
            if (isReported(GESTURES)) report(GESTURES, 'Started a pinch in %s', [basePath]);
        }
        restart(gesture);
    };

    /**
     * With `hand` on, a press anywhere in the viewport is taken before the content sees it: a pointer starts a pan, and
     * the mouse press is kept from moving the focus (a held Space must be released where it was pressed)
     */
    const onHandPress = (event: Event): void => {
        if (read('hand') !== true || read('pannable') === false || (event as MouseEvent).button !== 0) return;
        event.stopPropagation();
        if (event.type === 'mousedown') {
            event.preventDefault();
            return;
        }
        if (isReported(GESTURES)) report(GESTURES, 'Took a press in %s with the hand', [basePath]);
        begin(event as PointerEvent, false);
    };
    element.addEventListener('pointerdown', onHandPress, true);
    element.addEventListener('mousedown', onHandPress, true);

    return {
        onPointerDown: (event: PointerEvent) => {
            if (read('pannable') === false || (event.pointerType === 'mouse' && event.button !== 0)) return;
            if (inside(event, FIELDS) || (inside(event, OWN_DRAGS) && !isLeftToViewport(event))) {
                if (isReported(GESTURES)) report(GESTURES, 'Left a press in %s to its content: %s', [basePath, inside(event, FIELDS) ? 'a field' : 'content with its own gestures']);
                return;
            }
            const target = event.composedPath()[0];
            begin(event, target === part('.viewport') || target === part('.world'));
        },
        onPointerMove,
        onPointerUp: onPointerEnd,
        onWheel: (event: WheelEvent) => {
            // With the hand on the wheel is the board's everywhere, as every press is: it pans, and with Ctrl it zooms
            if (read('pannable') === false || (read('hand') !== true && inside(event, OWN_WHEEL))) return;
            event.preventDefault();
            const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1;
            const from = current();
            if (event.ctrlKey || event.metaKey) {
                const at = local(event);
                later(zoomAround(from, from.zoom * Math.exp((-event.deltaY * scale) / 300), at.x, at.y));
            } else {
                const dx = event.shiftKey && event.deltaX === 0 ? event.deltaY : event.deltaX;
                const dy = event.shiftKey && event.deltaX === 0 ? 0 : event.deltaY;
                later({ x: from.x - dx * scale, y: from.y - dy * scale, zoom: from.zoom });
            }
            clearTimeout(wheelEnd);
            wheelEnd = setTimeout(() => {
                if (disposed) return;
                flush();
                raise('a wheel');
            }, 150);
        },
        onKeyDown: (event: KeyboardEvent) => {
            if (event.target !== part('.viewport') || event.altKey || event.ctrlKey || event.metaKey) return;
            const from = current();
            const moves: Record<string, [number, number]> = { ArrowLeft: [NUDGE, 0], ArrowRight: [-NUDGE, 0], ArrowUp: [0, NUDGE], ArrowDown: [0, -NUDGE] };
            const move = moves[event.key];
            if (move !== undefined) {
                write({ x: from.x + move[0], y: from.y + move[1], zoom: from.zoom });
                raise('a key');
            } else if (event.key === '+' || event.key === '=') zoomBy(STEP);
            else if (event.key === '-') zoomBy(1 / STEP);
            else if (event.key === '0') zoomBy(1 / from.zoom);
            else return;
            event.preventDefault();
        },
        dispose: () => {
            disposed = true;
            if (frame !== 0) cancelAnimationFrame(frame);
            clearTimeout(wheelEnd);
            element.removeEventListener('click', onClickCapture, true);
            element.removeEventListener('dragstart', onDragStart, true);
            element.removeEventListener('pointerdown', onHandPress, true);
            element.removeEventListener('mousedown', onHandPress, true);
            follow(false);
            delete host.commands;
        }
    };
}
