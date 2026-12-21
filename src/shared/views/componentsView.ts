/**
 * The editor's Components view (docs/design/components-view.md): every component the app may use, by category, each
 * card marked with where it comes from (built in, the library org's, the universal org's, the workspace's, this app's,
 * own), as board cards; one component of the workspace's opened (the drill), and each write's request. The page's
 * logic runs these in the browser from its two reads: statenet's `GET views/components` (the workspace's components with
 * what uses each, the app, whose the workspace is and the universal org's components) and the editor's `GET components`
 * (the library's)
 */

type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
type Record_ = Record<string, unknown>;

/** The library's categories, in the order the library shows them */
export const COMPONENT_VIEW_CATEGORIES = ['layout', 'navigation', 'forms', 'data', 'feedback', 'overlays', 'content', 'conversation', 'graphics'] as const;

/** The layers, in the rail's order: each category, then the components with none */
export const COMPONENT_VIEW_LAYERS = [...COMPONENT_VIEW_CATEGORIES, 'none'] as const;

/** Where a component comes from, the mark on its card */
export const COMPONENT_VIEW_MARKS = ['builtin', 'library', 'universal', 'org', 'own', 'app', 'otherApp'] as const;

/** The groups of marks the filter shows or hides, each a checkbox: `yours` is the workspace's own components (an org's, or a person's own), `app` this app's and other apps' */
export const COMPONENT_VIEW_FILTERS = ['builtin', 'library', 'universal', 'yours', 'app'] as const;

/** The filter's group of a mark */
function groupOf(mark: string): string {
    return mark === 'org' || mark === 'own' ? 'yours' : mark === 'otherApp' ? 'app' : mark;
}

/** The words the cards, the rail and the drill say, each an input */
export const COMPONENT_VIEW_WORDS = [
    ...COMPONENT_VIEW_LAYERS.map((layer) => `title_${layer}`),
    ...COMPONENT_VIEW_MARKS.map((mark) => `mark_${mark}`),
    'byName',
    'size',
    'usedBy',
    'unused'
] as const;

/** The actions a write asks for */
export const COMPONENT_VIEW_ACTIONS = ['create', 'details', 'tree', 'delete'] as const;

/** The board's cards: three lanes unless the person chose from one to eight, each card a fixed size, so the board is as tall as its rows */
const LANES = 3;
const MOST_LANES = 8;
const CARD_WIDTH = 336;
const CARD_HEIGHT = 300;
/** Where a card of the board stands below the board's top: the heading above it */
const BOARD_TOP = 56;
/** The screen the previews are asked for, at most: larger than most windows, so a card coming in is there */
const SEEN_WIDTH = 2400;
const SEEN_HEIGHT = 1600;
/** The most cards whose previews one read asks for (statenet's MOST_PREVIEWS) */
const MOST_PREVIEWS = 48;
const CARD_GAP = 24;

const isRecord = (value: unknown): value is Record_ => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const list = (value: unknown): string[] => (Array.isArray(value) ? value.filter((each): each is string => typeof each === 'string') : []);

/** A record key from a component name: never integer-like */
const keyOf = (name: string): string => `c_${name.replace(/[^A-Za-z0-9]/g, '_')}`;

/** The workspace's components of the read, each a record with a name */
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

/** The mark of a workspace component: this app's, another app's, or the workspace's (an org's or a person's) */
function ownMark(component: Record_, read: Record_): (typeof COMPONENT_VIEW_MARKS)[number] {
    const app = text(component['app']);
    if (app !== '') return app === text(read['app']) ? 'app' : 'otherApp';
    return read['owner'] === 'org' ? 'org' : 'own';
}

/** The layer a category puts a card in: one of the nine, else none */
const layerOf = (category: unknown): string => ((COMPONENT_VIEW_CATEGORIES as readonly string[]).includes(text(category)) ? text(category) : 'none');

interface Card {
    readonly layer: string;
    readonly name: string;
    readonly mark: (typeof COMPONENT_VIEW_MARKS)[number];
    readonly note: string;
    readonly own?: Record_;
}

/** Every component the view shows: the library's (built in or the library org's), the universal org's and the workspace's */
function allCards(read: unknown, library: unknown, words: Readonly<Record<string, string>>): Card[] {
    const value = isRecord(read) ? read : {};
    const shipped = isRecord(library) && Array.isArray(library['components']) ? library['components'].filter(isRecord) : [];
    const universal = Array.isArray(value['universal']) ? value['universal'].filter(isRecord) : [];
    return [
        ...ownComponents(read).map((component): Card => ({
            layer: layerOf(component['category']),
            name: text(component['name']),
            mark: ownMark(component, value),
            note: text(component['summary']) || (words['byName'] ?? ''),
            own: component
        })),
        ...shipped.map((entry): Card => ({
            layer: layerOf(entry['category']),
            name: text(entry['name']),
            mark: entry['tier'] === 'composed' ? 'library' : 'builtin',
            note: text(entry['summary'])
        })),
        ...universal.map((entry): Card => ({ layer: layerOf(entry['category']), name: text(entry['name']), mark: 'universal', note: text(entry['summary']) }))
    ];
}

/** Whether a card passes the filter: its mark's group not unticked in `show`, and a text in its name or note */
function passes(card: Card, filter: unknown): boolean {
    const value = isRecord(filter) ? filter : {};
    const show = isRecord(value['show']) ? value['show'] : {};
    const wanted = show[groupOf(card.mark)] !== false;
    const needle = text(value['text']).trim().toLowerCase();
    return wanted && (needle === '' || card.name.toLowerCase().includes(needle) || card.note.toLowerCase().includes(needle));
}

/**
 * The chosen layer's cards on the board, the filter applied: each with its name, note and mark, and for the
 * workspace's own its size, what uses it and Open; each in a lane (`column`) and a row, three to a row. `titles` holds
 * each layer's title with its count (the filter applied), `title` the chosen one's, and `theme` the board's size,
 * which grows with its rows, and `lanes` the board's columns (`lanes` asked for, 1 to 8, else three). With `names` (the
 * board zoomed out) each card says its name alone (`brief`), large
 */
export function componentCards(read: unknown, library: unknown, layer: unknown, filter: unknown, words: Readonly<Record<string, string>>, names: unknown = false, lanes: unknown = LANES, previews: unknown = {}): Record<string, Json> {
    const drawn = isRecord(previews) && isRecord(previews['previews']) ? previews['previews'] : {};
    const count = typeof lanes === 'number' && Math.round(lanes) >= 1 && Math.round(lanes) <= MOST_LANES ? Math.round(lanes) : LANES;
    const shown = allCards(read, library, words).filter((card) => passes(card, filter));
    const titles: Record<string, Json> = {};
    for (const each of COMPONENT_VIEW_LAYERS) titles[each] = `${words[`title_${each}`] ?? ''} · ${shown.filter((card) => card.layer === each).length}`;
    const chosen = shown.filter((card) => card.layer === layer).sort((a, b) => COMPONENT_VIEW_MARKS.indexOf(b.mark) - COMPONENT_VIEW_MARKS.indexOf(a.mark) || a.name.localeCompare(b.name));
    const cards: Record<string, Json> = {};
    chosen.forEach((card, index) => {
        const own = card.own;
        const exposes = own !== undefined && Array.isArray(own['exposes']) ? own['exposes'].length : 0;
        cards[keyOf(card.name)] = {
            id: keyOf(card.name),
            name: card.name,
            label: card.name,
            // zoomed out, the name less its family (`universal.bpmn.task` says `task`)
            short: card.name.slice(card.name.lastIndexOf('.') + 1),
            note: card.note,
            mark: card.mark,
            markLabel: filled(words[`mark_${card.mark}`] ?? '', { app: text(own?.['app']) }),
            size: own === undefined ? '' : filled(words['size'] ?? '', { parts: nodeCount(own['tree']), exposed: exposes }),
            used: own === undefined ? '' : usedLine(own, words),
            noOwn: own === undefined,
            // the component drawn, once the read of the cards on screen has it
            preview: (isRecord(drawn[card.name]) ? drawn[card.name] : null) as Json,
            noPreview: names === true || !isRecord(drawn[card.name]),
            brief: names === true,
            full: names !== true,
            column: `l${index % count}`,
            row: Math.floor(index / count)
        };
    });
    const rows = Math.max(1, Math.ceil(chosen.length / count));
    return {
        cards,
        titles,
        title: typeof layer === 'string' && layer in titles ? titles[layer]! : '',
        empty: chosen.length === 0,
        some: chosen.length > 0,
        columns: Object.fromEntries(Array.from({ length: count }, (_, index) => [`l${index}`, { _title: '' }])),
        theme: { board: { column: `${CARD_WIDTH}px`, card: `${CARD_HEIGHT + CARD_GAP}px`, gap: `${CARD_GAP}px`, height: `${rows * (CARD_HEIGHT + CARD_GAP)}px` } }
    };
}

/**
 * The read of the previews of the cards on screen, or null with none: the names of the board's cards whose place,
 * at the view's pan and zoom, falls on a screen of at most `SEEN_WIDTH` by `SEEN_HEIGHT`, in their order, at most
 * `MOST_PREVIEWS`. Zoomed out past the names line (`names`) no card is drawn, so nothing is asked
 */
export function componentPreviewAsk(app: unknown, cards: unknown, view: unknown, names: unknown): Record<string, Json> | null {
    if (typeof app !== 'string' || app === '' || names === true || !isRecord(cards)) return null;
    const at = isRecord(view) ? view : {};
    const zoom = typeof at['zoom'] === 'number' && at['zoom'] > 0 ? at['zoom'] : 1;
    const x = typeof at['x'] === 'number' ? at['x'] : 0;
    const y = typeof at['y'] === 'number' ? at['y'] : 0;
    const seen: string[] = [];
    for (const card of Object.values(cards)) {
        if (!isRecord(card) || typeof card['name'] !== 'string') continue;
        const lane = Number(text(card['column']).slice(1)) || 0;
        const row = typeof card['row'] === 'number' ? card['row'] : 0;
        const left = x + lane * (CARD_WIDTH + CARD_GAP) * zoom;
        const top = y + (BOARD_TOP + row * (CARD_HEIGHT + CARD_GAP)) * zoom;
        if (left + CARD_WIDTH * zoom < 0 || left > SEEN_WIDTH || top + CARD_HEIGHT * zoom < 0 || top > SEEN_HEIGHT) continue;
        seen.push(card['name']);
        if (seen.length === MOST_PREVIEWS) break;
    }
    return seen.length === 0 ? null : { app, names: JSON.stringify(seen) };
}

/** A copy of a node with a value set at a dotted path, the records on the way made when missing */
function withValue(node: Json, path: string, value: Json): Json {
    const keys = path.split('.');
    const top: Record_ = isRecord(node) ? { ...node } : {};
    let at = top;
    for (const key of keys.slice(0, -1)) {
        const next: Record_ = isRecord(at[key]) ? { ...(at[key] as Record_) } : {};
        at[key] = next;
        at = next;
    }
    at[keys.at(-1)!] = value;
    return top as Json;
}

/**
 * The component the drill draws: the drawn node of the read (`focus`, the server's preview of one component) with
 * each setting's value at its path, so a setting changed redraws it; null while the read has none
 */
export function componentTrial(focus: unknown, settings: unknown): Record<string, Json> {
    const read = isRecord(focus) ? focus : {};
    const noSettings = !isRecord(settings) || Object.keys(settings).length === 0;
    if (!isRecord(read['preview'])) return { node: null, none: true, noSettings };
    let node = read['preview'] as Json;
    for (const setting of Object.values(isRecord(settings) ? settings : {})) {
        if (!isRecord(setting) || typeof setting['path'] !== 'string' || setting['value'] === undefined) continue;
        const value = setting['kind'] === 'number' && typeof setting['value'] === 'string' ? Number(setting['value']) : setting['value'];
        node = withValue(node, setting['path'], value as Json);
    }
    return { node, none: false, noSettings };
}

/**
 * One component of the workspace's opened: its title and note (with its mark), its tree as JSON laid out, its search
 * fields (purposes one per line), its scope (`app`: this app's alone, `owner`: every app's, `other`: another app's),
 * its exposed paths, what uses it, and whether Delete is offered (nothing uses it). `found` is false while the read
 * holds no component of that name
 */
export function componentDrill(read: unknown, chosen: unknown, words: Readonly<Record<string, string>>, library: unknown = {}): Record<string, Json> {
    const component = ownComponents(read).find((each) => each['name'] === chosen);
    // one of the library's or the universal org's: its preview and settings alone
    const shown = component === undefined ? allCards(read, library, words).find((each) => each.name === chosen) : undefined;
    if (shown !== undefined) return { found: true, own: false, notOwn: true, title: shown.name, note: `${words[`mark_${shown.mark}`] ?? ''} · ${shown.note}`, tree: '', summary: '', category: '', purposes: '', scope: 'owner', exposes: {}, used: '', noDelete: true };
    if (component === undefined) return { found: false, own: false, notOwn: true, title: '', note: '', tree: '', summary: '', category: '', purposes: '', scope: 'owner', exposes: {}, used: '', noDelete: true };
    const mark = ownMark(component, isRecord(read) ? read : {});
    const exposes = Array.isArray(component['exposes']) ? component['exposes'].filter(isRecord) : [];
    const users = [...list(component['usedBy']), ...list(component['usedIn'])];
    return {
        found: true,
        own: true,
        notOwn: false,
        title: text(component['name']),
        note: `${filled(words[`mark_${mark}`] ?? '', { app: text(component['app']) })} · ${text(component['summary']) || (words['byName'] ?? '')}`,
        tree: JSON.stringify(component['tree'] ?? {}, null, 2),
        summary: text(component['summary']),
        category: text(component['category']),
        purposes: list(component['purposes']).join('\n'),
        scope: mark === 'app' ? 'app' : mark === 'otherApp' ? 'other' : 'owner',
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
    /** Whose the component is: `app`, this app's alone, or `owner`, every app's; `other` (another app's) is left as it is */
    readonly scope?: unknown;
}

/**
 * The write the person asked for (`go`: create, details, tree or delete), or null while nothing is asked, the
 * component is not in the read, a new name is empty or the tree typed is not JSON. A component made takes the chosen
 * layer's category and the scope chosen; every write of a component sends the revision it was read at
 */
export function componentWrite(app: unknown, read: unknown, chosen: unknown, go: unknown, form: unknown, layer: unknown = ''): Record<string, Json> | null {
    if (typeof app !== 'string' || app === '') return null;
    const fields = (isRecord(form) ? form : {}) as ComponentViewForm;
    if (go === 'create') {
        const name = text(fields.name).trim();
        const category: Record<string, Json> = (COMPONENT_VIEW_CATEGORIES as readonly unknown[]).includes(layer) ? { category: layer as string } : {};
        return name === '' ? null : { app, action: 'create', name, scope: fields.scope === 'owner' ? 'owner' : 'app', ...category };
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
                purposes: text(fields.purposes).split('\n').map((line) => line.trim()).filter((line) => line !== ''),
                ...((fields.scope === 'app' || fields.scope === 'owner') && { scope: fields.scope })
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
