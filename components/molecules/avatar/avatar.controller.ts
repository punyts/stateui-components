import type { ControllerContext } from '@punyts/stateui';
import { initialsOf } from '../shared/avatar/initials.js';
import { bindVector } from '../shared/vectorBinding.js';
import { pictureSource } from '@punyts/stateui-2d/raster/source.js';

/**
 * Keeps the runtime property `initials` in step with `_name`, so a language switch or a linked name redraws them. The
 * picture is drawn only when `src` is `https:` or an SVG `data:` URL (`pictureOf`), also when it is linked. `vector`, a
 * vector image of 2D shapes (usually linked), is drawn in place of `src` while it holds shapes (the runtime `vectored`),
 * covering the marker
 */
export default function controller({ element, store, basePath }: ControllerContext) {
    const path = `${basePath}._name`;
    const refresh = (): void => {
        const name = store.get<unknown>(path);
        store.set(`${basePath}.initials`, initialsOf(typeof name === 'string' ? name : ''));
    };
    store.on(path, refresh);
    refresh();
    const vector = bindVector({ element, store, basePath, selector: '.vector', fit: () => 'cover' });
    return {
        pictureOf: pictureSource,
        dispose: () => {
            store.off(path, refresh);
            vector.dispose();
        }
    };
}
