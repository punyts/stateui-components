import type { ControllerContext } from '@punyts/stateui';
import { initialsOf } from '../shared/avatar/initials.js';
import { bindVector } from '../shared/vectorBinding.js';
import { pictureSource } from '@punyts/stateui-2d/raster/source.js';

/** The accessible name: `_name`, or the wording of the presence with `{name}` replaced by it */
function labelOf(presence: unknown, name: unknown, online: unknown, away: unknown, offline: unknown): string {
    const text = typeof name === 'string' ? name : '';
    const wording = presence === 'online' ? online : presence === 'away' ? away : presence === 'offline' ? offline : undefined;
    return typeof wording === 'string' && wording !== '' ? wording.replaceAll('{name}', () => text) : text;
}

/**
 * Keeps the runtime property `initials` in step with `_name`, so a language switch or a linked name redraws them. The
 * picture is drawn only when `src` is `https:` or an SVG `data:` URL (`pictureOf`), also when it is linked. `vector`, a
 * vector image of 2D shapes (usually linked), is drawn in place of `src` while it holds shapes (the runtime `vectored`),
 * covering the marker. `presence` (online, away, offline) draws a dot at the lower end corner and names the state in the
 * accessible name through `_online`, `_away` or `_offline` (`{name}` is `_name`)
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
        labelOf,
        dispose: () => {
            store.off(path, refresh);
            vector.dispose();
        }
    };
}
