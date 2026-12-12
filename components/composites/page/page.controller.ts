import type { ControllerContext } from '@punyts/stateui';
import { runtimePath } from '@punyts/stateui-app/core';

/** The runtime properties other nodes link to by node reference: a footer in a page reads `#page.position` */
const EXPOSED = ['position', 'count', 'section', 'overflowing'] as const;

/**
 * One page of a document: a sheet with the document's paper proportions and margins as its padding, whose type and
 * spacing are shares of its width. `header` and `footer` sit in the top and bottom margins and `watermark` lies faint
 * and turned across the paper behind the text. The document writes `position`, `count` and `section`; nodes on the page
 * reach them as `#page.position`, the nearest page around them. A page measures only its own box: `overflowing` is
 * true while its content is taller than its paper. Below a width of 30rem it drops the paper and reflows
 */
export default function controller({ element, store, basePath }: ControllerContext) {
    const runtime = runtimePath(basePath);
    let disposed = false;
    const segments = runtime.split('.');
    for (let length = 3; length <= segments.length; length++) {
        const prefix = segments.slice(0, length).join('.');
        if (store.get<unknown>(prefix) === undefined) store.set(prefix, {});
    }
    const expose = (): void => {
        for (const name of EXPOSED) store.link(`${runtime}.${name}`, `${basePath}.${name}`);
    };
    expose();
    queueMicrotask(() => {
        if (!disposed) expose();
    });

    /** Compares the page's height with its paper's, a frame after either changes size */
    let frame = 0;
    const measure = (): void => {
        frame = 0;
        const page = element.shadowRoot?.querySelector<HTMLElement>('.page');
        const paper = element.shadowRoot?.querySelector<HTMLElement>('.paper');
        if (!page || !paper) return;
        const over = paper.offsetHeight > 0 && page.offsetHeight > paper.offsetHeight + 1;
        if (store.get<unknown>(`${basePath}.overflowing`) !== over) store.set(`${basePath}.overflowing`, over);
    };
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(() => {
        if (frame === 0) frame = requestAnimationFrame(measure);
    });
    const observe = (): void => {
        const page = element.shadowRoot?.querySelector('.page');
        if (page && observer) observer.observe(page);
    };
    observe();
    const first = setTimeout(observe, 0);

    return {
        labelOf: (template: unknown, position: unknown, count: unknown): string | null => {
            if (typeof position !== 'number' || position <= 0 || typeof template !== 'string') return null;
            return template.replaceAll('{page}', String(position)).replaceAll('{count}', String(count));
        },
        dispose: () => {
            disposed = true;
            clearTimeout(first);
            if (frame !== 0) cancelAnimationFrame(frame);
            observer?.disconnect();
            for (const name of EXPOSED) store.unlink(`${runtime}.${name}`);
        }
    };
}
