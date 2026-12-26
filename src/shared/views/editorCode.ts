/**
 * The editor's Code mode as its own logic (docs/design/editor-all-stateui.md, 6g; docs/design/magnetic-code-mode.md):
 * the JSON of one part of the app at a time, kept as a draft per part until it is saved or read again. `codeStep` folds
 * each event into what the pane holds (`CodeHeld`): entering and leaving, a part chosen, Stored or Expanded, typing, the
 * cursor, Reload, Save, the answers of the view route's reads and writes, and the app's revision moving. `codeShown`
 * draws it: the pane's fields, the requests of the route the logic sends, and the revision a write answered.
 */

/** The kinds of part that are the app itself: they are written at the app's revision */
const OF_APP = ['screen', 'app', 'appLogic'];
const INDENT = 4;
const STORED = 'stored';
const EXPANDED = 'expanded';

/** A part read this visit: as read (revision, body, expanded), its draft, and whether it was changed elsewhere since */
interface Draft {
    kind: string;
    name: string;
    revision: number;
    body: unknown;
    expanded: unknown;
    text: string;
    moved: boolean;
}

/** The part read now: which, whether its draft goes, what was typed while it was saved, and what to say once read */
interface Reading {
    key: string;
    drop: boolean;
    seq: number;
    typed: string | null;
    after: string;
    /** The revision the answer must be at least at: one a write answered, or the app's as it moved */
    min: number;
}

/** The part written now, with what was typed when it was sent */
interface Writing {
    key: string;
    kind: string;
    name: string;
    revision: number;
    base: unknown;
    body: Record<string, unknown>;
    sent: string;
    seq: number;
}

/** What Code mode holds */
export interface CodeHeld {
    last: unknown;
    mode: string;
    open: string;
    shown: string;
    listed: { kind: string; name: string }[];
    drafts: Record<string, Draft>;
    cursor: string;
    path: string;
    text: string;
    status: string;
    problems: Record<string, { path: string; message: string }>;
    seq: number;
    listing: number;
    reading: Reading | null;
    writing: Writing | null;
    /** Where entering asked to open: what the view was about */
    entered: { view: string; theme: string; selected: string; screen: string } | null;
    revision: number;
    inspect: { path: string; at: number };
}

type Words = Record<string, unknown>;

const isRecord = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const said = (words: Words, key: string): string => text(words[key]);
const fill = (line: string, values: Record<string, string | number>): string => line.replace(/\{(\w+)\}/g, (all, name: string) => (values[name] === undefined ? all : String(values[name])));
const keyOf = (kind: string, name: string): string => `${kind}:${name}`;
const laid = (value: unknown): string => JSON.stringify(value === undefined ? {} : value, null, INDENT);
const edited = (draft: Draft): boolean => draft.text !== laid(draft.body);
const sameJson = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

function split(key: string): { kind: string; name: string } {
    const at = key.indexOf(':');
    return { kind: key.slice(0, at), name: key.slice(at + 1) };
}

function start(): CodeHeld {
    return {
        last: null,
        mode: 'preview',
        open: '',
        shown: STORED,
        listed: [],
        drafts: {},
        cursor: '$',
        path: '',
        text: '',
        status: '',
        problems: {},
        seq: 0,
        listing: 0,
        reading: null,
        writing: null,
        entered: null,
        revision: 0,
        inspect: { path: '', at: 0 }
    };
}

/** What a part's draft shows: Stored, its draft (editable), or Expanded, what the app runs (read only) */
function show(held: CodeHeld, words: Words): void {
    const draft = held.drafts[held.open];
    held.problems = {};
    if (draft === undefined) {
        held.text = '';
        return;
    }
    held.text = held.shown === EXPANDED ? laid(draft.expanded) : draft.text;
    held.status = held.shown === EXPANDED ? said(words, 'code_readonly') : draft.moved ? said(words, 'code_changedElsewhere') : '';
}

/** Reads a part: one at a time, the last asked */
function read(held: CodeHeld, key: string, drop: boolean, typed: string | null = null, after = '', min = 0): void {
    held.seq += 1;
    held.reading = { key, drop, seq: held.seq, typed, after, min };
}

/** Opens a part at a path: read first when it was not read this visit */
function openPart(held: CodeHeld, key: string, path: string, words: Words): void {
    held.open = key;
    held.cursor = path;
    held.path = path;
    if (held.drafts[key] === undefined) {
        held.text = '';
        read(held, key, false);
        return;
    }
    show(held, words);
}

/** The part and the path in it of a state path the inspector selected ($.screens.home.children.title is $.root.children.title of the screen home) */
export function codePlaceOf(statePath: unknown): { key: string; path: string } | null {
    if (typeof statePath !== 'string') return null;
    const screen = /^\$\.screens\.([^.[]+)(.*)$/.exec(statePath);
    if (screen) return { key: keyOf('screen', screen[1] as string), path: `$.root${screen[2] as string}` };
    if (statePath === '$.app' || statePath.startsWith('$.app.') || statePath.startsWith('$.app[')) return { key: keyOf('app', 'app'), path: `$${statePath.slice('$.app'.length)}` };
    return null;
}

/** The node at a path of a part, as the inspector names it; null when the path is in no node */
export function nodePathOf(key: string, path: string): string | null {
    const { kind, name } = split(key);
    const step = '(?:\\.children(?:\\.[^.[\\]]+|\\[(?:"(?:[^"\\\\]|\\\\.)*")\\]))';
    if (kind === 'screen') {
        const found = new RegExp(`^\\$\\.root(${step}*)`).exec(path);
        return found ? `$.screens.${name}${found[1] as string}` : null;
    }
    if (kind === 'app') {
        const found = new RegExp(`^\\$(${step}*)`).exec(path);
        return found ? `$.app${found[1] as string}` : null;
    }
    return null;
}

/** The part the view was about when Code mode was entered: the theme chosen, the app's logic, the selection, the screen, the part open before, else the first */
function placeOf(held: CodeHeld): { key: string; path: string } | null {
    const has = (key: string): boolean => held.listed.some((part) => keyOf(part.kind, part.name) === key);
    const about = held.entered ?? { view: 'screens', theme: '', selected: '', screen: '' };
    if (about.view === 'theme' && about.theme !== '' && has(keyOf('theme', about.theme))) return { key: keyOf('theme', about.theme), path: '$' };
    if (about.view === 'logic' && has(keyOf('appLogic', 'logic'))) return { key: keyOf('appLogic', 'logic'), path: '$' };
    const selected = codePlaceOf(about.selected);
    if (selected && has(selected.key)) return selected;
    if (about.screen !== '' && has(keyOf('screen', about.screen))) return { key: keyOf('screen', about.screen), path: '$' };
    if (held.open !== '' && has(held.open)) return { key: held.open, path: held.cursor };
    const first = held.listed[0];
    return first ? { key: keyOf(first.kind, first.name), path: '$' } : null;
}

/** A read answered: the part as read, its draft kept unless dropped, changed elsewhere when an edited one's body moved */
function partRead(held: CodeHeld, reading: Reading, answer: Record<string, unknown>, words: Words): void {
    const { kind, name } = split(reading.key);
    const revision = typeof answer['revision'] === 'number' ? answer['revision'] : 0;
    const before = held.drafts[reading.key];
    if (before !== undefined && !reading.drop && edited(before)) {
        if (sameJson(before.body, answer['body'])) held.drafts[reading.key] = { ...before, revision, expanded: answer['expanded'] };
        else held.drafts[reading.key] = { ...before, moved: true };
    } else {
        held.drafts[reading.key] = { kind, name, revision, body: answer['body'], expanded: answer['expanded'], text: reading.typed ?? laid(answer['body']), moved: false };
    }
    if (OF_APP.includes(kind)) held.revision = Math.max(held.revision, revision);
    if (held.open !== reading.key) return;
    if (reading.typed === null) show(held, words);
    if (reading.after !== '') held.status = reading.after;
}

/** Save: the draft of the part open, when it is Stored and a JSON object */
function save(held: CodeHeld, words: Words): void {
    const draft = held.drafts[held.open];
    if (held.shown !== STORED || draft === undefined || held.writing !== null) return;
    let body: unknown;
    try {
        body = JSON.parse(draft.text);
    } catch {
        held.status = said(words, 'code_notJson');
        return;
    }
    if (!isRecord(body)) {
        held.status = said(words, 'code_notObject');
        return;
    }
    held.seq += 1;
    held.writing = { key: held.open, kind: draft.kind, name: draft.name, revision: draft.revision, base: draft.body, body, sent: draft.text, seq: held.seq };
    held.status = said(words, 'code_saving');
}

/** A write answered: refused (its problems on their lines), changed elsewhere (409), unreachable, or saved and read again */
function written(held: CodeHeld, writing: Writing, event: Record<string, unknown>, words: Words): void {
    held.writing = null;
    const draft = held.drafts[writing.key];
    const here = held.open === writing.key;
    if (event['kind'] === 'refused') {
        const status = event['status'];
        if (typeof status !== 'number') {
            held.status = said(words, 'code_unreachable');
            return;
        }
        if (status === 409) {
            if (draft !== undefined) held.drafts[writing.key] = { ...draft, moved: true };
            if (here) held.status = said(words, 'code_changedElsewhere');
            return;
        }
        if (!here) return;
        const value = isRecord(event['value']) ? event['value'] : {};
        const errors = Array.isArray(value['errors']) ? value['errors'].filter(isRecord) : [];
        held.problems = Object.fromEntries(errors.map((error, index) => [`p${index + 1}`, { path: text(error['path']) || '$', message: text(error['message']) }]));
        held.status = errors.length > 0 ? fill(said(words, 'code_refused'), { count: errors.length }) : text(value['message']) || text(event['reason']) || said(words, 'code_refusedOne');
        return;
    }
    const answer = isRecord(event['answer']) ? event['answer'] : {};
    if (typeof answer['appRevision'] === 'number') held.revision = Math.max(held.revision, answer['appRevision']);
    if (draft !== undefined) held.drafts[writing.key] = { ...draft, moved: false };
    // What was typed after Save was pressed stays a draft over what was saved
    const typed = draft !== undefined && draft.text !== writing.sent ? draft.text : null;
    read(held, writing.key, true, typed, answer['unchanged'] === true ? said(words, 'code_unchanged') : said(words, 'code_saved'), typeof answer['revision'] === 'number' ? answer['revision'] : 0);
}

/**
 * The app's revision moved (a write here, by the agent, the inspector or another window): a part of the app not edited
 * here is read again (the open one at once, the others when opened); an edited one is read to see whether what it was
 * read from changed, and is marked changed elsewhere when it did
 */
function revisionMoved(held: CodeHeld, next: number): void {
    held.revision = Math.max(held.revision, next);
    for (const [key, draft] of Object.entries(held.drafts)) {
        if (!OF_APP.includes(draft.kind) || draft.revision >= next) continue;
        if (!edited(draft)) delete held.drafts[key];
        if (held.mode === 'code' && held.open === key && held.reading === null) read(held, key, false, null, '', next);
    }
}

/** Folds one event of Code mode into what it holds; an event already folded changes nothing */
export function codeStep(heldValue: unknown, event: unknown, words: Words): { next: CodeHeld } {
    const held: CodeHeld = isRecord(heldValue) && Array.isArray(heldValue['listed']) ? (structuredClone(heldValue) as unknown as CodeHeld) : start();
    if (!isRecord(event) || sameJson(event, held.last)) return { next: held };
    held.last = event;
    const kind = event['kind'];
    if (kind === 'enter') {
        held.mode = 'code';
        held.entered = { view: text(event['view']), theme: text(event['theme']), selected: text(event['selected']), screen: text(event['screen']) };
        held.seq += 1;
        held.listing = held.seq;
        return { next: held };
    }
    if (kind === 'leave') {
        held.mode = 'preview';
        const node = held.shown === STORED ? nodePathOf(held.open, held.cursor) : null;
        if (node !== null && node !== text(event['selected'])) held.inspect = { path: node, at: held.inspect.at + 1 };
        return { next: held };
    }
    if (kind === 'listed') {
        if (event['seq'] !== held.listing) return { next: held };
        held.listing = 0;
        if (typeof event['failed'] === 'string') {
            held.status = event['failed'] || said(words, 'code_loadFailed');
            return { next: held };
        }
        held.listed = (Array.isArray(event['parts']) ? event['parts'] : []).filter(isRecord).map((part) => ({ kind: text(part['kind']), name: text(part['name']) }));
        const place = placeOf(held);
        if (place) openPart(held, place.key, place.path, words);
        else show(held, words);
        return { next: held };
    }
    if (kind === 'read') {
        const reading = held.reading;
        if (reading === null || event['seq'] !== reading.seq) return { next: held };
        held.reading = null;
        if (typeof event['failed'] === 'string') {
            if (held.open === reading.key) held.status = event['failed'] || said(words, 'code_loadFailed');
            return { next: held };
        }
        partRead(held, reading, isRecord(event['answer']) ? event['answer'] : {}, words);
        return { next: held };
    }
    if (kind === 'saved' || kind === 'refused') {
        const writing = held.writing;
        if (writing === null || event['seq'] !== writing.seq) return { next: held };
        written(held, writing, event, words);
        return { next: held };
    }
    if (kind === 'revision') {
        if (typeof event['revision'] === 'number') revisionMoved(held, event['revision']);
        return { next: held };
    }
    if (held.mode !== 'code') return { next: held };
    const value = event['value'];
    if (kind === 'part' && typeof value === 'string' && value !== '' && value !== held.open) openPart(held, value, '$', words);
    else if (kind === 'shown' && (value === STORED || value === EXPANDED) && value !== held.shown) {
        held.shown = value;
        show(held, words);
    } else if (kind === 'input' && typeof value === 'string' && held.shown === STORED) {
        const draft = held.drafts[held.open];
        // What shows is what was typed, so the pane is never written back over it
        if (draft !== undefined && draft.text !== value) held.drafts[held.open] = { ...draft, text: value };
        if (draft !== undefined) held.text = value;
    } else if (kind === 'cursor' && typeof value === 'string' && value !== '') {
        held.cursor = value;
        held.path = value;
    }
    else if (kind === 'reload' && held.open !== '') read(held, held.open, true);
    else if (kind === 'save') save(held, words);
    return { next: held };
}

/** A part's label in the selector: its kind, and its name for a part that has one of its own */
function labelOf(kind: string, name: string, words: Words): string {
    const what = said(words, `code_kind_${kind}`) || kind;
    return kind === 'app' || kind === 'appLogic' ? what : `${what} · ${name}`;
}

/** What Code mode shows, and the requests of the view route it sends: the list, a part read, a part written */
export function codeShown(heldValue: unknown, app: unknown, words: Words): Record<string, unknown> {
    const held = isRecord(heldValue) && Array.isArray(heldValue['listed']) ? (heldValue as unknown as CodeHeld) : start();
    const draft = held.drafts[held.open];
    const reading = held.reading;
    const writing = held.writing;
    return {
        parts: Object.fromEntries(held.listed.map((part) => [keyOf(part.kind, part.name), { _label: labelOf(part.kind, part.name, words) }])),
        part: held.open,
        shown: held.shown,
        text: held.text,
        path: held.path,
        readonly: held.shown === EXPANDED || draft === undefined,
        problems: held.problems,
        status: held.status,
        noStatus: held.status === '',
        list: held.listing === 0 ? null : { app, at: held.listing },
        read: reading === null ? null : { app, ...split(reading.key), at: reading.seq, min: reading.min },
        write: writing === null ? null : { app, kind: writing.kind, name: writing.name, revision: writing.revision, base: writing.base, body: writing.body, at: writing.seq },
        revision: held.revision,
        inspect: held.inspect
    };
}
