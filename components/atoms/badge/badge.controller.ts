import type { ControllerContext } from '@punyts/stateui';

/**
 * Keeps the runtime `vacant` (reflected) true while `hideZero` is on and `count` is 0 or not a number above 0, so the
 * badge takes no place in a row whose count it links: an unread or mention count shows nothing when there is none
 */
export default function controller({ store, basePath }: ControllerContext) {
    const paths = [`${basePath}.hideZero`, `${basePath}.count`];
    const refresh = (): void => {
        const count = store.get<unknown>(`${basePath}.count`);
        const vacant = store.get<unknown>(`${basePath}.hideZero`) === true && !(typeof count === 'number' && count > 0);
        if (store.get<unknown>(`${basePath}.vacant`) !== vacant) store.set(`${basePath}.vacant`, vacant);
    };
    store.on(paths, refresh);
    refresh();
    return { dispose: () => store.off(paths, refresh) };
}
