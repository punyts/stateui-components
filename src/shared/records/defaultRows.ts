/**
 * The row templates a record view draws when the author gave none. A component keeps the template it draws in a runtime
 * path, so a default never writes into the document: the author's own row is copied there, and the default is built
 * from `labelField` while the author's row is absent or is the component's default
 */

type Template = Record<string, unknown>;

function isTemplate(value: unknown): value is Template {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** The tree's `row` default (tree.state.json): one line of text linked to `$row.label` */
export const TREE_DEFAULT_ROW: Readonly<Template> = { component: 'text', truncate: 1, '<-_text': '$row.label' };

function sameJson(a: unknown, b: unknown): boolean {
    return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * The row a tree draws: the default text drawing `labelField` when `row` is absent or is the default of
 * tree.state.json exactly, otherwise a copy of the author's row
 */
export function treeRowFor(row: unknown, labelField: string): Template {
    if (!isTemplate(row) || sameJson(row, TREE_DEFAULT_ROW)) return { component: 'text', truncate: 1, '<-_text': `$row.${labelField}` };
    return JSON.parse(JSON.stringify(row)) as Template;
}

/** The card a board draws: a card titled by `labelField` when `card` is absent, otherwise a copy of the author's card */
export function boardCardFor(card: unknown, labelField: string): Template {
    if (!isTemplate(card)) return { component: 'card', padding: 'sm', '<-_title': `$row.${labelField}` };
    return JSON.parse(JSON.stringify(card)) as Template;
}

/** The parts of a store that `syncTemplate` uses */
export interface TemplateStore {
    get<T = unknown>(path: string): T;
    set(path: string, value: unknown): unknown;
    replace(path: string, value: unknown): unknown;
}

/** Writes `next` at `path` when it differs from what is there; `replace` so a reader hears one change */
export function syncTemplate(store: TemplateStore, path: string, next: Template): void {
    const current = store.get<unknown>(path);
    if (current !== undefined && sameJson(current, next)) return;
    if (current === undefined) store.set(path, next);
    else store.replace(path, next);
}
