/**
 * The editor's Components view (docs/design/components-view.md): the owner's components and the library's, as layers
 * of cards, one component of the owner's opened (the drill), and each write's request. The page's logic runs these in
 * the browser from its two reads: statenet's `GET views/components` (the owner's components, with what uses each) and
 * the editor's `GET components` (the library's)
 */

type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
type Record_ = Record<string, unknown>;

/** The library's categories, in the order the library shows them */
export const COMPONENT_VIEW_CATEGORIES = ['layout', 'navigation', 'forms', 'data', 'feedback', 'overlays', 'content', 'conversation', 'graphics'] as const;

/** The layers, in the rail's order: the owner's components, then each category of the library's */
export const COMPONENT_VIEW_LAYERS = ['mine', ...COMPONENT_VIEW_CATEGORIES] as const;

/** The words the cards, the rail and the drill say, each an input */
export const COMPONENT_VIEW_WORDS = [...COMPONENT_VIEW_LAYERS.map((layer) => `title_${layer}`), 'byName', 'size', 'usedBy', 'unused'] as const;

/** The actions a write asks for */
export const COMPONENT_VIEW_ACTIONS = ['create', 'details', 'tree', 'delete'] as const;

const isRecord = (value: unknown): value is Record_ => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const list = (value: unknown): string[] => (Array.isArray(value) ? value.filter((each): each is string => typeof each === 'string') : []);

/** A record key from a component name: never integer-like */
const keyOf = (name: string): string => `c_${name.replace(/[^A-Za-z0-9]/g, '_')}`;

/** The owner's components of the read, each a record with a name */
function ownComponents(read: unknown): Record_[] {
    const value = isRecord(read) ? read : {};
    return Array.isArray(value['components']) ? value['components'].filter((each): each is Record_ => isRecord(each) && typeof each['name'] === 'string') : [];
}

/** How many nodes a tree holds: every record with a component, the root included */
export function nodeCount(tree: unknown): number {
    if (Array.isArray(tree)) return tree.reduce((sum: number, each) => sum + nodeCount(each), 0);
    if (!isRecord(tree)) return 0;
    return (typeof tree['component'] === 'string' ? 1 : 0) + Object.values(tree).reduce((sum: number, each) => sum + nodeCount(each), 0);
}

/** A word with `{name}` holes filled */
const filled = (word: string, values: Readonly<Record<string, string | number>>): string => word.replace(/\{(\w+)\}/g, (whole, name: string) => (name in values ? String(values[name]) : whole));

/** What uses a component, said in a line: the apps, then the components, or that nothing does */
function usedLine(component: Record_, words: Readonly<Record<string, string>>): string {
    const users = [...list(component['usedBy']), ...list(component['usedIn'])];
    return users.length === 0 ? (words['unused'] ?? '') : `${words['usedBy'] ?? ''} ${users.join(', ')}`.trim();
}

/**
 * The layers' cards: the owner's components (`mine`), each with its summary (or that the search finds it by name
 * only), its size and what uses it; and each library category's components, each with its icon and summary. `titles`
 * holds each layer's title with its count
 */
export function componentLayers(read: unknown, library: unknown, words: Readonly<Record<string, string>>): Record<string, Json> {
    const out: Record<string, Json> = {};
    const titles: Record<string, Json> = {};
    const mine: Record<string, Json> = {};
    for (const component of ownComponents(read)) {
        const name = text(component['name']);
        const exposes = Array.isArray(component['exposes']) ? component['exposes'].length : 0;
        mine[keyOf(name)] = {
            id: keyOf(name),
            name,
            label: name,
            note: text(component['summary']) || (words['byName'] ?? ''),
            size: filled(words['size'] ?? '', { parts: nodeCount(component['tree']), exposed: exposes }),
            used: usedLine(component, words)
        };
    }
    out['mine'] = mine;
    titles['mine'] = `${words['title_mine'] ?? ''} · ${Object.keys(mine).length}`;
    const value = isRecord(library) ? library : {};
    const entries = Array.isArray(value['components']) ? value['components'].filter(isRecord) : [];
    for (const category of COMPONENT_VIEW_CATEGORIES) {
        const cards: Record<string, Json> = {};
        for (const entry of entries.filter((each) => each['category'] === category)) {
            const name = text(entry['name']);
            cards[keyOf(name)] = { id: keyOf(name), name, label: name, note: text(entry['summary']), icon: text(entry['icon']) || 'box' };
        }
        out[category] = cards;
        titles[category] = `${words[`title_${category}`] ?? ''} · ${Object.keys(cards).length}`;
    }
    out['titles'] = titles;
    return out;
}

/**
 * One component of the owner's opened: its title and note, its tree as JSON laid out, its search fields (purposes one
 * per line), its exposed paths, what uses it, and whether Delete is offered (nothing uses it). `found` is false while
 * the read holds no component of that name
 */
export function componentDrill(read: unknown, chosen: unknown, words: Readonly<Record<string, string>>): Record<string, Json> {
    const component = ownComponents(read).find((each) => each['name'] === chosen);
    if (component === undefined) return { found: false, title: '', note: '', tree: '', summary: '', category: '', purposes: '', exposes: {}, used: '', noDelete: true };
    const exposes = Array.isArray(component['exposes']) ? component['exposes'].filter(isRecord) : [];
    const users = [...list(component['usedBy']), ...list(component['usedIn'])];
    return {
        found: true,
        title: text(component['name']),
        note: text(component['summary']) || (words['byName'] ?? ''),
        tree: JSON.stringify(component['tree'] ?? {}, null, 2),
        summary: text(component['summary']),
        category: text(component['category']),
        purposes: list(component['purposes']).join('\n'),
        exposes: Object.fromEntries(exposes.map((expose, index) => [`x${index + 1}`, { path: text(expose['path']), description: text(expose['description']) }])),
        used: usedLine(component, words),
        noDelete: users.length > 0
    };
}

/** The fields of the forms the page sends from: a new component's name, the details and the tree as typed */
export interface ComponentViewForm {
    readonly name?: unknown;
    readonly summary?: unknown;
    readonly category?: unknown;
    readonly purposes?: unknown;
    readonly tree?: unknown;
}

/**
 * The write the person asked for (`go`: create, details, tree or delete), or null while nothing is asked, the
 * component is not in the read, a new name is empty or the tree typed is not JSON. Every write of a component sends the
 * revision it was read at
 */
export function componentWrite(app: unknown, read: unknown, chosen: unknown, go: unknown, form: unknown): Record<string, Json> | null {
    if (typeof app !== 'string' || app === '') return null;
    const fields = (isRecord(form) ? form : {}) as ComponentViewForm;
    if (go === 'create') {
        const name = text(fields.name).trim();
        return name === '' ? null : { app, action: 'create', name };
    }
    const component = ownComponents(read).find((each) => each['name'] === chosen);
    if (component === undefined || typeof component['revision'] !== 'number') return null;
    const own = { app, name: text(component['name']), revision: component['revision'] };
    switch (go) {
        case 'details':
            return {
                ...own,
                action: 'details',
                summary: text(fields.summary).trim(),
                category: text(fields.category),
                purposes: text(fields.purposes).split('\n').map((line) => line.trim()).filter((line) => line !== '')
            };
        case 'tree': {
            let tree: unknown;
            try {
                tree = JSON.parse(text(fields.tree));
            } catch {
                return null;
            }
            return isRecord(tree) ? { ...own, action: 'tree', tree: tree as Json } : null;
        }
        case 'delete':
            return { ...own, action: 'delete' };
        default:
            return null;
    }
}
