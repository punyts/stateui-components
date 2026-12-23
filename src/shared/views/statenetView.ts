type Record_ = Record<string, unknown>;

/*
 * The Statenet view as a page of its own (docs/design/editor-all-stateui.md, 5d): the owner's tree from the graph read
 * as the cards and links of a tree diagram (`statenetView`), what a card chosen asks of the editor (`statenetPick`) and
 * the line the page says (`statenetSaid`). The page's computes run them in the browser (embeddedApp's functions)
 */

/** The kinds of a node of the tree, each with its word (`kind_<kind>`) */
const KINDS = [
    'app', 'state', 'dataset', 'personal', 'model', 'theme', 'module', 'component', 'connection', 'endpoint', 'shared', 'otherApp', 'screen', 'binding',
    'record', 'field', 'unit', 'pattern', 'person', 'instance', 'node', 'index', 'token', 'overlay', 'function', 'library'
];
/** The notes a card says (`note_<name>`) */
const NOTES = [
    'unused', 'anotherApp', 'more', 'person', 'lastUsed', 'entries', 'token', 'fenced', 'away', 'revision', 'orderedBy', 'held', 'overlaid', 'function',
    'ofModel', 'authority', 'shared', 'defaultTheme', 'personal', 'sharedBy', 'anotherOwner', 'otherApp', 'missing'
];
/** What a function is and where it runs (`fn_<name>`) */
const FUNCTION_WORDS = ['compute', 'effect', 'expression', 'server', 'browser'];
/** The groups of a logic module's units and the kind of unit each holds (`unit_<kind>`) */
const GROUP_KINDS: Readonly<Record<string, string>> = { machines: 'machine', rules: 'rule', tables: 'table', computes: 'compute', effects: 'effect' };

/** The page's words, by name: each a hidden text of the page that its locale translates */
export const STATENET_WORDS: readonly string[] = [
    ...KINDS.map((kind) => `kind_${kind}`),
    ...NOTES.map((note) => `note_${note}`),
    ...FUNCTION_WORDS.map((name) => `fn_${name}`),
    ...Object.values(GROUP_KINDS).map((kind) => `unit_${kind}`),
    'addTo', 'showFewer', 'refused'
];

/** The leaves below a part: the diagram wraps them in one block beside it */
const LEAVES = ['screen', 'binding', 'personal', 'state', 'record', 'field', 'unit', 'endpoint', 'shared', 'otherApp', 'instance'];
/** How many parts a branch shows that the app does not use, before a pill for the rest */
const UNUSED_SHOWN = 6;
/** The id of the pill at the end of a branch, which shows all of its parts or fewer */
const MORE = '#more';

const isRecord = (value: unknown): value is Record_ => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
/** A word with its `{name}` places filled */
const fill = (word: unknown, values: Readonly<Record<string, string | number>>): string => text(word).replace(/\{(\w+)\}/g, (whole, name: string) => (name in values ? String(values[name]) : whole));
const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((each): each is string => typeof each === 'string') : []);

/** One node of the graph read (`GET /edit/<id>/views/graph`), as the server gives it */
type GraphNode = Record_ & { readonly id: string; readonly parent: string | null; readonly kind: string; readonly label: string };

/** The nodes of the graph read, a parent before its children; empty before it */
function graphNodes(read: unknown): GraphNode[] {
    if (!isRecord(read) || !Array.isArray(read['nodes'])) return [];
    return read['nodes'].filter((node): node is GraphNode => isRecord(node) && typeof node['id'] === 'string').map((node) => ({
        ...node,
        parent: typeof node['parent'] === 'string' ? node['parent'] : null,
        kind: text(node['kind']),
        label: text(node['label'])
    }));
}

/** Where a namespace stands now: its revision, the node that orders it (and the epoch), and a write token holding it */
function whereText(node: GraphNode, words: Readonly<Record<string, string>>): string {
    const authority = isRecord(node['authority']) ? node['authority'] : undefined;
    return [
        node['revision'] !== undefined ? fill(words['note_revision'], { revision: String(node['revision']) }) : '',
        authority ? fill(words['note_orderedBy'], { node: text(authority['node']), epoch: String(authority['epoch'] ?? '') }) : '',
        node['held'] ? text(words['note_held']) : '',
        node['overlaid'] ? text(words['note_overlaid']) : ''
    ].filter(Boolean).join(' · ');
}

/** What a card says of its node's kind */
function kindNote(node: GraphNode, words: Readonly<Record<string, string>>): string {
    const unused = node['used'] ? '' : text(words['note_unused']);
    const joined = (said: string): string => [said, unused].filter(Boolean).join(' · ');
    const note = text(node['note']);
    const date = (value: unknown, time: boolean): string => {
        const at = new Date(typeof value === 'string' || typeof value === 'number' ? value : NaN);
        if (Number.isNaN(at.getTime())) return '';
        return time ? at.toLocaleString() : at.toLocaleDateString();
    };
    switch (node.kind) {
        case 'app': return node['current'] ? text(words['note_authority']) + (node['count'] ? ' · ' + fill(words['note_shared'], { count: String(node['count']) }) : '') : text(words['note_anotherApp']);
        case 'theme': return joined(node['isDefault'] ? text(words['note_defaultTheme']) : '');
        case 'binding': return '$.data.' + note;
        case 'personal': return fill(words['note_personal'], { model: note });
        case 'dataset': return joined(note ? fill(words['note_ofModel'], { model: note }) : '');
        case 'record': return '';
        case 'unit': return text(words[`unit_${GROUP_KINDS[note] ?? ''}`]) || note;
        case 'shared': return fill(words['note_sharedBy'], { name: note || text(words['note_anotherOwner']) });
        case 'otherApp': return fill(words['note_otherApp'], { path: note });
        case 'person': return text(words['note_person']);
        case 'instance': return fill(words['note_lastUsed'], { date: date(node['updatedAt'], false) });
        case 'endpoint': return node['missing'] ? fill(words['note_missing'], { connection: note }) : note;
        case 'function': {
            const fn = isRecord(node['fn']) ? node['fn'] : {};
            const runs = strings(fn['runs']).map((side) => text(words[`fn_${side}`]) || side).join(', ');
            return joined(fill(words['note_function'], { kind: text(words[`fn_${note}`]) || note, runs }));
        }
        case 'library': return joined('');
        case 'model': case 'module': case 'component': case 'connection': case 'pattern': return joined(note);
        case 'index': return fill(words['note_entries'], { count: note });
        case 'token': {
            const token = isRecord(node['token']) ? node['token'] : {};
            return [
                fill(words['note_token'], { subject: note, date: date(token['until'], true) }),
                token['status'] === 'fenced' ? text(words['note_fenced']) : '',
                token['connected'] ? '' : text(words['note_away'])
            ].filter(Boolean).join(' · ');
        }
        case 'overlay': return '';
        default: return note;
    }
}

/** What a card says below its label: its kind's note and where it stands */
export function statenetNote(node: GraphNode, words: Readonly<Record<string, string>>): string {
    return [kindNote(node, words), whereText(node, words)].filter(Boolean).join(' · ');
}

/**
 * The nodes drawn: every branch, each part the app uses, the parts made this visit and the first UNUSED_SHOWN others of
 * a branch (all of them once the branch is opened). A part the app does not use is drawn without what it holds; its
 * editor shows that. The read lists a parent before its children, so one pass decides
 */
function shownNodes(nodes: readonly GraphNode[], opened: string, made: ReadonlySet<string>): { shown: Set<string>; hidden: Map<string, number> } {
    const byId = new Map(nodes.map((node) => [node.id, node]));
    const shown = new Set<string>();
    const unused = new Map<string, number>();
    const hidden = new Map<string, number>();
    for (const node of nodes) {
        const parent = node.parent === null ? undefined : byId.get(node.parent);
        if (parent && !shown.has(parent.id)) continue;
        const isPart = parent !== undefined && parent.kind === 'branch' && parent.parent === '$';
        if (isPart && !node['used'] && opened !== parent.id && !made.has(node.id)) {
            const count = (unused.get(parent.id) ?? 0) + 1;
            unused.set(parent.id, count);
            if (count > UNUSED_SHOWN) {
                hidden.set(parent.id, (hidden.get(parent.id) ?? 0) + 1);
                continue;
            }
        }
        if (parent && parent.kind !== 'branch' && parent.kind !== 'owner' && !parent['used']) continue;
        shown.add(node.id);
    }
    return { shown, hidden };
}

/** One card of the page: the record its template draws */
function cardOf(node: GraphNode, note: string, words: Readonly<Record<string, string>>): Record_ {
    const pill = node.kind === 'branch' || node.kind === 'owner';
    const leaf = LEAVES.includes(node.kind);
    const add = text(node['add']);
    return {
        id: node.id,
        parent: node.parent ?? '',
        wrap: leaf,
        label: node.label,
        kind: pill ? '' : text(words[`kind_${node.kind}`]) || node.kind,
        note,
        noKind: pill,
        noNote: note === '',
        noAdd: add === '',
        addLabel: add === '' ? '' : fill(words['addTo'], { path: node.id }),
        // A part has room around its texts; a pill and a leaf of a block less
        padding: pill || leaf ? 'sm' : 'md',
        corners: pill ? 'pill' : 'rounded',
        // A part the app does not use, or one outside the owner's, lies flat; the app being edited is selected
        elevation: pill || !node['used'] || node['outside'] ? 'flat' : 'raised',
        current: node['current'] === true,
        muted: !pill && !node['used']
    };
}

/**
 * The tree as Statenet's page draws it: the cards shown, a pill at the end of each branch with parts left out (or one
 * that shows fewer, on the branch opened), and the links between cards shown. `opened` is the branch that shows all of
 * its parts; `made` the parts made this visit, drawn whether or not the app uses them
 */
export function statenetView(read: unknown, opened: unknown, made: unknown, words: Readonly<Record<string, string>>): { nodes: Record_[]; links: Record_[] } {
    const nodes = graphNodes(read);
    const branch = text(opened);
    const { shown, hidden } = shownNodes(nodes, branch, new Set(strings(made)));
    const cards: Record_[] = [];
    const pills: Record_[] = [];
    for (const node of nodes) {
        if (!shown.has(node.id)) continue;
        const pill = node.kind === 'branch' || node.kind === 'owner';
        const more = typeof node['more'] === 'number' && node['more'] > 0 ? fill(words['note_more'], { count: node['more'] }) : '';
        cards.push(cardOf(node, pill ? '' : [statenetNote(node, words), more].filter(Boolean).join(' · '), words));
        // A branch with parts left out ends in a pill that shows them all; the opened one in a pill that shows fewer
        if (!pill || node.parent !== '$') continue;
        const left = hidden.get(node.id) ?? 0;
        if (left === 0 && branch !== node.id) continue;
        const label = left > 0 ? fill(words['note_more'], { count: left }) : text(words['showFewer']);
        pills.push({ ...cardOf({ id: node.id + MORE, parent: node.id, kind: 'branch', label, used: true }, '', words), wrap: false, noAdd: true });
    }
    const edges = isRecord(read) && Array.isArray(read['edges']) ? read['edges'].filter(isRecord) : [];
    const links = edges
        .filter((edge) => shown.has(text(edge['from'])) && shown.has(text(edge['to'])))
        .map((edge) => ({ from: text(edge['from']), to: text(edge['to']), kind: text(edge['kind']), label: text(edge['label']) }));
    return { nodes: [...cards, ...pills], links };
}

/**
 * What the card chosen asks: a pill opens its branch or shows fewer (`toggle`, the branch opened after) and asks nothing of
 * the editor (`open` null), any
 * other card asks the editor to open it at the side (`open` its id), and none chosen to close the side (`open` '')
 */
export function statenetPick(selected: unknown, opened: unknown): { open: string | null; toggle: string | null } {
    const id = text(selected);
    if (!id.endsWith(MORE)) return { open: id, toggle: null };
    const branch = id.slice(0, -MORE.length);
    return { open: null, toggle: text(opened) === branch ? '' : branch };
}

/**
 * The page's line: what the editor said last (`outside` { status, refusal }, a change at the side) or why the tree
 * could not be read (its read's status an error); a refusal the person closed opens again for the next one
 */
export function statenetSaid(outside: unknown, readStatus: unknown, readError: unknown, words: Readonly<Record<string, string>>): { status: string; noStatus: boolean; refusal: string; noRefusal: boolean; refusalOpen: boolean } {
    const said = isRecord(outside) ? outside : {};
    const failed = isRecord(readStatus) && readStatus['state'] === 'error' && isRecord(readError) ? (isRecord(readError['value']) ? text(readError['value']['message']) : '') || text(readError['reason']) || text(words['refused']) : '';
    const refusal = failed || text(said['refusal']);
    const status = refusal === '' ? text(said['status']) : '';
    return { status, noStatus: status === '', refusal, noRefusal: refusal === '', refusalOpen: refusal !== '' };
}
