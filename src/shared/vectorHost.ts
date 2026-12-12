import { report } from '@punyts/core';
import type { Store } from '@punyts/state';
import type { Fit } from '@punyts/stateui-2d/drawing/geometry.js';
import { drawingIssueError } from '@punyts/stateui-2d/drawing/render.js';
import { createVectorView, hasVectorImage } from '@punyts/stateui-2d/drawing/vectorView.js';
import { provideVectorBinding } from './vectorBinding.js';

/** What a component that shows a `vector` property gives the binding */
export interface VectorHostOptions {
    readonly element: Element;
    readonly store: Store<any>;
    readonly basePath: string;
    /** The selector of the view's element the image is drawn in (`.vector`) */
    readonly selector: string;
    /** How the image's `viewBox` fills that element */
    readonly fit: () => Fit;
}

export interface VectorHost {
    /** Draws again, for a host property the image depends on (`fit`) */
    refresh(): void;
    dispose(): void;
}

/**
 * Binds a component's `vector` property (a vector image, usually linked) to its runtime `vectored` flag and a vector
 * view: while `vector` holds a vector image with shapes the flag is true and the view, which stamps the drawing element
 * on that flag, shows it. The element is found in a later microtask, since the view stamps it after the flag is set.
 * Problems of a shape are reported once each (`SUI-RUN-DRAW`), with the shape's state path; nothing is logged of a value
 */
export function bindVectorProperty(options: VectorHostOptions): VectorHost {
    const { element, store, basePath } = options;
    const vectorPath = `${basePath}.vector`;
    const vectoredPath = `${basePath}.vectored`;
    let disposed = false;
    let queued = false;
    const view = createVectorView({
        surface: () => element.shadowRoot?.querySelector(options.selector) ?? undefined,
        read: (path) => store.get(path),
        path: vectorPath,
        fit: options.fit,
        onIssue: (issue) => {
            const error = drawingIssueError(issue);
            report.error(error.message, { code: error.code, path: error.statePath ?? basePath });
        }
    });

    const draw = (attempts: number): void => {
        if (disposed) return;
        if ((store.get(vectoredPath) as unknown) !== true) {
            view.show();
            return;
        }
        if (element.shadowRoot?.querySelector(options.selector) == null) {
            if (attempts > 0) queueMicrotask(() => draw(attempts - 1));
            return;
        }
        view.show();
    };
    const refresh = (): void => {
        queued = false;
        if (disposed) return;
        const vectored = hasVectorImage(store.get<unknown>(vectorPath));
        if ((store.get(vectoredPath) as unknown) !== vectored) store.set(vectoredPath, vectored);
        queueMicrotask(() => draw(8));
    };
    //an image written whole reaches the store key by key: take it once, after the microtask
    const onVector = (): void => {
        if (queued) return;
        queued = true;
        queueMicrotask(refresh);
    };
    const paths = [vectorPath, `${vectorPath}.$all`];
    store.on(paths, onVector);
    if (hasVectorImage(store.get<unknown>(vectorPath))) onVector();

    return {
        refresh: onVector,
        dispose: () => {
            disposed = true;
            store.off(paths, onVector);
            view.dispose();
        }
    };
}

// The drawing code is here once this module runs: image and avatar draw their vector images from now on
provideVectorBinding(bindVectorProperty);
