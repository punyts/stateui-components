import type { ControllerContext } from '@punyts/stateui';

/** The share of the panel's height one arrow press scrolls with overflow steps, so the part at the edge stays in sight */
const STEP_SHARE = 0.8;

/** Which edges of a scrolling box hide content: `position` how far it has scrolled and `room` how far it can */
function panelSides(position: number, room: number): { start: boolean; end: boolean } {
    const scrolls = room > 1;
    return { start: scrolls && position > 1, end: scrolls && position < room - 1 };
}

/**
 * `width` and `height` are the panel's inner box in pixels (inside its padding and any
 * scrollbar), measured with a ResizeObserver and written a frame later, so a layout can follow the room it has; the
 * height is the panel's place when overflow is scroll, else the height its content gives it. With overflow steps the
 * content is marked `data-more-start` and `data-more-end` while more lies past that edge (measured on a scroll, a resize
 * of the panel or of its content, and a change of its children), and an arrow scrolls it by most of its height
 */
export default function controller({ element, store, basePath }: ControllerContext) {
    let frame = 0;
    const content = (): HTMLElement | null => element.shadowRoot?.querySelector<HTMLElement>('.content') ?? null;
    /** The edges with more, while overflow is steps; none otherwise */
    const mark = (): void => {
        const current = content();
        if (current === null) return;
        const steps = element.getAttribute('overflow') === 'steps';
        const sides = steps ? panelSides(current.scrollTop, current.scrollHeight - current.clientHeight) : { start: false, end: false };
        current.toggleAttribute('data-more-start', sides.start);
        current.toggleAttribute('data-more-end', sides.end);
    };
    /** The panel's box less its padding: clientWidth already leaves out the border and a scrollbar */
    const write = (): void => {
        frame = 0;
        mark();
        const box = element.shadowRoot?.querySelector<HTMLElement>('.panel');
        if (!box || box.clientWidth <= 0) return;
        const style = getComputedStyle(box);
        const width = Math.round(box.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight));
        const height = Math.round(box.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom));
        if (store.get<unknown>(`${basePath}.width`) !== width) store.set(`${basePath}.width`, width);
        if (store.get<unknown>(`${basePath}.height`) !== height) store.set(`${basePath}.height`, height);
    };
    const schedule = (): void => {
        if (frame === 0) frame = requestAnimationFrame(write);
    };
    // a panel with no box (a hidden screen or tab) keeps the size it had; the writes may change layout, so they land a
    // frame later, never inside the observer callback (a resize loop)
    const observer = new ResizeObserver(schedule);
    observer.observe(element);
    const body = element.shadowRoot?.querySelector('.body');
    if (body) observer.observe(body);
    const host = new MutationObserver(schedule);
    host.observe(element, { attributes: true, attributeFilter: ['overflow'] });
    const step = (direction: 1 | -1): void => {
        const current = content();
        if (current === null) return;
        current.scrollBy({ top: current.clientHeight * STEP_SHARE * direction, behavior: 'smooth' });
    };
    return {
        onContentScroll: mark,
        onStepUp: () => step(-1),
        onStepDown: () => step(1),
        dispose: () => {
            observer.disconnect();
            host.disconnect();
            cancelAnimationFrame(frame);
        }
    };
}
