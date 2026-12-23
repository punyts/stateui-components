import { commandsText } from '@punyts/stateui-app/document';

type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
type Record_ = Record<string, unknown>;

/*
 * The Logic view as a page of its own (docs/design/editor-all-stateui.md, 5c): the app's units in their lanes and the
 * screens' handlers from the read (`logicView`), a unit moved to the other lane or deleted (`logicWrite`), the name a
 * new unit is given (`logicNew`) and the line it says (`logicSaid`). The page's computes run them in the browser
 * (embeddedApp's functions)
 */

/** The page's words, by name: each a hidden text of the page that its locale translates */
export const LOGIC_WORDS: readonly string[] = [
    'machine', 'rule', 'table', 'compute', 'effect', 'guard', 'reads', 'writes', 'was', 'after', 'when', 'runsWhenPressed', 'unitFailed',
    'fromModule', 'mustServer', 'unitNameNeeded', 'unitTaken', 'deleteConfirm', 'saving', 'saved', 'refused', 'changedElsewhere'
];

/** The groups of a logic module's units and the kind of unit each holds */
const GROUP_KINDS: Readonly<Record<string, string>> = { machines: 'machine', rules: 'rule', tables: 'table', computes: 'compute', effects: 'effect' };

const isRecord = (value: unknown): value is Record_ => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
/** A word with its `{name}` places filled */
const fill = (word: unknown, values: Readonly<Record<string, string | number>>): string => text(word).replace(/\{(\w+)\}/g, (whole, name: string) => (name in values ? String(values[name]) : whole));
const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((each): each is string => typeof each === 'string') : []);
/** A value in a line: a text as it is, anything else as JSON */
const shown = (value: unknown): string => (value === undefined ? '' : typeof value === 'string' ? value : JSON.stringify(value));

/** One unit of the logic read: its group, kind and name, its lane, what it reads and writes, its value, and whether the app holds it itself */
export interface LogicUnit {
    readonly group: string;
    readonly kind: string;
    readonly name: string;
    readonly position?: number;
    readonly runs: 'server' | 'browser';
    readonly reads: readonly string[];
    readonly writes: readonly string[];
    readonly value: unknown;
    readonly own: boolean;
    readonly module: string;
    readonly failed?: string;
}

/** The units of the logic read (`GET /edit/<id>/views/logic`); empty before it */
export function logicUnits(read: unknown): LogicUnit[] {
    if (!isRecord(read) || !Array.isArray(read['units'])) return [];
    return read['units'].filter(isRecord).map((unit) => ({
        group: text(unit['group']),
        kind: text(unit['kind']),
        name: text(unit['name']),
        ...(typeof unit['position'] === 'number' && { position: unit['position'] }),
        runs: unit['runs'] === 'browser' ? 'browser' : 'server',
        reads: strings(unit['reads']),
        writes: strings(unit['writes']),
        value: unit['value'] ?? null,
        own: unit['own'] === true,
        module: text(unit['module']),
        ...(typeof unit['failed'] === 'string' && { failed: unit['failed'] })
    }));
}

/** A unit's id: its group and name (`rules.total`) */
export const unitId = (unit: LogicUnit): string => `${unit.group}.${unit.name}`;

/** The server keeps what a browser cannot be trusted with: a guard, an effect, a call, a `$.server` path */
export function serverOnly(unit: LogicUnit): boolean {
    const value = JSON.stringify(unit.value ?? {});
    return unit.kind === 'guard' || unit.group === 'effects' || value.includes('"call"') || value.includes('$.server');
}

/** A trigger in a line: its path (or a lookup's result), what it is, was and how long after */
function triggerText(trigger: unknown, words: Readonly<Record<string, string>>): string {
    if (!isRecord(trigger)) return shown(trigger);
    const at = text(trigger['path']) || (trigger['result'] !== undefined ? `→ ${shown(trigger['result'])}` : '');
    const parts = [at];
    if ('is' in trigger) parts.push(`= ${shown(trigger['is'])}`);
    if ('was' in trigger) parts.push(`${text(words['was'])} ${shown(trigger['was'])}`);
    if (trigger['after'] !== undefined) parts.push(`${text(words['after'])} ${shown(trigger['after'])}`);
    return parts.filter(Boolean).join(' ');
}

/** The part a rule runs on a press of: its trigger is only a button's `#name.pressed`; undefined for any other trigger */
function pressedPart(trigger: unknown): string | undefined {
    if (!isRecord(trigger) || Object.keys(trigger).length !== 1 || typeof trigger['path'] !== 'string') return undefined;
    return /^#([A-Za-z_][\w-]*)\.pressed$/.exec(trigger['path'])?.[1];
}

/** What a unit does, in a line: a machine's transitions, a rule's when and do, an effect's request, a table's or compute's inputs and outputs */
function doesText(unit: LogicUnit, words: Readonly<Record<string, string>>): string {
    const value = isRecord(unit.value) ? unit.value : {};
    if (unit.group === 'machines') {
        const transitions = Array.isArray(value['transitions']) ? value['transitions'].filter(isRecord) : [];
        return transitions.map((each) => `${([] as unknown[]).concat(each['from'] ?? '*').join('|')} → ${text(each['to']) || '·'}`).join(', ') || shown(value['initial']);
    }
    if (unit.group === 'rules') {
        const pressed = pressedPart(value['when']);
        return `${pressed === undefined ? `${text(words['when'])} ${triggerText(value['when'], words)}` : fill(words['runsWhenPressed'], { part: pressed })} → ${commandsText(value['do'])}`;
    }
    if (unit.group === 'effects') return `${triggerText({ path: value['request'] }, words)} → ${commandsText(value['run'])}`;
    const names = (map: unknown): string => (isRecord(map) ? Object.keys(map).join(', ') : shown(map));
    const run = unit.group === 'computes' && typeof value['run'] === 'string' ? `${value['run'].slice(value['run'].lastIndexOf('.') + 1)}: ` : '';
    return `${run}${names(value['inputs'])} → ${names(value['outputs'])}`;
}

/**
 * The Logic view's fields from the read: one card per unit in its lane (`runs`, its place in the lane `order`, its
 * kind, title, what it does, the paths it reads and writes, whether it is the one open at the side (`chosen`), and
 * whether it may move to either lane or be deleted), one line per handler of the screens, and whether either has any.
 * `redraw` only makes the cards drawn again, after a move that was refused put a card back
 */
export function logicView(read: unknown, chosen: unknown, redraw: unknown, words: Readonly<Record<string, string>>): Record<string, Json> {
    void redraw;
    const units = logicUnits(read).map((unit, index) => {
        const reads = unit.reads.length > 0 ? `${text(words['reads'])} ${unit.reads.join(', ')}` : '';
        const writes = unit.writes.length > 0 ? `${text(words['writes'])} ${unit.writes.join(', ')}` : '';
        return {
            id: unitId(unit),
            runs: unit.runs,
            order: index + 1,
            kind: text(words[unit.kind]) || unit.kind,
            title: unit.name + (unit.position !== undefined ? ` #${unit.position + 1}` : ''),
            does: doesText(unit, words),
            paths: [reads, writes].filter(Boolean).join('  '),
            chosen: unitId(unit) === chosen,
            fixed: !unit.own,
            noServer: !unit.own || unit.runs !== 'browser',
            noBrowser: !unit.own || unit.runs === 'browser' || serverOnly(unit),
            failure: unit.failed !== undefined ? fill(words['unitFailed'], { reason: unit.failed }) : '',
            noFailure: unit.failed === undefined
        };
    });
    const found = isRecord(read) && Array.isArray(read['handlers']) ? read['handlers'].filter(isRecord) : [];
    const handlers = found.map((handler, index) => ({
        id: `h${index}`,
        screen: text(handler['screen']),
        does: `${text(handler['node']).replace(/^\$\.screens\.[^.]+\.root/, '')} · ${text(handler['event'])} → ${commandsText(handler['commands'])}`
    }));
    return { units, handlers, hasUnits: units.length > 0, noHandlers: handlers.length === 0 };
}

/**
 * The write of one unit as the editor's write effect sends it, with the Undo step that sets it back to what the app
 * held. `sent` is the revision it was read at, so a move made again after a move back is a new request
 */
function unitWrite(app: string, id: string, value: unknown, held: unknown, sent: number): Record<string, Json> {
    const forward: Record<string, Json> = value === null ? { unit: id, remove: true } : { unit: id, value: value as Json };
    const back: Record<string, Json> = held === null || held === undefined ? { unit: id, remove: true } : { unit: id, value: held as Json };
    return { app, what: 'logic', ...forward, sent, undo: { what: id, back: [{ effect: 'viewsWrite', request: { app, what: 'logic', units: [back] } }] } };
}

/**
 * The write the Logic view asks for: the unit `deleting` removed once `go` is `delete`, else the first card the person
 * moved to the other lane (a card's lane in `cards` that is not its lane in the read), its value written with `runs`
 * set or taken away. A unit from a logic module, or one that must stay on the server, is not moved: `refusal` says why.
 * `question` asks to confirm the delete of `deleting`. `request` is null while nothing is asked
 */
export function logicWrite(app: unknown, read: unknown, cards: unknown, deleting: unknown, go: unknown, words: Readonly<Record<string, string>>): Record<string, Json> {
    const units = logicUnits(read);
    const gone = units.find((unit) => unitId(unit) === deleting);
    const question = gone === undefined ? '' : fill(words['deleteConfirm'], { name: gone.name });
    const answer = (request: Record<string, Json> | null, refusal: string): Record<string, Json> => ({ request, refusal, question });
    if (typeof app !== 'string' || app === '') return answer(null, '');
    const sent = isRecord(read) && typeof read['revision'] === 'number' ? read['revision'] : 0;
    if (go === 'delete' && gone !== undefined && gone.own) return answer(unitWrite(app, unitId(gone), null, gone.value, sent), '');
    const lanes = new Map((Array.isArray(cards) ? cards.filter(isRecord) : []).map((card) => [text(card['id']), card['runs']]));
    const moved = units.find((unit) => lanes.has(unitId(unit)) && (lanes.get(unitId(unit)) === 'browser' ? 'browser' : 'server') !== unit.runs);
    if (moved === undefined) return answer(null, '');
    if (!moved.own) return answer(null, fill(words['fromModule'], { module: moved.module }));
    const to = moved.runs === 'browser' ? 'server' : 'browser';
    if (to === 'browser' && serverOnly(moved)) return answer(null, text(words['mustServer']));
    const value: Record_ = isRecord(moved.value) ? { ...moved.value } : {};
    if (to === 'browser') value['runs'] = 'browser';
    else delete value['runs'];
    return answer(unitWrite(app, unitId(moved), value, moved.value, sent), '');
}

/** A new unit of `group` named as typed: its name, trimmed, or why it cannot be made (no name, or one the group has) */
export function logicNew(read: unknown, group: unknown, name: unknown, words: Readonly<Record<string, string>>): Record<string, Json> {
    const kind = typeof group === 'string' && Object.hasOwn(GROUP_KINDS, group) ? group : 'rules';
    const trimmed = text(name).trim();
    if (trimmed === '') return { group: kind, name: '', refusal: text(words['unitNameNeeded']) };
    if (logicUnits(read).some((unit) => unit.group === kind && unit.name === trimmed)) return { group: kind, name: '', refusal: fill(words['unitTaken'], { name: trimmed }) };
    return { group: kind, name: trimmed, refusal: '' };
}

/** A status of a request effect: its state and when it was written */
const stateOf = (status: unknown): { state: string; at: number } => (isRecord(status) ? { state: text(status['state']), at: typeof status['at'] === 'number' ? status['at'] : 0 } : { state: '', at: 0 });

/**
 * The line the Logic view says, from the last thing that happened: its write under way (Saving…), answered (Saved) or
 * refused (changed elsewhere, else the route's message), a refusal of its own (`refusal` at `refusalAt`: a move or a
 * new unit refused), or what the editor said of the unit open at the side (`outside`: `{ status, refusal, at }`).
 * `refusal` shows in the alert, `status` in the line at the top
 */
export function logicSaid(write: unknown, writeError: unknown, refusal: unknown, refusalAt: unknown, outside: unknown, words: Readonly<Record<string, string>>): Record<string, Json> {
    const said = (status: string, refused: string): Record<string, Json> => ({ status, refusal: refused, noRefusal: refused === '', refusalOpen: refused !== '' });
    const written = stateOf(write);
    if (written.state === 'loading') return said(text(words['saving']), '');
    const besides = isRecord(outside) ? outside : {};
    const events = [
        { ...written, said: (): Record<string, Json> => (written.state === 'error' ? said('', refusedText(writeError, words)) : said(text(words['saved']), '')) },
        { state: text(refusal) === '' ? '' : 'refused', at: typeof refusalAt === 'number' ? refusalAt : 0, said: (): Record<string, Json> => said('', text(refusal)) },
        {
            state: text(besides['status']) === '' && text(besides['refusal']) === '' ? '' : 'outside',
            at: typeof besides['at'] === 'number' ? besides['at'] : 0,
            said: (): Record<string, Json> => said(text(besides['status']), text(besides['refusal']))
        }
    ].filter((each) => each.state !== '');
    const last = events.sort((a, b) => b.at - a.at)[0];
    return last === undefined ? said('', '') : last.said();
}

/** A write refused, in the person's words: changed elsewhere for a conflict, else the first error's message or the route's */
function refusedText(error: unknown, words: Readonly<Record<string, string>>): string {
    const failure = isRecord(error) ? error : {};
    if (failure['status'] === 409) return text(words['changedElsewhere']);
    const body = isRecord(failure['value']) ? failure['value'] : {};
    const errors = Array.isArray(body['errors']) ? body['errors'].filter(isRecord) : [];
    const first = errors.find((each) => each['severity'] !== 'warning') ?? errors[0];
    return text(first?.['message']) || text(body['message']) || text(words['refused']);
}
