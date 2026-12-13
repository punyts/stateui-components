import type { ControllerContext } from '@punyts/stateui';
import { recordCategories } from './categoryOf.js';

/** The categories of a record view's records, kept in step with its `records`, `categoryField` and `categories` */
export interface CategoryWatch {
    /** The category of the record with that key, `1` to `8`, or empty for neutral */
    of(key: string): string;
    dispose(): void;
}

/**
 * Watches the `records`, `categoryField` and `categories` of the node at `basePath` and recomputes every record's category
 * when one changes (only the records' `categoryField` values, not their other fields), then calls `onChange`. Records
 * are keyed by the field the value at `keyPath` names (`id` when it is empty), which is watched too
 */
export function watchCategories(store: ControllerContext['store'], basePath: string, keyPath: string, onChange: () => void): CategoryWatch {
    const read = (name: string): unknown => store.get<unknown>(`${basePath}.${name}`);
    const keyField = (): string => {
        const value = store.get<unknown>(keyPath);
        return typeof value === 'string' && value !== '' ? value : 'id';
    };
    let categories = new Map<string, string>();
    const field = (): string => {
        const value = read('categoryField');
        return typeof value === 'string' ? value : '';
    };
    const recordPaths = (): string[] => {
        const base = `${basePath}.records`;
        return field() === '' ? [] : [base, `${base}.$every`, `${base}.$every.${field()}`];
    };
    const recompute = (): void => {
        const before = categories;
        categories = recordCategories(read('records'), field(), read('categories'), keyField());
        if (before.size === 0 && categories.size === 0) return;
        onChange();
    };
    let watched = recordPaths();
    const onField = (): void => {
        if (watched.length > 0) store.off(watched, recompute);
        watched = recordPaths();
        if (watched.length > 0) store.on(watched, recompute);
        recompute();
    };
    const settings = [`${basePath}.categoryField`, `${basePath}.categories`, `${basePath}.categories.$all`, keyPath];
    store.on(settings, onField);
    if (watched.length > 0) store.on(watched, recompute);
    categories = recordCategories(read('records'), field(), read('categories'), keyField());
    return {
        of: (key) => categories.get(key) ?? '',
        dispose: () => {
            store.off(settings, onField);
            if (watched.length > 0) store.off(watched, recompute);
        }
    };
}
