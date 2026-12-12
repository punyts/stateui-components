import type { ControllerContext } from '@punyts/stateui';

interface CommandHost {
    commands?: Record<string, () => void>;
}

/**
 * Owns `collapsed`. The commands `expand`, `collapse` and `toggle` and the header control write it, and every change of
 * it, whoever wrote it, raises `toggle` with `{ collapsed }`. A collapsed body is hidden by the view, not removed, so the
 * children keep their state. `width` and `height` are the panel's inner box in pixels (inside its padding and any
 * scrollbar), measured with a ResizeObserver and written a frame later, so a layout can follow the room it has; the
 * height is the panel's place when overflow is scroll, else the height its content gives it
 */
export default function controller({ element, store, basePath }: ControllerContext) {
    let frame = 0;
    /** The panel's box less its padding: clientWidth already leaves out the border and a scrollbar */
    const write = (): void => {
        frame = 0;
        const box = element.shadowRoot?.querySelector<HTMLElement>('.panel');
        if (!box || box.clientWidth <= 0) return;
        const style = getComputedStyle(box);
        const width = Math.round(box.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight));
        const height = Math.round(box.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom));
        if (store.get<unknown>(`${basePath}.width`) !== width) store.set(`${basePath}.width`, width);
        if (store.get<unknown>(`${basePath}.height`) !== height) store.set(`${basePath}.height`, height);
    };
    // a panel with no box (a hidden screen or tab) keeps the size it had; the writes may change layout, so they land a
    // frame later, never inside the observer callback (a resize loop)
    const observer = new ResizeObserver(() => {
        if (frame === 0) frame = requestAnimationFrame(write);
    });
    observer.observe(element);
    const host = element as Element & CommandHost;
    const collapsedPath = `${basePath}.collapsed`;
    const isCollapsed = (): boolean => store.get<unknown>(collapsedPath) === true;
    let last = isCollapsed();
    const raise = (): void => {
        const collapsed = isCollapsed();
        if (collapsed === last) return;
        last = collapsed;
        element.dispatchEvent(new CustomEvent('toggle', { detail: { collapsed }, bubbles: true, composed: true }));
    };
    const toggle = (): void => store.set(collapsedPath, !isCollapsed());
    host.commands = {
        expand: () => store.set(collapsedPath, false),
        collapse: () => store.set(collapsedPath, true),
        toggle
    };
    store.on([collapsedPath], raise);
    return {
        onToggle: toggle,
        dispose: () => {
            store.off([collapsedPath], raise);
            observer.disconnect();
            cancelAnimationFrame(frame);
            delete host.commands;
        }
    };
}
