import type { ControllerContext } from '@punyts/stateui';
import { passedThreshold } from '../shared/drag/drag.js';
import { EDGES, isMovablePlacement, keyStep, moveBy, placementOf, resizeBy, sameBox, shownControls, snapBox, snapTarget } from '../shared/window/geometry.js';
import type { Area, Box, Control, Edge, SnapTarget } from '../shared/window/geometry.js';

interface Drag {
    readonly kind: 'move' | 'resize';
    readonly edge: Edge;
    readonly pointer: number;
    readonly target: HTMLElement;
    readonly startX: number;
    readonly startY: number;
    readonly start: Box;
    readonly area: Area;
    /** Where the area's content box starts on the page, to place the pointer in it */
    readonly origin: { readonly left: number; readonly top: number };
    /** A move starts once the pointer has passed the drag threshold; a resize at once */
    started: boolean;
    /** The box the window shows now; written to `placement` on pointer up */
    live: Box;
    /** The snap a move would ask for if dropped now: the pointer is at an edge of the area */
    snap: SnapTarget | undefined;
}

const CONTROL_NAMES: readonly string[] = ['snapLeft', 'snapRight', 'minimize', 'maximize', 'close'];

/**
 * A window on an `adhoc` layout. The frame buttons raise their events (`snapLeft`, `snapRight`, `minimize`, `maximize`,
 * `close`). With `manage` (the default) the window answers maximize and the snaps first: maximize fills the area and,
 * while maximized, puts back the box kept in `restore`; a snap fills the left or right half. Minimize and close are the
 * app's. A pointer down anywhere in the window, or focus moving into it from outside, raises `activate` once; with
 * `manage` the window first goes in front of the other windows beside it and becomes the active one, as it does when
 * anything sets its `active` or shows it (`hidden` false). A drag of the title bar moves the window and a drag of any edge or corner
 * resizes it (the north and west ones move it too); while it runs only the element's inline `translate`, `width` and
 * `height` change,
 * and on release the fields of the new box that changed are written to the node's `placement` as pixels, each on its own
 * path, so a `z` written meanwhile (by a rule answering `activate`, say) is kept, and one `move` or `resize` is raised with `{ x, y, width, height }`. Escape or a cancelled
 * pointer puts the window back. A move dropped with the pointer at the left or right edge of the area raises `snapLeft`
 * or `snapRight`, and at the top edge `maximize`, instead of writing, when that frame button shows (with `manage` and maximize shown,
 * both sides snap without their buttons); an outline shows
 * where while the pointer is there. Arrow keys on the focused title move it by 16 px and Shift with an arrow resizes it,
 * writing at once; Enter and a double click on the title bar raise `maximize`. A window whose placement has no `x` and
 * `y` (one not in an `adhoc` layout), a `maximized` one, or one with `movable` or `resizable` off, is not dragged
 */
export default function controller({ element, store, basePath }: ControllerContext) {
    const host = element as HTMLElement;
    const read = (name: string): unknown => store.get<unknown>(`${basePath}.${name}`);
    const placementPath = `${basePath}.placement`;
    const raise = (name: string, detail?: unknown): void => {
        host.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
    };

    // Which buttons show, and the maximize button's glyph; written only when they change, so a host that answers every
    // write (by saving the state, say) never loops through here
    const refresh = (): void => {
        const show = shownControls(read('controls'));
        if (JSON.stringify(show) !== JSON.stringify(read('show'))) store.set(`${basePath}.show`, show);
        const glyph = read('maximized') === true ? 'squares' : 'square';
        if (read('maximizeGlyph') !== glyph) store.set(`${basePath}.maximizeGlyph`, glyph);
    };
    const watched = [`${basePath}.controls`, `${basePath}.maximized`];
    store.on(watched, refresh);
    refresh();

    const managed = (): boolean => read('manage') !== false;
    /** Writes placement fields, each on its own path and only when it changed, so the placement's other fields stay */
    const writeFields = (fields: Readonly<Record<string, string | number>>): void => {
        const current = read('placement');
        for (const [name, value] of Object.entries(fields)) {
            if (!isMovablePlacement(current) || current[name] !== value) store.set(`${placementPath}.${name}`, value as never);
        }
    };
    /** The window's box fields as its placement holds them */
    const boxFields = (value: unknown): Record<string, string> | undefined => {
        if (!isMovablePlacement(value)) return undefined;
        const fields: Record<string, string> = {};
        for (const name of ['x', 'y', 'width', 'height']) if (typeof value[name] === 'string') fields[name] = value[name] as string;
        return fields;
    };

    /**
     * Brings the window to the front of the windows beside it (the other `window` nodes of its parent) and makes it the
     * active one: its `z` goes one above theirs unless it is already above, and their `active` is cleared
     */
    const toFront = (): void => {
        const dot = basePath.lastIndexOf('.');
        const parentPath = basePath.slice(0, dot);
        const own = basePath.slice(dot + 1);
        const siblings = store.get<unknown>(parentPath);
        let top = -Infinity;
        if (siblings !== null && typeof siblings === 'object' && !Array.isArray(siblings)) {
            for (const [key, node] of Object.entries(siblings as Record<string, unknown>)) {
                if (key === own || node === null || typeof node !== 'object' || (node as { component?: unknown }).component !== 'window') continue;
                const z = Number(((node as { placement?: { z?: unknown } }).placement ?? {}).z);
                if (Number.isFinite(z)) top = Math.max(top, z);
                if ((node as { active?: unknown }).active === true) store.set(`${parentPath}.${key}.active`, false as never);
            }
        }
        const placement = read('placement');
        const ownZ = isMovablePlacement(placement) ? Number(placement['z']) : NaN;
        if (isMovablePlacement(placement) && top !== -Infinity && !(ownZ > top)) store.set(`${placementPath}.z`, (top + 1) as never);
        if (read('active') !== true) store.set(`${basePath}.active`, true as never);
    };
    const activate = (): void => {
        if (managed()) toFront();
        raise('activate');
    };
    // Made active or shown by anyone (a rule opening it from a dock, say), a managed window comes to the front
    let fronting = false;
    const onActiveOrShown = (path: string): void => {
        if (!managed() || fronting) return;
        const shown = path === `${basePath}.hidden` && read('hidden') !== true;
        if (!shown && !(path === `${basePath}.active` && read('active') === true)) return;
        fronting = true;
        try {
            toFront();
        } finally {
            fronting = false;
        }
    };
    const fronted = [`${basePath}.active`, `${basePath}.hidden`];
    store.on(fronted, onActiveOrShown);

    /**
     * Answers a frame action before raising it, when the window manages itself and sits in an `adhoc` layout: maximize
     * fills the area or, while maximized, puts back the box it had; a snap fills the left or right half. The box before the
     * first of them is kept in `restore`
     */
    const frameAction = (name: Control): void => {
        const placement = read('placement');
        if (managed() && isMovablePlacement(placement) && (name === 'maximize' || name === 'snapLeft' || name === 'snapRight')) {
            const kept = boxFields(read('restore'));
            const maximized = read('maximized') === true;
            if (name === 'maximize' && maximized) {
                if (kept && Object.keys(kept).length > 0) writeFields(kept);
                store.set(`${basePath}.restore`, {} as never);
                store.set(`${basePath}.maximized`, false as never);
            } else {
                if (!kept || Object.keys(kept).length === 0) store.set(`${basePath}.restore`, (boxFields(placement) ?? {}) as never);
                const half = name === 'snapRight' ? '50%' : '0px';
                writeFields(name === 'maximize' ? { x: '0px', y: '0px', width: '100%', height: '100%' } : { x: half, y: '0px', width: '50%', height: '100%' });
                if (maximized !== (name === 'maximize')) store.set(`${basePath}.maximized`, (name === 'maximize') as never);
            }
        }
        raise(name);
    };

    // activate: once per press, and when focus comes in from outside
    let pressed = false;
    const onPress = (): void => {
        pressed = true;
        setTimeout(() => {
            pressed = false;
        }, 0);
        activate();
    };
    const onFocusIn = (event: FocusEvent): void => {
        if (pressed || event.relatedTarget === host || (event.relatedTarget instanceof Node && host.contains(event.relatedTarget))) return;
        activate();
    };
    host.addEventListener('pointerdown', onPress, { capture: true });
    host.addEventListener('focusin', onFocusIn);

    /** The layout box the window sits in: the nearest `layout-host` above it */
    const layoutBox = (): HTMLElement | null => {
        let parent = host.parentElement;
        while (parent && !parent.hasAttribute('layout-host')) parent = parent.parentElement;
        return parent;
    };
    const canDrag = (kind: 'move' | 'resize'): boolean =>
        read('maximized') !== true && read(kind === 'move' ? 'movable' : 'resizable') !== false && isMovablePlacement(read('placement')) && layoutBox() !== null;
    /** The window's box and the area, measured: a placement in percent or any length becomes pixels */
    const measure = (): { box: Box; area: Area; origin: { left: number; top: number } } | undefined => {
        const parent = layoutBox();
        if (!parent) return undefined;
        const outer = parent.getBoundingClientRect();
        const inner = host.getBoundingClientRect();
        return {
            origin: { left: outer.left + parent.clientLeft, top: outer.top + parent.clientTop },
            box: { x: inner.left - outer.left - parent.clientLeft, y: inner.top - outer.top - parent.clientTop, width: inner.width, height: inner.height },
            area: { width: parent.clientWidth, height: parent.clientHeight }
        };
    };
    const minSize = () => ({ width: Number(read('minWidth')) || 0, height: Number(read('minHeight')) || 0 });

    /**
     * What a move dropped at an edge may snap to: what the frame buttons show and, for a window that manages itself and
     * can be maximized, both halves too, since the window answers them itself
     */
    const edgeSnaps = (): Record<Control, boolean> => {
        const shown = shownControls(read('controls'));
        return managed() && shown.maximize ? { ...shown, snapLeft: true, snapRight: true } : shown;
    };
    /** The outline of a snap, beside the window's frame and placed from the window's own box */
    const preview = (): HTMLElement | null => host.shadowRoot?.querySelector<HTMLElement>('.snap-preview') ?? null;
    const showSnap = (drag: Drag): void => {
        const outline = preview();
        if (!outline) return;
        if (drag.snap === undefined) {
            outline.hidden = true;
            return;
        }
        const box = snapBox(drag.snap, drag.area);
        outline.style.left = `${box.x - drag.live.x}px`;
        outline.style.top = `${box.y - drag.live.y}px`;
        outline.style.width = `${box.width}px`;
        outline.style.height = `${box.height}px`;
        outline.dataset['snap'] = drag.snap;
        outline.hidden = false;
    };
    /** Shows a box without writing it */
    const show = (drag: Drag, box: Box): void => {
        host.style.translate = `${box.x - drag.start.x}px ${box.y - drag.start.y}px`;
        if (drag.kind === 'resize') {
            host.style.width = `${box.width}px`;
            host.style.height = `${box.height}px`;
        }
    };
    const unshow = (): void => {
        host.style.removeProperty('translate');
        host.style.removeProperty('width');
        host.style.removeProperty('height');
        const outline = preview();
        if (outline) {
            outline.hidden = true;
            delete outline.dataset['snap'];
        }
    };
    /**
     * Writes the fields of the box that changed into the placement, each on its own path, and raises `move` or `resize`:
     * its other fields, such as a `z` a rule wrote while the drag ran, are never written over
     */
    const commit = (kind: 'move' | 'resize', box: Box): void => {
        writeFields(placementOf(box));
        // a box of its own ends a snap: there is nothing to restore
        const kept = boxFields(read('restore'));
        if (kept && Object.keys(kept).length > 0) store.set(`${basePath}.restore`, {} as never);
        raise(kind, { x: Math.round(box.x), y: Math.round(box.y), width: Math.round(box.width), height: Math.round(box.height) });
    };

    let drag: Drag | undefined;
    const onEscape = (event: KeyboardEvent): void => {
        if (event.key !== 'Escape' || !drag) return;
        event.preventDefault();
        const ended = drag;
        drag = undefined;
        if (ended.target.hasPointerCapture(ended.pointer)) ended.target.releasePointerCapture(ended.pointer);
        unshow();
        document.removeEventListener('keydown', onEscape, true);
    };
    const begin = (event: PointerEvent, kind: 'move' | 'resize', edge: Edge): void => {
        const target = event.currentTarget as HTMLElement | null;
        const measured = measure();
        if (!target || !measured) return;
        try {
            target.setPointerCapture(event.pointerId);
        } catch {
            // a pointer the browser does not know (a synthetic one) cannot be captured; the drag still runs
        }
        drag = {
            kind,
            edge,
            pointer: event.pointerId,
            target,
            startX: event.clientX,
            startY: event.clientY,
            start: measured.box,
            area: measured.area,
            origin: measured.origin,
            started: kind === 'resize',
            live: measured.box,
            snap: undefined
        };
        document.addEventListener('keydown', onEscape, true);
    };
    const finish = (event: PointerEvent): Drag | undefined => {
        const ended = drag;
        if (!ended || event.pointerId !== ended.pointer) return undefined;
        drag = undefined;
        if (ended.target.hasPointerCapture(event.pointerId)) ended.target.releasePointerCapture(event.pointerId);
        document.removeEventListener('keydown', onEscape, true);
        return ended;
    };

    /** A keyboard move or resize: measured, stepped and written at once */
    const step = (kind: 'move' | 'resize', dx: number, dy: number): void => {
        const measured = measure();
        if (!measured) return;
        const box = kind === 'move' ? moveBy(measured.box, dx, dy, measured.area) : resizeBy(measured.box, 'se', dx, dy, measured.area, minSize());
        if (!sameBox(box, measured.box)) commit(kind, box);
    };

    return {
        onControl: (event: MouseEvent) => {
            const name = (event.currentTarget as HTMLElement | null)?.dataset['control'];
            if (name !== undefined && CONTROL_NAMES.includes(name)) frameAction(name as Control);
        },
        onTitleDoubleClick: (event: MouseEvent) => {
            if ((event.target as Element | null)?.closest('button')) return;
            frameAction('maximize');
        },
        onHandleKeyDown: (event: KeyboardEvent) => {
            if (event.key === 'Enter') {
                event.preventDefault();
                frameAction('maximize');
                return;
            }
            const next = keyStep(event.key, event.shiftKey);
            if (next === undefined || !canDrag(next.kind)) return;
            event.preventDefault();
            step(next.kind, next.dx, next.dy);
        },
        onTitlePointerDown: (event: PointerEvent) => {
            if (event.button !== 0 || (event.target as Element | null)?.closest('button') || !canDrag('move')) return;
            begin(event, 'move', 'se');
        },
        onGripPointerDown: (event: PointerEvent) => {
            const named = (event.currentTarget as HTMLElement | null)?.dataset['edge'];
            const edge = EDGES.find((candidate) => candidate === named);
            if (event.button !== 0 || edge === undefined || !canDrag('resize')) return;
            event.preventDefault();
            begin(event, 'resize', edge);
        },
        onPointerMove: (event: PointerEvent) => {
            if (!drag || event.pointerId !== drag.pointer) return;
            if (!drag.started) {
                if (!passedThreshold(drag.startX, drag.startY, event.clientX, event.clientY)) return;
                drag.started = true;
            }
            const dx = event.clientX - drag.startX;
            const dy = event.clientY - drag.startY;
            drag.live = drag.kind === 'move' ? moveBy(drag.start, dx, dy, drag.area) : resizeBy(drag.start, drag.edge, dx, dy, drag.area, minSize());
            show(drag, drag.live);
            if (drag.kind === 'move') {
                drag.snap = snapTarget(event.clientX - drag.origin.left, event.clientY - drag.origin.top, drag.area, edgeSnaps());
                showSnap(drag);
            }
        },
        onPointerUp: (event: PointerEvent) => {
            const ended = finish(event);
            if (!ended) return;
            if (ended.snap !== undefined) {
                // the snap is answered as the frame button is: by the window when it manages itself, else by the app
                unshow();
                frameAction(ended.snap);
                return;
            }
            // the placement is written first, so the box never jumps back between the two
            if (ended.started && !sameBox(ended.live, ended.start)) commit(ended.kind, ended.live);
            unshow();
        },
        onPointerCancel: (event: PointerEvent) => {
            if (finish(event)) unshow();
        },
        dispose: () => {
            store.off(watched, refresh);
            store.off(fronted, onActiveOrShown);
            host.removeEventListener('pointerdown', onPress, { capture: true });
            host.removeEventListener('focusin', onFocusIn);
            document.removeEventListener('keydown', onEscape, true);
            unshow();
        }
    };
}
