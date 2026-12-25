/** The part of a store a themed read needs */
interface ThemedStore {
    get<T>(path: string): T | undefined;
    on(paths: string[], listener: () => void): void;
    off(paths: string[], listener: () => void): void;
}

function attributeOf(name: string): string {
    return name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
}

/**
 * The value a `themed` property shows (docs/design/theme-presentation.md): the node's own value, else the one
 * `<sui-node>` reflects on the host, which it chose from the ancestors, the theme and the default. A controller reads a
 * themed property through this, never through the store alone, whose state holds no default for it
 */
export function themedValue(element: Element, store: ThemedStore, path: string, name: string): string | undefined {
    const own = store.get<unknown>(path);
    if (typeof own === 'string') return own;
    return element.getAttribute(attributeOf(name)) ?? undefined;
}

/** Calls `changed` when a themed property's value may have changed: the node's own value, or the attribute the theme sets. Returns the stop */
export function watchThemed(element: Element, store: ThemedStore, path: string, name: string, changed: () => void): () => void {
    const observer = new MutationObserver(changed);
    observer.observe(element, { attributes: true, attributeFilter: [attributeOf(name)] });
    store.on([path], changed);
    return () => {
        observer.disconnect();
        store.off([path], changed);
    };
}
