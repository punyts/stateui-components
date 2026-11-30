import type { ControllerContext } from '@punyts/stateui';
import { initialsOf } from '../shared/avatar/initials.js';
import { pictureSource } from '../shared/raster/source.js';

/**
 * Keeps the runtime property `initials` in step with `_name`, so a language switch or a linked name redraws them. The
 * picture is drawn only when `src` is `https:` or an SVG `data:` URL (`pictureOf`), also when it is linked
 */
export default function controller({ store, basePath }: ControllerContext) {
    const path = `${basePath}._name`;
    const refresh = (): void => {
        const name = store.get<unknown>(path);
        store.set(`${basePath}.initials`, initialsOf(typeof name === 'string' ? name : ''));
    };
    store.on(path, refresh);
    refresh();
    return {
        pictureOf: pictureSource,
        dispose: () => {
            store.off(path, refresh);
        }
    };
}
