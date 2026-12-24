import { nodeAt, parentPath } from '@punyts/stateui-app/document';
import { languageNamer, localeRefusal } from './localeView.js';

/**
 * The inspector's writes as the editor's logic (docs/design/editor-all-stateui.md, 6j). Every change a person makes to
 * the selected part comes as one ask (`inspectAsk`, `{ kind, …, at }`): a section's write (the name, data, layout,
 * events and properties sections' computes make them), a property or the theme set, a part removed, the selected part
 * moved before or after its sibling. `inspectStep` folds each ask into a queue of writes and sends them one at a time
 * through the inspector's write effects (`inspectWrite` for nodes, `inspectViewsWrite` for logic units and
 * translations), each with its Undo step; it folds each answer in: a write made goes on to the next of its change and
 * keeps what the section holds, a write refused says why in the person's words, drops the rest of its change and has
 * the part read again. `inspectShown` draws the requests, what the inspector says and the asks of the editor that
 * follow (a part to select, a view or a logic unit to open, a tab to show, what a section holds).
 */

type JsonRecord = Record<string, unknown>;
type Words = Readonly<Record<string, string>>;

/** The words of the inspector's writes, by the name each is an input of */
export const WRITE_WORDS = [
    'saving', 'saved', 'changedElsewhere', 'changeRefused', 'refusedElsewhere', 'refusedScreen', 'refusedParams', 'refusedLink', 'refusedOnLinked', 'refusedRule', 'expressionInvalid',
    'translationNotSaved', 'refusedPath', 'refusedLinked', 'refusedDefault', 'nameTaken', 'nameFixed', 'nameInUse', 'nameShape', 'nameTooMany', 'lang'
] as const;

/** A write of the queue: the effect it goes through, its request, how its refusal is said, and what follows it */
interface Entry {
    seq: number;
    /** The change it is part of: a refusal drops the rest of it */
    change: number;
    holder: 'nodes' | 'views';
    body: JsonRecord;
    refusal: 'nodes' | 'units' | 'locale';
    /** What its section holds, kept once it is made (the last write of its change) */
    keep?: { section: string; held: unknown };
    /** The part it removes: the selection is let go of when it is in it */
    removes?: string;
}

/** What the inspector says: a text and whether it is a refusal, stamped */
interface Said {
    text: string;
    refused: boolean;
    at: number;
}

/** What the inspector's writes hold between runs */
export interface WritesHeld {
    seen: Record<string, string>;
    seq: number;
    queue: Entry[];
    out: Entry | null;
    said: Said | null;
    /** Counted up when the part is read again as it is (a write refused, the fields to drop what was typed) */
    again: number;
    select: { path: string; at: number } | null;
    view: { view: string; at: number } | null;
    unit: { unit: string; at: number } | null;
    tab: { tab: string; at: number } | null;
    keep: { section: string; held: unknown; at: number } | null;
}

/** What the step reads besides its sources: the app, the part selected, its node, the live document and the tab */
interface Context {
    app: string;
    selected: string;
    info: JsonRecord | null;
    document: JsonRecord | null;
    tab: string;
}

const isRecord = (value: unknown): value is JsonRecord => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const fill = (word: string, values: Readonly<Record<string, unknown>>): string => word.replace(/\{(\w+)\}/g, (whole, name: string) => (name in values ? String(values[name]) : whole));
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

function start(): WritesHeld {
    return { seen: {}, seq: 0, queue: [], out: null, said: null, again: 0, select: null, view: null, unit: null, tab: null, keep: null };
}

const heldOf = (value: unknown): WritesHeld => (isRecord(value) && Array.isArray(value['queue']) ? (structuredClone(value) as unknown as WritesHeld) : start());

function lastKey(path: string): string {
    return path.slice(path.lastIndexOf('.') + 1);
}

function parentOf(path: string): string | null {
    return parentPath(path) ?? null;
}

/** A write of an Undo step in the form the editor's write effects replay it (statenet's `history.ts`) */
function effectWrite(app: string, write: unknown): JsonRecord {
    const each = isRecord(write) ? write : {};
    if (Array.isArray(each['operations'])) return { effect: 'nodesWrite', request: { app, operations: each['operations'] } };
    if (Array.isArray(each['units'])) return { effect: 'viewsWrite', request: { app, what: 'logic', units: each['units'] } };
    return { effect: 'viewsWrite', request: { app, what: 'locale', language: each['language'], writes: each['writes'] } };
}

function say(held: WritesHeld, words: Words, word: string, refused = false, values: Readonly<Record<string, unknown>> = {}): void {
    held.seq += 1;
    held.said = { text: fill(text(words[word]) || word, values), refused, at: held.seq };
}

function sayText(held: WritesHeld, line: string, refused: boolean): void {
    held.seq += 1;
    held.said = { text: line, refused, at: held.seq };
}

function stamp<T extends object>(held: WritesHeld, value: T): T & { at: number } {
    held.seq += 1;
    return { ...value, at: held.seq };
}

/** Puts the writes of one change on the queue */
function enqueue(held: WritesHeld, entries: Omit<Entry, 'seq' | 'change'>[]): void {
    held.seq += 1;
    const change = held.seq;
    for (const entry of entries) {
        held.seq += 1;
        held.queue.push({ ...entry, seq: held.seq, change });
    }
}

/** What the selected part holds for a property, or its component's default */
function currentValue(info: JsonRecord, name: string): unknown {
    const settings = isRecord(info['settings']) ? info['settings'] : {};
    if (name in settings) return settings[name];
    const component = isRecord(info['component']) ? info['component'] : {};
    const properties = isRecord(component['properties']) ? component['properties'] : {};
    const shape = properties[name];
    return isRecord(shape) ? shape['default'] : undefined;
}

/**
 * A section's write: a problem said, a part to select, a view or unit to open, or the writes it makes (nodes, then logic
 * units; or one language's translations), each a step of Undo
 */
function sectionWrite(held: WritesHeld, context: Context, section: string, written: JsonRecord, words: Words): void {
    if (typeof written['problem'] === 'string') {
        say(held, words, written['problem'], true, isRecord(written['values']) ? written['values'] : {});
        return;
    }
    if (typeof written['select'] === 'string') {
        held.select = stamp(held, { path: written['select'] });
        return;
    }
    const keep = written['held'] !== undefined ? { section, held: written['held'] } : undefined;
    if (typeof written['view'] === 'string') {
        if (keep !== undefined) held.keep = stamp(held, keep);
        held.view = stamp(held, { view: written['view'] });
        return;
    }
    if (typeof written['unit'] === 'string') {
        held.unit = stamp(held, { unit: written['unit'] });
        return;
    }
    const operations = Array.isArray(written['operations']) ? written['operations'] : [];
    const units = Array.isArray(written['units']) ? written['units'] : [];
    const locale = isRecord(written['locale']) && typeof written['locale']['language'] === 'string' && Array.isArray(written['locale']['writes']) ? written['locale'] : null;
    if (operations.length === 0 && units.length === 0 && locale === null) {
        if (keep !== undefined) held.keep = stamp(held, keep);
        chooser(held, context, section, written['held']);
        return;
    }
    if (context.selected === '') return;
    const what = fill(text(written['what']), isRecord(written['values']) ? written['values'] : {});
    if (locale !== null) {
        const language = locale['language'] as string;
        const writes = locale['writes'] as JsonRecord[];
        const first = isRecord(writes[0]) ? writes[0] : {};
        const before = locale['held'];
        const back = typeof before === 'string' && before !== '' ? { tree: first['tree'], op: 'set', path: first['path'], value: before } : { tree: first['tree'], op: 'remove', path: first['path'] };
        const undo = { what, back: [effectWrite(context.app, { language, writes: [back] })] };
        enqueue(held, [{ holder: 'views', body: { what: 'locale', language, writes, undo }, refusal: 'locale', ...(keep !== undefined && { keep }) }]);
        return;
    }
    const back = Array.isArray(written['back']) ? written['back'] : [];
    const way = Array.isArray(written['undo']) ? written['undo'] : back.length > 0 ? [{ operations: back }] : null;
    const undo = way === null ? undefined : { what, back: way.map((write) => effectWrite(context.app, write)) };
    const entries: Omit<Entry, 'seq' | 'change'>[] = [];
    if (operations.length > 0) entries.push({ holder: 'nodes', body: { operations, ...(undo !== undefined && { undo }) }, refusal: 'nodes' });
    if (units.length > 0) entries.push({ holder: 'views', body: { what: 'logic', units }, refusal: 'units' });
    const last = entries[entries.length - 1];
    if (last !== undefined && keep !== undefined) last.keep = keep;
    enqueue(held, entries);
}

/**
 * A link chooser opened on a property the part's events write (a field's Value) is drawn with the values its events
 * write, on the Events tab: the inspector shows that tab once, as the chooser opens
 */
function chooser(held: WritesHeld, context: Context, section: string, sectionHeld: unknown): void {
    if (section !== 'properties' || !isRecord(sectionHeld) || !isRecord(sectionHeld['linking']) || context.info === null) return;
    const linking = sectionHeld['linking'];
    if (typeof linking['name'] !== 'string' || (linking['group'] !== null && linking['group'] !== undefined) || context.tab === 'events') return;
    const component = isRecord(context.info['component']) ? context.info['component'] : {};
    const properties = isRecord(component['properties']) ? component['properties'] : {};
    const shape = properties[linking['name']];
    if (isRecord(shape) && Array.isArray(shape['writtenOn'])) held.tab = stamp(held, { tab: 'events' });
}

/** One ask of the person's: the writes it makes go on the queue */
function onAsk(held: WritesHeld, context: Context, ask: JsonRecord, words: Words): void {
    const kind = text(ask['kind']);
    if (kind === 'section' && isRecord(ask['write'])) {
        sectionWrite(held, context, text(ask['section']), ask['write'], words);
        return;
    }
    if (kind === 'remove') {
        const path = text(ask['path']) || context.selected;
        if (path === '' || parentOf(path) === null) return;
        enqueue(held, [{ holder: 'nodes', body: { operations: [{ op: 'remove', path }] }, refusal: 'nodes', removes: path }]);
        return;
    }
    if (context.selected === '' || context.info === null || context.info['path'] !== context.selected) return;
    const selected = context.selected;
    if (kind === 'property' && typeof ask['name'] === 'string') {
        const name = ask['name'];
        const value = ask['value'];
        const now = currentValue(context.info, name);
        if (value === undefined || same(value, now) || ((value === '' || value === null) && now === undefined)) return;
        enqueue(held, [{ holder: 'nodes', body: { operations: [{ op: 'set', path: `${selected}.${name}`, value }] }, refusal: 'nodes' }]);
        return;
    }
    if (kind === 'theme' && isRecord(ask['theme'])) {
        const theme = ask['theme'];
        const settings = isRecord(context.info['settings']) ? context.info['settings'] : {};
        const empty = Object.keys(theme).length === 0;
        if (same(theme, settings['theme'] ?? {}) || (empty && settings['theme'] === undefined)) return;
        const path = `${selected}.theme`;
        enqueue(held, [{ holder: 'nodes', body: { operations: [empty ? { op: 'remove', path } : { op: 'set', path, value: theme }] }, refusal: 'nodes' }]);
        return;
    }
    if (kind === 'move' && (ask['step'] === 1 || ask['step'] === -1)) {
        const parent = parentOf(selected);
        const node = parent === null || context.document === null ? undefined : nodeAt(context.document, parent);
        const keys = node !== undefined && isRecord(node['children']) ? Object.keys(node['children']) : [];
        const from = keys.indexOf(lastKey(selected));
        const to = from + (ask['step'] as number);
        if (from < 0 || to < 0 || to >= keys.length) return;
        enqueue(held, [{ holder: 'nodes', body: { operations: [{ op: 'move', path: selected, ...(ask['step'] === -1 ? { before: keys[to] } : { after: keys[to] }) }] }, refusal: 'nodes' }]);
    }
}

/** What a node write's refusal says in the person's words, by its code; any other shows the tool's message */
export function refusalText(error: unknown, operations: readonly unknown[], words: Words): string {
    if (!isRecord(error)) return '';
    const ops = operations.filter(isRecord);
    const code = error['code'];
    if (code === 'SUI-NODE-ID-TWICE') {
        const named = ops.find((operation) => operation['op'] === 'set' && /\.@id$/.test(text(operation['path'])));
        if (named !== undefined) return fill(text(words['nameTaken']), { name: named['value'] });
    }
    if (code === 'SUI-ROUTE-SCREEN' || code === 'SUI-ROUTE-PARAMS') {
        // The write's own navigate or screen (a link's params are refused beside its screen), or one elsewhere in the
        // app, which is named by its path
        const at = text(error['statePath']);
        const own = ops.some((operation) => {
            const path = text(operation['path']);
            return at === path || at.startsWith(`${path}.`) || at === path.replace(/\.screen$/, '.params');
        });
        if (!own) return fill(text(words['refusedElsewhere']), { path: at });
        return text(words[code === 'SUI-ROUTE-SCREEN' ? 'refusedScreen' : 'refusedParams']);
    }
    if (code === 'SUI-LINK-MISSING' && ops.some((operation) => /\.<-[^.]+$/.test(text(operation['path'])))) return text(words['refusedLink']);
    if (code === 'SUI-ON-LINKED') return text(words['refusedOnLinked']);
    return text(error['message']);
}

/** The first error of a refusal's answer that is not a warning */
function firstError(body: JsonRecord): JsonRecord | undefined {
    const errors = Array.isArray(body['errors']) ? body['errors'].filter(isRecord) : [];
    return errors.find((error) => error['severity'] !== 'warning') ?? errors[0];
}

/** The write out answered: made, it goes on with its change; refused, it says why and drops the rest of its change */
function answered(held: WritesHeld, context: Context, state: string, error: unknown, words: Words): void {
    const entry = held.out;
    if (entry === null) return;
    held.out = null;
    if (state === 'ready') {
        say(held, words, 'saved');
        if (entry.keep !== undefined) held.keep = stamp(held, entry.keep);
        if (entry.removes !== undefined && (context.selected === entry.removes || context.selected.startsWith(`${entry.removes}.`))) held.select = stamp(held, { path: '' });
        return;
    }
    held.queue = held.queue.filter((each) => each.change !== entry.change);
    const failure = isRecord(error) ? error : {};
    const body = isRecord(failure['value']) ? failure['value'] : {};
    if (failure['status'] === undefined) {
        say(held, words, entry.refusal === 'locale' ? 'translationNotSaved' : 'changeRefused', true);
        return;
    }
    if (failure['status'] === 409) {
        say(held, words, 'changedElsewhere', true);
        if (entry.refusal !== 'units') held.again += 1;
        return;
    }
    const first = firstError(body);
    if (entry.refusal === 'units') {
        const code = first?.['code'];
        sayText(held, (code === 'SUI-LOGIC-PATH' ? text(words['refusedRule']) : code === 'SUI-LOGIC-EXPRESSION' ? text(words['expressionInvalid']) : '') || text(first?.['message']) || text(body['message']) || text(words['changeRefused']), true);
        return;
    }
    if (entry.refusal === 'locale') {
        const known = localeRefusal(body['errors']);
        const writes = Array.isArray(entry.body['writes']) ? entry.body['writes'].filter(isRecord) : [];
        const line = known === undefined ? '' : fill(text(words[known.word]), { path: known.path || text(writes[0]?.['path']), name: languageNamer(words['lang'])(text(entry.body['language'])) });
        sayText(held, line || text(first?.['message']) || text(body['message']) || text(words['changeRefused']), true);
    } else {
        const operations = Array.isArray(entry.body['operations']) ? entry.body['operations'] : [];
        sayText(held, refusalText(first, operations, words) || text(body['message']) || text(words['changeRefused']), true);
    }
    held.again += 1;
}

/** The asks and the answers, by the input each is: an ask of the person's, and the state of each write effect */
const ANSWERS = ['nodes', 'views'] as const;

/**
 * Folds into what the writes hold every source that changed since it last looked: the answers of the write out first,
 * then the person's ask; then sends the next write of the queue when none is out
 */
export function inspectStep(heldValue: unknown, sources: unknown, words: Words): { next: WritesHeld } {
    const held = heldOf(heldValue);
    const given = isRecord(sources) ? sources : {};
    const context: Context = {
        app: text(given['app']),
        selected: text(given['selected']),
        info: isRecord(given['info']) ? given['info'] : null,
        document: isRecord(given['live']) && isRecord(given['live']['document']) ? given['live']['document'] : null,
        tab: text(given['tab'])
    };
    for (const holder of ANSWERS) {
        const status = given[`${holder}Status`];
        const json = JSON.stringify(status ?? null);
        if (held.seen[holder] === json) continue;
        held.seen[holder] = json;
        const state = isRecord(status) ? text(status['state']) : '';
        if (held.out?.holder === holder && (state === 'ready' || state === 'error')) answered(held, context, state, given[`${holder}Error`], words);
    }
    const ask = given['ask'];
    const json = JSON.stringify(ask ?? null);
    if (held.seen['ask'] !== json) {
        held.seen['ask'] = json;
        if (isRecord(ask)) onAsk(held, context, ask, words);
    }
    if (held.out === null && held.queue.length > 0) {
        held.out = held.queue.shift() as Entry;
        say(held, words, 'saving');
    }
    return { next: held };
}

/** What the inspector's writes draw: the request of each write effect, what is said, and the asks of the editor */
export function inspectShown(heldValue: unknown, app: unknown): Record<string, unknown> {
    const held = heldOf(heldValue);
    const out = held.out;
    const request = (holder: Entry['holder']): JsonRecord | null => (out !== null && out.holder === holder ? { app: text(app), ...out.body, at: out.seq } : null);
    return {
        nodes: request('nodes'),
        views: request('views'),
        said: held.said,
        again: held.again,
        select: held.select,
        view: held.view,
        unit: held.unit,
        tab: held.tab,
        keep: held.keep
    };
}
