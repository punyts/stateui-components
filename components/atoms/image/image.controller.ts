import { report } from '@punyts/core';
import type { ControllerContext } from '@punyts/stateui';
import { streamCompressor } from '@punyts/stateui-app';
import { bindVector } from '../shared/vectorBinding.js';
import { pictureSource } from '@punyts/stateui-2d/raster/source.js';
import { createRasterView } from '@punyts/stateui-2d/raster/view.js';
import type { RasterCanvas } from '@punyts/stateui-2d/raster/view.js';

/** True for an object with at least one key: `raster: {}` (a link to nothing yet) leaves `src` showing */
const isRaster = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value) && Object.keys(value).length > 0;

/**
 * `press` fires only while `interactive`: on a click, or Enter or Space while the image has the focus. An interactive
 * image is a button named by its `_alt` (its picture then has an empty `alt`, so the name is said once).
 *
 * `src` is drawn only when it is `https:` or an SVG `data:` URL (`pictureSource`), also when it is linked.
 *
 * `raster` is a raster image in state, usually linked (`"<-raster": "$.data.sketches.image.s1"`). While it holds an
 * object with keys the view shows a canvas in place of `src` (the runtime `rastered`), sized from the image's `width` and `height`;
 * its blocks are painted with `putImageData`, one row per animation frame, and afterwards only the blocks that change.
 * Nothing reads layout. A value that is no raster image, or a block that does not decode, is reported (`SUI-IMAGE-*`,
 * with the image's state path) and left unpainted.
 *
 * `vector` is a vector image (`{ viewBox, children }` of 2D shape nodes, what `convertSvg` gives), usually linked. While
 * no raster shows and it holds shapes, the view draws it with the drawing model's SVG renderer in place of `src` (the
 * runtime `vectored`), filling the frame as `fit` says; a shape without a colour takes the text colour
 */
export default function controller({ element, store, basePath }: ControllerContext) {
    const interactive = (): boolean => store.get(`${basePath}.interactive`) === true;
    const press = (): void => {
        element.dispatchEvent(new CustomEvent('press', { bubbles: true, composed: true }));
    };

    const rasterPath = `${basePath}.raster`;
    const rasteredPath = `${basePath}.rastered`;
    const view = createRasterView({
        canvas: () => (element.shadowRoot?.querySelector<HTMLCanvasElement>('canvas.raster') ?? undefined) as RasterCanvas | undefined,
        compressor: streamCompressor,
        frame: (callback) => {
            const window = element.ownerDocument.defaultView;
            if (window === null) setTimeout(callback, 0);
            else window.requestAnimationFrame(() => callback());
        },
        path: () => store.resolve(rasterPath),
        onError: (error) => report.error(error.message, { code: error.code, path: basePath })
    });

    /** Follows `raster`: an object shows the canvas and paints what changed, anything else shows `src` */
    let queued = false;
    let disposed = false;
    const refresh = (): void => {
        queued = false;
        if (disposed) return;
        const value = store.get<unknown>(rasterPath);
        const rastered = isRaster(value);
        if (store.get<unknown>(rasteredPath) !== rastered) store.set(rasteredPath, rastered);
        if (rastered) view.show(value);
        else view.clear();
    };
    //an object written whole reaches the store key by key: take it once, after the microtask
    const onRaster = (): void => {
        if (queued) return;
        queued = true;
        queueMicrotask(refresh);
    };
    const rasterPaths = [rasterPath, `${rasterPath}.$all`];
    store.on(rasterPaths, onRaster);
    if (isRaster(store.get<unknown>(rasterPath))) onRaster();

    const fitPath = `${basePath}.fit`;
    const vector = bindVector({
        element,
        store,
        basePath,
        selector: '.vector',
        fit: () => (store.get(fitPath) === 'contain' ? 'contain' : 'cover')
    });
    store.on([fitPath, rasteredPath], vector.refresh);

    return {
        pictureOf: pictureSource,
        onClick: () => {
            if (interactive()) press();
        },
        onKeyDown: (event: KeyboardEvent) => {
            if (!interactive() || (event.key !== 'Enter' && event.key !== ' ')) return;
            event.preventDefault();
            press();
        },
        dispose: () => {
            disposed = true;
            store.off(rasterPaths, onRaster);
            store.off([fitPath, rasteredPath], vector.refresh);
            view.dispose();
            vector.dispose();
        }
    };
}
