import type { ControllerContext } from '@punyts/stateui';

/**
 * `width` and `height` are the panel's inner box in pixels (inside its padding and any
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
    return {
        dispose: () => {
            observer.disconnect();
            cancelAnimationFrame(frame);
        }
    };
}
