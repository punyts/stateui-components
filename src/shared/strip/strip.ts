import type { ControllerContext } from '@punyts/stateui';

/** The pixels one wheel line scrolls, for a wheel that reports lines rather than pixels */
const LINE_PIXELS = 16;

/** The share of a strip's width one arrow press scrolls, so the item at the edge stays in sight */
const STEP_SHARE = 0.8;

/**
 * The sideways distance a wheel turn scrolls a strip by, in pixels toward its inline end, or 0 when the page keeps the
 * turn: a sideways or pinch gesture, a strip that fits, or one already at the end the turn moves toward. `position` is
 * how far the strip has scrolled from its inline start (a positive number in either direction) and `room` how far it can
 */
export function stripWheelDistance(deltaX: number, deltaY: number, deltaMode: number, ctrlKey: boolean, position: number, room: number): number {
    if (ctrlKey || deltaY === 0 || Math.abs(deltaX) >= Math.abs(deltaY) || room <= 1) return 0;
    const distance = deltaMode === 1 ? deltaY * LINE_PIXELS : deltaY;
    if (distance > 0 && position >= room - 1) return 0;
    if (distance < 0 && position <= 1) return 0;
    return distance;
}

/** Which sides of a strip hide items: `position` from its inline start and `room` as in `stripWheelDistance` */
export function stripSides(position: number, room: number): { scrolls: boolean; start: boolean; end: boolean } {
    const scrolls = room > 1;
    return { scrolls, start: scrolls && position > 1, end: scrolls && position < room - 1 };
}

/** Whether the strip is a scroll container now: overflow collapse clips it and wrap lets it grow */
const scrolls = (strip: HTMLElement): boolean => {
    const overflow = getComputedStyle(strip).overflowX;
    return overflow === 'auto' || overflow === 'scroll';
};
const isRtl = (strip: HTMLElement): boolean => getComputedStyle(strip).direction === 'rtl';
const room = (strip: HTMLElement): number => (scrolls(strip) ? strip.scrollWidth - strip.clientWidth : 0);

export interface StripHandle {
    /** The view's handlers: the strip's wheel and scroll, and the presses of its back and forward arrows */
    readonly handlers: {
        onStripWheel: (event: WheelEvent) => void;
        onStripScroll: () => void;
        onStripBack: () => void;
        onStripForward: () => void;
    };
    dispose(): void;
}

/**
 * The controller side of a strip with `overflow: scroll` (the class `scroll-strip`, shared CSS `strip.css`). It marks the
 * strip with `data-scrolls` while it holds more than fits and with `data-more-start` and `data-more-end` while items lie
 * past that side; the CSS fades those edges and shows the arrow buttons (`.strip-step`) by `scrollButtons`. It measures
 * on a scroll, on each resize of the host or of the strip's items and on each change of the view; a press of an arrow
 * scrolls the strip by most of its width, and a mouse wheel turned over it scrolls it sideways until it reaches the end
 */
export function createStrip(context: Pick<ControllerContext, 'element'>): StripHandle {
    const { element } = context;
    const strip = (): HTMLElement | null => element.shadowRoot?.querySelector<HTMLElement>('.scroll-strip') ?? null;
    const sizes = new ResizeObserver(() => schedule());
    const observed = new WeakSet<Element>();
    const mark = (): void => {
        const current = strip();
        if (current === null) return;
        for (const item of [current, ...Array.from(current.children)]) {
            if (observed.has(item)) continue;
            observed.add(item);
            sizes.observe(item);
        }
        const sides = stripSides(Math.abs(current.scrollLeft), room(current));
        current.toggleAttribute('data-scrolls', sides.scrolls);
        current.toggleAttribute('data-more-start', sides.start);
        current.toggleAttribute('data-more-end', sides.end);
    };
    let frame = 0;
    const schedule = (): void => {
        if (frame !== 0) return;
        // the marks change the strip's look, so they must not land inside a resize observer callback (a resize loop)
        frame = requestAnimationFrame(() => {
            frame = 0;
            mark();
        });
    };
    sizes.observe(element);
    // the strip's own marks are attributes, so only a change of its children, text or the host's attributes measures again
    const view = new MutationObserver(schedule);
    if (element.shadowRoot) view.observe(element.shadowRoot, { childList: true, subtree: true, characterData: true });
    const host = new MutationObserver(schedule);
    host.observe(element, { attributes: true });
    schedule();
    const step = (direction: 1 | -1): void => {
        const current = strip();
        if (current === null || room(current) <= 1) return;
        const distance = current.clientWidth * STEP_SHARE * direction;
        current.scrollBy({ left: isRtl(current) ? -distance : distance, behavior: 'smooth' });
    };
    return {
        handlers: {
            onStripWheel: (event: WheelEvent) => {
                const current = event.currentTarget as HTMLElement | null;
                if (current === null) return;
                const distance = stripWheelDistance(event.deltaX, event.deltaY, event.deltaMode, event.ctrlKey, Math.abs(current.scrollLeft), room(current));
                if (distance === 0) return;
                event.preventDefault();
                current.scrollBy({ left: isRtl(current) ? -distance : distance });
            },
            onStripScroll: mark,
            onStripBack: () => step(-1),
            onStripForward: () => step(1)
        },
        dispose: () => {
            sizes.disconnect();
            view.disconnect();
            host.disconnect();
            if (frame !== 0) cancelAnimationFrame(frame);
        }
    };
}
