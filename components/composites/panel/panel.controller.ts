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
 * of the panel or of its content, and a change of its children), and an arrow scrolls it by most of its height. With
 * `measure` on, `boxes` holds the panel's size and each shown child's box by its key, from the panel's top left, written
 * a frame after a child resizes, shows, hides or ends a transition, or the window resizes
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
    /** The body, once the view is drawn: the controller starts before it */
    const bodyOf = (): Element | null => element.shadowRoot?.querySelector('.body') ?? null;
    /** The children's elements: each `sui-node` of the body shows contents only, so its element carries the state path */
    const kidsOf = (): Element[] => Array.from(bodyOf()?.querySelectorAll(':scope > sui-node > [state]') ?? []);
    const measured = (): void => {
        if (!element.hasAttribute('measure')) return;
        const origin = element.getBoundingClientRect();
        const children: Record<string, { x: number; y: number; width: number; height: number }> = {};
        for (const child of kidsOf()) {
            const path = child.getAttribute('state') ?? '';
            const at = path.lastIndexOf('.children.');
            const box = child.getBoundingClientRect();
            if (at < 0 || box.width < 1 || box.height < 1) continue;
            children[path.slice(at + 10)] = { x: Math.round(box.left - origin.left), y: Math.round(box.top - origin.top), width: Math.round(box.width), height: Math.round(box.height) };
        }
        const next = { width: Math.round(origin.width), height: Math.round(origin.height), children };
        if (JSON.stringify(store.get<unknown>(`${basePath}.boxes`)) !== JSON.stringify(next)) store.set(`${basePath}.boxes`, next as never);
    };
    const schedule = (): void => {
        if (frame === 0) frame = requestAnimationFrame(() => { write(); measured(); });
    };
    /** Observes the panel, its body and, while it measures, each child there now (a child that left is let go) */
    const observeAll = (): void => {
        observer.disconnect();
        observer.observe(element);
        const body = bodyOf();
        if (body !== null) observer.observe(body);
        if (element.hasAttribute('measure')) for (const child of kidsOf()) observer.observe(child);
    };
    // Measuring: each child observed as it comes, and the window's size
    const kids = new MutationObserver(() => {
        observeAll();
        schedule();
    });
    const measuring = (): void => {
        kids.disconnect();
        removeEventListener('resize', schedule);
        observeAll();
        if (!element.hasAttribute('measure')) return;
        // The whole view: the body may not be drawn yet
        if (element.shadowRoot) kids.observe(element.shadowRoot, { childList: true, subtree: true });
        addEventListener('resize', schedule);
        schedule();
    };
    // A transition inside the shadow root ends there: transitionend does not leave it
    element.addEventListener('transitionend', schedule);
    element.shadowRoot?.addEventListener('transitionend', schedule);
    // a panel with no box (a hidden screen or tab) keeps the size it had; the writes may change layout, so they land a
    // frame later, never inside the observer callback (a resize loop)
    const observer = new ResizeObserver(schedule);
    const host = new MutationObserver(() => { measuring(); schedule(); });
    host.observe(element, { attributes: true, attributeFilter: ['overflow', 'measure'] });
    measuring();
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
            kids.disconnect();
            removeEventListener('resize', schedule);
            element.removeEventListener('transitionend', schedule);
            element.shadowRoot?.removeEventListener('transitionend', schedule);
            cancelAnimationFrame(frame);
        }
    };
}
