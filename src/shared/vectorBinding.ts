import type { VectorHost, VectorHostOptions } from './drawing/vectorHost.js';

type BindVector = (options: VectorHostOptions) => VectorHost;

let binder: BindVector | undefined;
const waiting = new Set<() => void>();

/**
 * Installs what draws a component's `vector` property. `shared/drawing/vectorHost` installs it when its module runs,
 * which is when the `graphics` runtime package loads, so `image` and `avatar` keep the drawing code out of `core`
 */
export function provideVectorBinding(bind: BindVector): void {
    binder = bind;
    const started = [...waiting];
    waiting.clear();
    for (const start of started) start();
}

/**
 * Binds a component's `vector` property: at once when the drawing code is installed, else when it is. The runtime
 * loads the `graphics` package for a node that sets or links a vector image property, so the wait is that load
 */
export function bindVector(options: VectorHostOptions): VectorHost {
    let host: VectorHost | undefined;
    let disposed = false;
    const start = (): void => {
        if (!disposed && binder !== undefined) host = binder(options);
    };
    if (binder !== undefined) start();
    else waiting.add(start);
    return {
        refresh: () => host?.refresh(),
        dispose: () => {
            disposed = true;
            waiting.delete(start);
            host?.dispose();
        }
    };
}
