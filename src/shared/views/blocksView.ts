import { libraryOf, nodeAt, screenInfoOf } from '@punyts/stateui-app/document';
import type { EditorLibrary, RecordsPart } from '@punyts/stateui-app/document';

/**
 * The Blocks modal and placing as the editor's logic (docs/design/editor-all-stateui.md, 6k). `blocksStep` folds into
 * what the Blocks hold (`BlocksHeld`) every source that changed: the component catalog read once (`GET
 * /edit/<id>/components`) and each library layer read the first time it is shown (`GET /edit/<id>/views/blocks`), the
 * layer, group and search chosen, a card pressed or dragged, a drag let go, Cancel and Escape, the tool, the modal's
 * open state, what the board relays (a drop zone of the live card, a zone of the board, a + of the Layout layer) and
 * the answers of the placing writes. `blocksShown` draws the cards, the groups, the hint and the placing line, and asks
 * for the rest: the drop zones of the live card (`dropping`) or the board (`zones`), the tool, the modal open or
 * closed, the layer and group, the part to select, the request for the agent, and each write, one at a time (a node
 * write through `placeWrite`, a block through `blocksWrite`). The icons the cards name that the core set lacks
 * (`icons`) go to the runtime's icons by the page, which logic does not write.
 */

type JsonRecord = Record<string, unknown>;
type Words = Readonly<Record<string, string>>;

/** The component categories and the library's groups whose names are words of the page */
export const BLOCK_CATEGORIES = ['layout', 'navigation', 'forms', 'data', 'feedback', 'overlays', 'content', 'conversation', 'graphics'] as const;
export const BLOCK_GROUPS = ['business', 'common', 'industry', 'personal', 'science', 'universal', 'theme', 'ui', 'diagrams', 'illustration', 'nature', 'people', 'objects', 'places', 'textures', 'scenes'] as const;
const LAYOUT_TYPES = ['row', 'column', 'grid', 'adhoc'] as const;

/** The words of the Blocks and placing, by the name each is an input of */
export const BLOCKS_WORDS = [
    'saving', 'saved', 'changedElsewhere', 'changeRefused', 'failed', 'cancelled', 'pick', 'hint', 'all', 'placeInto', 'placeIntoHint', 'placeComponent', 'placeDrop', 'placeData',
    'placeDataApp', 'placeTheme', 'placeLogic', 'placeScreen', 'undoPlace', 'blocksFailed', 'clip', 'askScreen', 'askLogic', 'screenFirst', 'screenAfter', 'bound', 'linked', 'themed',
    'layoutName', ...LAYOUT_TYPES.map((type) => `layout_${type}`), ...BLOCK_CATEGORIES.map((name) => `cat_${name}`), ...BLOCK_GROUPS.map((name) => `group_${name}`)
] as const;

/**
 * The layouts the library offers first in its Layout category: each an empty bordered panel with that layout, a section
 * to drop components or more layouts into. A region is left out: its children need a region each
 */
const LAYOUT_PRESETS: Readonly<Record<(typeof LAYOUT_TYPES)[number], JsonRecord>> = {
    row: { type: 'row', gap: 'md', align: 'center' },
    column: { type: 'column', gap: 'md' },
    grid: { type: 'grid', cols: 2, gap: 'md' },
    adhoc: { type: 'adhoc' }
};
const LAYOUT_ICONS: Readonly<Record<(typeof LAYOUT_TYPES)[number], string>> = { row: 'layout-columns', column: 'layout-rows', grid: 'layout-grid', adhoc: 'layout-board' };

/** One card of the library: a component, a layout's panel, or a library block */
interface Entry {
    name: string;
    category: string;
    summary?: string;
    purposes?: string[];
    icon?: string;
    value?: JsonRecord;
    title?: string;
    block?: JsonRecord;
}

/** What is placed: a part (a component or a layout's panel) on the live card, or a library block on the board */
interface Placing {
    kind: 'part' | 'block';
    label: string;
    component?: string;
    value?: JsonRecord;
    asset?: boolean;
    dragged?: boolean;
    block?: JsonRecord;
    layer?: string;
    /** The tool a block was picked with, which it goes back to */
    tool?: string;
    /** Where a block goes: the parts that show records, the board, the gaps between the screens */
    zones?: 'records' | 'board' | 'gaps';
}

/** The container a + of the Layout layer aimed the library at: the next component pressed goes at its end */
interface Aim {
    path: string;
    key: string;
    layout: string;
    accepts: string[] | null;
}

/** What follows a write once it is made */
interface Then {
    said?: string;
    select?: string;
    /** A block write: what its answer goes on to */
    block?: 'asset' | 'data' | 'bound' | 'themed';
    title?: string;
    part?: JsonRecord;
}

/** A write of the queue */
interface Out {
    seq: number;
    holder: 'nodes' | 'blocks';
    body: JsonRecord;
    then: Then;
}

interface Said {
    text: string;
    refused: boolean;
    at: number;
}

/** What the Blocks hold between runs */
export interface BlocksHeld {
    seen: Record<string, string>;
    seq: number;
    listed: boolean;
    components: Entry[];
    categories: string[];
    icons: JsonRecord;
    blocks: Record<string, JsonRecord[]>;
    reading: { layer: string; at: number } | null;
    layer: string;
    group: string;
    search: string;
    aimed: Aim | null;
    placing: Placing | null;
    /** A drag let go off a zone, kept until anything else happens: the drop it ends may come after it */
    dropped: Placing | null;
    tool: { value: string; at: number } | null;
    open: { value: boolean; at: number } | null;
    said: Said | null;
    queue: Out[];
    out: Out | null;
    select: { path: string; at: number } | null;
    chat: { text: string; at: number } | null;
}

/** What the step reads besides its sources */
interface Context {
    app: string;
    tool: string;
    open: boolean;
    document: JsonRecord | null;
    screen: string;
    library: unknown;
}

const isRecord = (value: unknown): value is JsonRecord => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const fill = (word: string, values: Readonly<Record<string, unknown>>): string => word.replace(/\{(\w+)\}/g, (whole, name: string) => (name in values ? String(values[name]) : whole));
const lastKey = (path: string): string => path.slice(path.lastIndexOf('.') + 1);
const word = (words: Words, name: string): string => text(words[name]) || name;

function start(): BlocksHeld {
    return {
        seen: {}, seq: 0, listed: false, components: [], categories: [], icons: {}, blocks: {}, reading: null, layer: 'components', group: 'all', search: '',
        aimed: null, placing: null, dropped: null, tool: null, open: null, said: null, queue: [], out: null, select: null, chat: null
    };
}

const heldOf = (value: unknown): BlocksHeld => (isRecord(value) && Array.isArray(value['components']) ? (structuredClone(value) as unknown as BlocksHeld) : start());

function stamp<T extends object>(held: BlocksHeld, value: T): T & { at: number } {
    held.seq += 1;
    return { ...value, at: held.seq };
}

function say(held: BlocksHeld, line: string, refused = false): void {
    held.said = stamp(held, { text: line, refused });
}

/**
 * The entries of the library for what is typed in its search, within a group (`all` for every one), best first and at
 * most `limit`: an entry named exactly what was typed, then those whose name starts with it, then those whose name has
 * it, then those whose summary or purposes have it. Entries of the same rank keep the library's order; case does not
 * matter
 */
export function rankLibrary<T extends { name: string; category: string; summary?: string; purposes?: readonly string[] }>(library: readonly T[], search: string, category: string, limit: number): T[] {
    const words = String(search || '').trim().toLowerCase();
    const within = library.filter((entry) => category === 'all' || entry.category === category);
    if (words === '') return within.slice(0, limit);
    const rankOf = (entry: T): number => {
        const name = String(entry.name || '').toLowerCase();
        if (name === words) return 0;
        if (name.startsWith(words)) return 1;
        if (name.includes(words)) return 2;
        const about = [entry.summary ?? '', ...(entry.purposes ?? [])].join(' ').toLowerCase();
        return about.includes(words) ? 3 : -1;
    };
    return within
        .map((entry, index) => ({ entry, index, rank: rankOf(entry) }))
        .filter((ranked) => ranked.rank >= 0)
        .sort((a, b) => a.rank - b.rank || a.index - b.index)
        .slice(0, limit)
        .map((ranked) => ranked.entry);
}

/** A component's summary cut to what fits two lines of a card: its first clause, at most 64 characters on a word */
function brief(summary: unknown): string {
    const clause = String(summary ?? '').split(/[:;(]/)[0]?.trim().replace(/,$/, '') ?? '';
    if (clause.length <= 64) return clause;
    return `${clause.slice(0, 64).replace(/[\s,]+\S*$/, '')}…`;
}

/** The catalog read: the layouts' panels first, then the components; its categories; the icons it names */
function listed(held: BlocksHeld, value: unknown, words: Words): void {
    const answer = isRecord(value) ? value : {};
    const layouts = isRecord(answer['layouts']) ? answer['layouts'] : {};
    const panels: Entry[] = LAYOUT_TYPES.filter((type) => layouts[type] !== undefined).map((type) => ({
        name: fill(word(words, 'layoutName'), { type }),
        category: 'layout',
        summary: text(words[`layout_${type}`]),
        icon: LAYOUT_ICONS[type],
        value: { component: 'panel', variant: 'outline', layout: LAYOUT_PRESETS[type], children: {} }
    }));
    const components = (Array.isArray(answer['components']) ? answer['components'] : []).filter(isRecord).map((each): Entry => ({
        name: text(each['name']),
        category: text(each['category']),
        ...(typeof each['summary'] === 'string' && { summary: each['summary'] }),
        ...(Array.isArray(each['purposes']) && { purposes: each['purposes'].filter((purpose): purpose is string => typeof purpose === 'string') }),
        ...(typeof each['icon'] === 'string' && { icon: each['icon'] })
    }));
    held.components = [...panels, ...components];
    held.categories = (Array.isArray(answer['categories']) ? answer['categories'] : []).filter((each): each is string => typeof each === 'string');
    if (isRecord(answer['icons'])) Object.assign(held.icons, answer['icons']);
    held.listed = true;
}

/** What a card of the components layer places, by the name it shows: a component, or a layout as the panel it makes */
function pick(held: BlocksHeld, name: string, dragged: boolean): Placing {
    const entry = held.components.find((component) => component.name === name);
    const value = entry?.value;
    return { kind: 'part', component: value !== undefined ? text(value['component']) : name, ...(value !== undefined && { value }), label: name, dragged };
}

/** The parts of the screen shown that show records, read from the live document */
function recordsParts(context: Context): RecordsPart[] {
    if (context.document === null || context.screen === '' || !isRecord(context.library)) return [];
    try {
        const info = screenInfoOf(context.document, context.screen, libraryOf(context.library as unknown as EditorLibrary).shapes);
        return info === undefined ? [] : [...info.records];
    } catch {
        return [];
    }
}

function setTool(held: BlocksHeld, value: string): void {
    held.tool = stamp(held, { value });
}

function setOpen(held: BlocksHeld, value: boolean): void {
    held.open = stamp(held, { value });
}

/** Starts placing: a part on the live card's drop zones, a dataset on the parts that show records or the board, a theme or logic on the board, a screen in a gap */
function startPlacing(held: BlocksHeld, context: Context, what: Placing): void {
    held.dropped = null;
    const placing: Placing = { ...what };
    if (what.kind === 'block') {
        placing.tool = context.tool;
        placing.zones = what.layer === 'screens' ? 'gaps' : what.layer === 'data' && recordsParts(context).length > 0 ? 'records' : 'board';
    }
    held.placing = placing;
    if (context.tool !== 'place') setTool(held, 'place');
}

/** What the placing line says, by what is placed */
function placingMessage(placing: Placing, words: Words): string {
    if (placing.kind === 'block') {
        const key = placing.layer === 'data' ? (placing.zones === 'records' ? 'placeData' : 'placeDataApp') : placing.layer === 'themes' ? 'placeTheme' : placing.layer === 'logic' ? 'placeLogic' : 'placeScreen';
        return fill(word(words, key), { title: placing.label });
    }
    return placing.component !== undefined && placing.component !== '' ? fill(word(words, 'placeComponent'), { component: placing.label || placing.component }) : word(words, 'placeDrop');
}

function stopPlacing(held: BlocksHeld, context: Context): Placing | null {
    const was = held.placing;
    if (was === null) return null;
    held.placing = null;
    const back = was.kind === 'block' && was.tool !== undefined && was.tool !== 'place' ? was.tool : 'select';
    if (context.tool === 'place') setTool(held, back);
    return was;
}

function letGoOfAim(held: BlocksHeld): boolean {
    if (held.aimed === null) return false;
    held.aimed = null;
    return true;
}

/** A child key of the container not taken yet, from the component's name: the name of a part placed */
function freeKey(context: Context, container: string, component: string): string | null {
    const node = context.document === null ? undefined : nodeAt(context.document, container);
    if (node === undefined) return null;
    const taken = new Set(isRecord(node['children']) ? Object.keys(node['children']) : []);
    const base = component.replace(/[^A-Za-z0-9]/g, '') || 'part';
    if (!taken.has(base)) return base;
    for (let n = 2; ; n++) if (!taken.has(`${base}${n}`)) return `${base}${n}`;
}

function enqueue(held: BlocksHeld, holder: Out['holder'], body: JsonRecord, then: Then): void {
    held.seq += 1;
    held.queue.push({ seq: held.seq, holder, body, then });
}

/**
 * Adds a part to a container, after a child, before one or at its end, and selects it; a layout's panel takes all of
 * its container (the space left in a row or a column, the whole area of an adhoc layout), a component lands at its own
 * size, at the point in an adhoc layout
 */
function addPart(held: BlocksHeld, context: Context, words: Words, what: Placing, target: string, flow: string, position: JsonRecord, point: { x: number; y: number } | null): void {
    const component = what.component ?? '';
    const value: JsonRecord = what.value !== undefined ? structuredClone(what.value) : { component };
    const preset = what.value !== undefined && what.asset !== true;
    if (preset && (flow === 'row' || flow === 'column')) value['placement'] = { grow: 1 };
    else if (preset && flow === 'adhoc') value['placement'] = { x: '0px', y: '0px', width: '100%', height: '100%' };
    else if (flow === 'adhoc') value['placement'] = { x: `${point?.x ?? 0}px`, y: `${point?.y ?? 0}px` };
    const key = freeKey(context, target, component);
    const path = key === null ? '' : `${target}.children.${key}`;
    const undo = key === null ? undefined : { what: fill(word(words, 'undoPlace'), { part: what.label || component }), back: [{ effect: 'nodesWrite', request: { app: context.app, operations: [{ op: 'remove', path }] } }] };
    enqueue(held, 'nodes', { operations: [{ op: 'add', path: target, value, ...(key !== null && { key }), ...position }], ...(undo !== undefined && { undo }) }, {});
    // Drawn in the live app before the server answers, so it is selected at once; else once the document holds it
    if (path !== '') held.select = stamp(held, { path });
}

/** A drop zone of the live card pressed or a drag let go on it: the part goes where the zone says, a dataset on its part */
function dropped(held: BlocksHeld, context: Context, words: Words, zone: JsonRecord, point: unknown): void {
    const what = held.placing ?? held.dropped;
    held.dropped = null;
    if (what === null) return;
    if (what.kind === 'block') {
        if (what.layer === 'data' && isRecord(zone['part'])) commitBlock(held, context, words, { part: zone['part'] });
        return;
    }
    stopPlacing(held, context);
    const at = isRecord(point) && typeof point['x'] === 'number' && typeof point['y'] === 'number' ? point : null;
    const x = at === null ? 0 : Math.max(0, Math.round((at['x'] as number) - (Number(zone['innerX']) || 0)));
    const y = at === null ? 0 : Math.max(0, Math.round((at['y'] as number) - (Number(zone['innerY']) || 0)));
    const position = typeof zone['before'] === 'string' ? { before: zone['before'] } : typeof zone['after'] === 'string' ? { after: zone['after'] } : {};
    addPart(held, context, words, what, text(zone['target']), text(zone['flow']), position, { x, y });
}

/**
 * A block dropped in one of its zones: a screen or a logic module is asked of the agent (a screen with its place among
 * the others), a theme becomes the app's default, a dataset is bound in the app and, dropped on a part that shows
 * records, linked from that part's records property in place of what it held
 */
function commitBlock(held: BlocksHeld, context: Context, words: Words, at: JsonRecord): void {
    const placing = held.placing;
    if (placing === null || placing.kind !== 'block' || placing.block === undefined) return;
    stopPlacing(held, context);
    const block = placing.block;
    const layer = placing.layer ?? '';
    const title = text(block['title']);
    if (layer === 'screens' || layer === 'logic') {
        const where = layer !== 'screens' ? '' : at['first'] === true ? ` ${word(words, 'screenFirst')}` : typeof at['after'] === 'string' ? ` ${fill(word(words, 'screenAfter'), { screen: at['after'] })}` : '';
        const line = fill(word(words, layer === 'screens' ? 'askScreen' : 'askLogic'), { title, from: text(block['from']) || text(block['name']) });
        held.chat = stamp(held, { text: line + where });
        return;
    }
    const part = isRecord(at['part']) ? at['part'] : undefined;
    enqueue(held, 'blocks', { layer, name: text(block['name']), ...(part !== undefined && part['bare'] === true && { component: part['component'] }) }, {
        block: layer === 'data' && part !== undefined ? 'data' : layer === 'themes' ? 'themed' : 'bound',
        title,
        ...(part !== undefined && { part })
    });
}

/** A card pressed: a library block is placed, a component placed, or added into the container aimed at */
function pressed(held: BlocksHeld, context: Context, words: Words, name: string): void {
    if (held.layer !== 'components') {
        letGoOfAim(held);
        const block = (held.blocks[held.layer] ?? []).find((each) => each['name'] === name);
        if (block === undefined) return;
        setOpen(held, false);
        if (held.layer === 'assets') {
            if (block['type'] === 'clip') { say(held, word(words, 'clip')); return; }
            enqueue(held, 'blocks', { layer: 'assets', name }, { block: 'asset', title: text(block['title']) });
            return;
        }
        if (held.placing !== null) stopPlacing(held, context);
        startPlacing(held, context, { kind: 'block', block, layer: held.layer, label: text(block['title']) });
        return;
    }
    setOpen(held, false);
    const aim = held.aimed;
    if (aim !== null) {
        held.aimed = null;
        say(held, '');
        addPart(held, context, words, pick(held, name, false), aim.path, aim.layout, {}, null);
        return;
    }
    startPlacing(held, context, pick(held, name, false));
}

/** What the board relays to the Blocks: a drop zone of the live card, a zone of the board, a + of the Layout layer */
function relayed(held: BlocksHeld, context: Context, words: Words, relay: JsonRecord): void {
    const kind = text(relay['kind']);
    const value = relay['value'];
    if (kind === 'dropZone' && isRecord(value) && typeof value['target'] === 'string') dropped(held, context, words, value, relay['point']);
    else if (kind === 'blockZone') {
        held.dropped = null;
        commitBlock(held, context, words, isRecord(value) ? value : {});
    } else if (kind === 'xrayAdd' && isRecord(value) && typeof value['path'] === 'string') {
        held.dropped = null;
        if (held.placing !== null) stopPlacing(held, context);
        const accepts = Array.isArray(value['accepts']) ? value['accepts'].filter((each): each is string => typeof each === 'string') : null;
        held.aimed = { path: value['path'], key: text(value['key']), layout: text(value['layout']) || 'column', accepts };
        held.layer = 'components';
        held.group = 'all';
        setOpen(held, true);
        say(held, fill(word(words, 'placeInto'), { part: held.aimed.key }));
    }
}

/** A person's ask of the modal or the placing line: a card pressed or dragged, a drag let go, Cancel */
function asked(held: BlocksHeld, context: Context, words: Words, ask: JsonRecord): void {
    const kind = text(ask['kind']);
    const name = text(ask['name']);
    if (kind === 'dragEnd') {
        // Let go on a drop zone, the zone's drop is placed, before or after this; anywhere else nothing is
        if (held.placing?.dragged === true) {
            held.dropped = stopPlacing(held, context);
            say(held, word(words, 'cancelled'));
        }
        return;
    }
    held.dropped = null;
    if (kind === 'press' && name !== '') pressed(held, context, words, name);
    else if (kind === 'grab' && name !== '' && held.layer === 'components') {
        letGoOfAim(held);
        setOpen(held, false);
        startPlacing(held, context, pick(held, name, true));
    } else if (kind === 'cancel') cancel(held, context, words);
}

/** Cancel or Escape: what is placed is let go of, else the aim (and the modal it opened) */
function cancel(held: BlocksHeld, context: Context, words: Words): boolean {
    if (held.placing !== null) {
        stopPlacing(held, context);
        say(held, word(words, 'cancelled'));
        return true;
    }
    if (letGoOfAim(held)) {
        setOpen(held, false);
        say(held, word(words, 'cancelled'));
        return true;
    }
    return false;
}

function firstError(body: JsonRecord): JsonRecord | undefined {
    const errors = Array.isArray(body['errors']) ? body['errors'].filter(isRecord) : [];
    return errors.find((error) => error['severity'] !== 'warning') ?? errors[0];
}

/** The write out answered: made, it goes on to what follows it; refused, it says why */
function answered(held: BlocksHeld, context: Context, words: Words, state: string, value: unknown, error: unknown): void {
    const out = held.out;
    if (out === null) return;
    held.out = null;
    if (state === 'ready') {
        const then = out.then;
        const answer = isRecord(value) ? value : {};
        if (then.block === 'asset') {
            const node = isRecord(answer['node']) ? answer['node'] : null;
            if (node === null || typeof node['component'] !== 'string') { say(held, text(answer['message']) || word(words, 'blocksFailed'), true); return; }
            say(held, '');
            startPlacing(held, context, { kind: 'part', component: node['component'], label: then.title ?? node['component'], ...(Object.keys(node).length > 1 && { value: node, asset: true }) });
            return;
        }
        if (then.block === 'data' && then.part !== undefined && typeof answer['path'] === 'string') {
            const part = then.part;
            const at = text(part['node']);
            const property = text(part['property']);
            // A part that names no fields takes them from the dataset's: a table its columns, a chart its x and series
            const fills = part['bare'] === true && isRecord(answer['fill']) ? Object.entries(answer['fill']).map(([name, each]) => ({ op: 'set', path: `${at}.${name}`, value: each })) : [];
            const operations = [...(part['literal'] === true ? [{ op: 'remove', path: `${at}.${property}` }] : []), { op: 'set', path: `${at}.<-${property}`, value: answer['path'] }, ...fills];
            enqueue(held, 'nodes', { operations }, { said: fill(word(words, 'linked'), { part: text(part['key']), title: then.title ?? '' }) });
            return;
        }
        if (then.block === 'themed' || then.block === 'bound') { say(held, fill(word(words, then.block), { title: then.title ?? '' })); return; }
        say(held, then.said ?? word(words, 'saved'));
        return;
    }
    const failure = isRecord(error) ? error : {};
    const body = isRecord(failure['value']) ? failure['value'] : {};
    const failed = out.holder === 'blocks' ? word(words, 'blocksFailed') : word(words, 'changeRefused');
    if (failure['status'] === undefined) say(held, failed, true);
    else if (failure['status'] === 409) say(held, word(words, 'changedElsewhere'), true);
    else say(held, text(firstError(body)?.['message']) || text(body['message']) || failed, true);
}

/** A library layer read: its blocks and the icons they name; a refusal is said, and the layer read again when shown again */
function layerRead(held: BlocksHeld, words: Words, state: string, value: unknown): void {
    const reading = held.reading;
    if (reading === null) return;
    held.reading = null;
    if (state === 'ready') {
        const answer = isRecord(value) ? value : {};
        held.blocks[reading.layer] = (Array.isArray(answer['blocks']) ? answer['blocks'] : []).filter(isRecord);
        if (isRecord(answer['icons'])) Object.assign(held.icons, answer['icons']);
        return;
    }
    say(held, word(words, 'blocksFailed'), true);
}

/** Shows a layer: its blocks are read the first time */
function showLayer(held: BlocksHeld, layer: string): void {
    held.layer = layer;
    held.group = 'all';
    if (layer !== 'components' && held.blocks[layer] === undefined && held.reading === null) held.reading = stamp(held, { layer });
}

/** The sources the step folds, in order, each by its input */
const SOURCES = ['catalogStatus', 'layerStatus', 'nodesStatus', 'blocksStatus', 'tool', 'open', 'layer', 'group', 'search', 'heard', 'ask', 'relay'] as const;

/**
 * Folds into what the Blocks hold every source that changed since it last looked, in order: the answers first, then
 * the tool and the modal, the layer, group and search, Escape, a person's ask and what the board relays; then sends the
 * next write of the queue when none is out
 */
export function blocksStep(heldValue: unknown, sources: unknown, words: Words): { next: BlocksHeld } {
    const held = heldOf(heldValue);
    const given = isRecord(sources) ? sources : {};
    const live = isRecord(given['live']) ? given['live'] : {};
    const context: Context = {
        app: text(given['app']),
        tool: text(given['tool']) || 'use',
        open: given['open'] === true,
        document: isRecord(live['document']) ? live['document'] : null,
        screen: text(given['screen']),
        library: given['library']
    };
    for (const name of SOURCES) {
        const value = given[name];
        const json = JSON.stringify(value ?? null);
        if (held.seen[name] === json) continue;
        held.seen[name] = json;
        const state = isRecord(value) ? text(value['state']) : '';
        switch (name) {
            case 'catalogStatus':
                if (state === 'ready') listed(held, given['catalog'], words);
                else if (state === 'error') say(held, word(words, 'failed'), true);
                break;
            case 'layerStatus':
                if (state === 'ready' || state === 'error') layerRead(held, words, state, given['layerValue']);
                break;
            case 'nodesStatus':
                if (held.out?.holder === 'nodes' && (state === 'ready' || state === 'error')) answered(held, context, words, state, given['nodesValue'], given['nodesError']);
                break;
            case 'blocksStatus':
                if (held.out?.holder === 'blocks' && (state === 'ready' || state === 'error')) answered(held, context, words, state, given['blocksValue'], given['blocksError']);
                break;
            case 'tool':
                // Another tool chosen lets go of what is placed
                if (context.tool !== 'place' && held.placing !== null) held.placing = null;
                break;
            case 'open':
                // The modal closed by the person lets go of the container it was aimed at
                if (!context.open && held.aimed !== null && held.placing === null) held.aimed = null;
                break;
            case 'layer':
                if (typeof value === 'string' && value !== '' && value !== held.layer) showLayer(held, held.aimed !== null ? 'components' : value);
                break;
            case 'group':
                if (typeof value === 'string' && value !== '') held.group = value;
                break;
            case 'search':
                held.search = text(value);
                break;
            case 'heard':
                if (isRecord(value) && value['key'] === 'escape') {
                    held.dropped = null;
                    cancel(held, context, words);
                }
                break;
            case 'ask':
                if (isRecord(value)) asked(held, context, words, value);
                break;
            case 'relay':
                if (isRecord(value)) relayed(held, context, words, value);
                break;
        }
    }
    if (held.out === null && held.queue.length > 0) {
        held.out = held.queue.shift() as Out;
        say(held, word(words, 'saving'));
    }
    return { next: held };
}

/** The entries of the layer shown, as the search ranks them: a component by its name, a library block by its title */
function layerEntries(held: BlocksHeld): Entry[] {
    if (held.layer === 'components') {
        // Aimed at a container that takes only some components (a menu's items), the library is those
        const accepts = held.aimed?.accepts ?? null;
        const fits = accepts === null ? held.components : held.components.filter((entry) => accepts.includes(entry.value !== undefined ? text(entry.value['component']) : entry.name));
        return fits.map((entry) => ({ ...entry, title: entry.name }));
    }
    return (held.blocks[held.layer] ?? []).map((block) => ({
        name: text(block['title']),
        category: text(block['group']),
        summary: text(block['summary']),
        purposes: Array.isArray(block['purposes']) ? block['purposes'].filter((each): each is string => typeof each === 'string') : [],
        title: text(block['title']),
        icon: text(block['icon']),
        block
    }));
}

/** What the Blocks draw and ask, from what they hold */
export function blocksShown(heldValue: unknown, app: unknown, words: Words): Record<string, unknown> {
    const held = heldOf(heldValue);
    const components = held.layer === 'components';
    const shown = rankLibrary(layerEntries(held), held.search, held.group, components ? 200 : 120);
    const icons: JsonRecord = {};
    for (const entry of shown) if (entry.icon !== undefined && held.icons[entry.icon] !== undefined) icons[entry.icon] = held.icons[entry.icon];
    const rows = Object.fromEntries(shown.map((entry, index) => [`k${index}`, {
        id: `k${index}`,
        name: entry.block !== undefined ? text(entry.block['name']) : entry.name,
        title: entry.title ?? entry.name,
        summary: brief(entry.summary),
        icon: entry.icon !== undefined && entry.icon !== '' ? entry.icon : 'box'
    }]));
    const groupNames = components ? held.categories : [...new Set((held.blocks[held.layer] ?? []).map((block) => text(block['group'])))];
    const groups = Object.fromEntries([['all', { _label: word(words, 'all') }], ...groupNames.map((group) => [group, { _label: text(words[(components ? 'cat_' : 'group_') + group]) || group }])]);
    const placing = held.placing;
    const aimed = held.aimed;
    const line = placing !== null ? placingMessage(placing, words) : aimed !== null ? fill(word(words, 'placeInto'), { part: aimed.key }) : '';
    const out = held.out;
    const request = (holder: Out['holder']): JsonRecord | null => (out !== null && out.holder === holder ? { app: text(app), ...out.body, at: out.seq } : null);
    return {
        rows,
        icons,
        groups,
        layer: held.layer,
        group: held.group,
        hint: aimed !== null ? fill(word(words, 'placeIntoHint'), { part: aimed.key }) : word(words, components ? 'pick' : 'hint'),
        aimed: aimed !== null,
        placingHint: line,
        notPlacing: line === '',
        busy: placing !== null || aimed !== null,
        dropping: placing === null ? null : placing.kind === 'part' ? { kind: 'part' } : placing.zones === 'records' ? { kind: 'records' } : null,
        zones: placing?.kind === 'block' && (placing.zones === 'board' || placing.zones === 'gaps') ? placing.zones : '',
        tool: held.tool,
        open: held.open,
        said: held.said,
        select: held.select,
        chat: held.chat,
        nodes: request('nodes'),
        blocks: request('blocks'),
        layerRead: held.reading === null ? null : { app: text(app), layer: held.reading.layer, at: held.reading.at }
    };
}
