import { LOGIC_FUNCTION_NAMES } from '@punyts/stateui-app/core';
import { computedOf, expressionCalls, expressionProblem } from '@punyts/stateui-app/document';
import { formSteps, unitAdded, unitChosen, unitForm, unitLines, unitMoved, unitRemoved, unitValue } from './logicForms.js';
import type { FitsNot, FormLine, LineValue, LogicGroup, LogicScope, UnitForm } from './logicForms.js';
import { say } from './sidePanel.js';

type Record_ = Record<string, unknown>;
type Words = Readonly<Record<string, string>>;

/*
 * A logic unit at the side (docs/design/magnetic-editor-logic-forms.md, editor-all-stateui.md 5d): one of the app's own
 * as a form of lines when the form holds it exactly, else as JSON with a note naming what the form does not show; one
 * of a logic module as JSON, shown and not saved here. `sideUnit` takes the unit's state as it was (`base`) and an edit
 * the page made since (`edit`, newer than the state) and answers the state after it, with the write a Save asks for.
 * The lines' values as typed come with each edit (`rows`, the panel's rows), so typing draws nothing
 */

const GROUP_KINDS: Readonly<Record<string, string>> = { machines: 'machine', rules: 'rule', tables: 'table', computes: 'compute', effects: 'effect' };
const GROUPS: readonly string[] = Object.keys(GROUP_KINDS);

const isRecord = (value: unknown): value is Record_ => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const stamp = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
const fill = (word: string, values: Readonly<Record<string, string | number>>): string => word.replace(/\{(\w+)\}/g, (whole, name: string) => (name in values ? String(values[name]) : whole));
const shown = (value: unknown): string => (value === undefined ? '' : typeof value === 'string' ? value : JSON.stringify(value));
const json = (value: unknown): string => JSON.stringify(value ?? null, null, 2);
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** A rule the inspector made, which the form names: Save of a record's press rule, or a computed value */
interface MadeBy {
    readonly kind: 'save' | 'computed';
    readonly part: string;
    /** The part's node path, from the scope, which Open opens in the inspector */
    readonly path: string;
    readonly screen: string;
}

/** The unit open at the side, as sideUnit keeps it */
export interface UnitState {
    readonly id: string;
    readonly group: string;
    readonly name: string;
    readonly kind: string;
    readonly runs: string;
    readonly own: boolean;
    readonly module: string;
    /** The unit as the app held it when read (undefined for a new one): the Undo step's way back */
    readonly held: unknown;
    readonly form: UnitForm | null;
    readonly mode: 'form' | 'json' | 'module' | '';
    readonly code: string;
    readonly madeBy: MadeBy | null;
    readonly note: string;
    readonly scope: LogicScope;
    /** The edit this state comes from */
    readonly at: number;
    /** The write a Save asked for, kept so the state drawn again asks nothing new */
    readonly request: Record_ | null;
    /** The stamp of a Save whose answer the side waits for (0 for none) */
    readonly saving: number;
    /** What the panel shows of it, by field */
    readonly drawn: Record_;
}

const EMPTY: UnitState = {
    id: '', group: '', name: '', kind: '', runs: '', own: false, module: '', held: undefined, form: null, mode: '', code: '', madeBy: null, note: '', scope: {}, at: 0, request: null, saving: 0, drawn: {}
};

function stateOf(value: unknown): UnitState {
    if (!isRecord(value) || text(value['id']) === '') return EMPTY;
    return { ...EMPTY, ...(value as Partial<UnitState>), at: stamp(value['at']), saving: stamp(value['saving']) };
}

/** A label's words: {word} filled with a line's words (a number, a name); a label without the mark stays as it is */
function wordsIn(key: string, lineWords: readonly string[] | undefined, words: Words): string {
    const word = say(words, key) || key;
    const joined = (lineWords ?? []).join(', ');
    if (word.includes('{word}')) return joined ? word.replace('{word}', joined) : word.replace(/\s*\{word\}/, '');
    return word;
}
/** A choice in words: its text key with its name, or the name alone */
function optionText(option: { readonly value: unknown; readonly label?: string; readonly title?: string }, words: Words): string {
    if (!option.label) return option.title !== undefined ? String(option.title) : String(option.value);
    const word = say(words, option.label) || option.label;
    if (word.includes('{word}')) return word.replace('{word}', option.title ?? '');
    return option.title ? `${word} · ${option.title}` : word;
}
/** An expression without the {{ }} around it, as it is typed */
function bareExpression(value: unknown): string {
    const found = /^\{\{([\s\S]*)\}\}$/.exec(String(value).trim());
    return found ? (found[1] ?? '').trim() : String(value);
}
const lineLabel = (line: FormLine, words: Words): string => wordsIn(line.label, line.words, words);

/** A line as a row of the side panel's list: one control shown, its value, its options by generated keys */
export function lineRow(line: FormLine, words: Words): Record_ {
    const choice = line.kind === 'choice';
    const typedLine = line.kind === 'text' || line.kind === 'number';
    const options = choice ? [{ value: '', label: say(words, 'views.logic.choose') }, ...(line.options ?? []).map((option, index) => ({ value: `o${index + 1}`, label: optionText(option, words) }))] : [];
    const chosen = choice ? (line.options ?? []).findIndex((option) => option.value === line.value) : -1;
    let value = '';
    if (choice) value = chosen >= 0 ? `o${chosen + 1}` : '';
    else if (typedLine && line.value !== null && line.value !== undefined) value = line.role === 'expression' ? bareExpression(line.value) : String(line.value);
    const noted = line.kind === 'note' ? (line.key === 'states' ? (line.words ?? []).join(', ') : shown(line.value)) : '';
    return {
        id: line.id,
        label: lineLabel(line, words),
        text: line.kind === 'note' ? `${lineLabel(line, words)}: ${noted}` : '',
        value,
        checked: line.value === true,
        options,
        noHeading: line.kind !== 'heading',
        noNote: line.kind !== 'note',
        noChoice: !choice,
        noLine: !typedLine,
        noToggle: line.kind !== 'toggle',
        addText: line.kind === 'heading' && line.add ? say(words, `views.logic.add.${line.add}`) : '',
        noAdd: !(line.kind === 'heading' && line.add),
        upText: say(words, 'views.logic.moveUp'),
        noUp: !line.up,
        removeText: say(words, 'views.logic.remove'),
        noRemove: !line.remove
    };
}

/** What a unit holds that the form does not, in words */
const fitsNotText = (fitsNot: FitsNot, words: Words): string => fill(say(words, 'views.logic.fitsNot'), { part: say(words, `views.logic.miss.${fitsNot}`) || fitsNot });

/** A rule the inspector made: Save of a record's press rule, or a computed value; null for any other unit */
function madeByOf(group: string, value: unknown, scope: LogicScope): MadeBy | null {
    if (group !== 'rules' || !isRecord(value)) return null;
    const when = isRecord(value['when']) ? value['when'] : {};
    const list = Array.isArray(value['do']) ? value['do'] : [];
    const at = (part: string): { path: string; screen: string } => {
        const found = (scope.parts ?? []).find((each) => each.name === part && each.named !== false) as { readonly path?: unknown } | undefined;
        const path = text(found?.path);
        return { path, screen: path.startsWith('$.screens.') ? (path.split('.')[2] ?? '') : '' };
    };
    const pressed = typeof when['path'] === 'string' ? /^#([A-Za-z_][\w-]*)\.pressed$/.exec(when['path']) : null;
    if (pressed?.[1] !== undefined && list.some((command) => isRecord(command) && command['command'] === 'save-data')) return { kind: 'save', part: pressed[1], ...at(pressed[1]) };
    const first: unknown = list[0];
    const shows = list.length === 1 && isRecord(first) && first['command'] === 'set' && typeof first['target'] === 'string' ? /^#([A-Za-z_][\w-]*)\._text$/.exec(first['target']) : null;
    if (shows?.[1] !== undefined && computedOf(value, shows[1]) !== undefined) return { kind: 'computed', part: shows[1], ...at(shows[1]) };
    return null;
}

/** The form with each line's value as typed in its row: a number reads as one, an expression is kept inside {{ }}, a switch is on or off */
function withRows(form: UnitForm, rows: unknown): UnitForm {
    const typedRows = new Map((Array.isArray(rows) ? rows.filter(isRecord) : []).map((row) => [text(row['id']), row]));
    const lines = form.lines.map((line): FormLine => {
        const row = typedRows.get(line.id);
        if (!row) return line;
        if (line.kind === 'text' || line.kind === 'number') {
            const typedText = row['value'] === null || row['value'] === undefined ? '' : String(row['value']);
            const was = lineRow(line, {})['value'];
            if (typedText === was) return line;
            let value: LineValue = typedText;
            if (line.kind === 'number') value = typedText.trim() === '' ? null : Number.isFinite(Number(typedText)) ? Number(typedText) : typedText;
            else if (line.role === 'expression') value = typedText.trim() === '' ? null : /^\{\{/.test(typedText.trim()) ? typedText.trim() : `{{ ${typedText.trim()} }}`;
            return { ...line, value };
        }
        if (line.kind === 'toggle') {
            const on = row['checked'] === true;
            if (on === (line.value === true)) return line;
            return { ...line, value: line.other || line.key.endsWith('.await') ? (on ? true : null) : on };
        }
        return line;
    });
    return { ...form, lines };
}

/** The first refusal of a save, on the line it names (its path under the unit), in the person's words where they exist */
function refusalAtLine(form: UnitForm | null, id: string, error: unknown, words: Words): string {
    const failure = isRecord(error) ? error : {};
    if (failure['status'] === 409) return say(words, 'views.changedElsewhere');
    const body = isRecord(failure['value']) ? failure['value'] : {};
    const errors = Array.isArray(body['errors']) ? body['errors'].filter(isRecord) : [];
    const first = errors.find((each) => each['severity'] !== 'warning') ?? errors[0];
    if (!first) return text(body['message']) || say(words, 'views.refused');
    const message = first['code'] === 'SUI-LOGIC-EXPRESSION' ? say(words, 'inspect.expressionInvalid') : text(first['message']) || say(words, 'views.refused');
    if (!form) return message;
    const base = `$.logic.${id}`;
    const path = text(first['statePath']);
    const at = path === base ? '' : path.startsWith(`${base}.`) ? path.slice(base.length + 1) : null;
    if (at === null) return message;
    let found: FormLine | null = null;
    let length = -1;
    for (const line of form.lines) {
        if (!line.path) continue;
        const steps = formSteps(form.lines, line.path);
        if (!steps) continue;
        const own = steps.join('.');
        if ((at === own || at.startsWith(`${own}.`)) && own.length > length) {
            found = line;
            length = own.length;
        }
    }
    return found ? fill(say(words, 'views.logic.refusedAt'), { label: lineLabel(found, words), message }) : message;
}

/** An expression typed is checked as the inspector checks one: its braces, its brackets, the functions it calls */
function expressionRefusal(form: UnitForm, words: Words): string | null {
    for (const line of form.lines) {
        if (line.role !== 'expression' || typeof line.value !== 'string') continue;
        const bare = bareExpression(line.value);
        if (bare.trim() === '') continue;
        const problem = expressionProblem(bare, { functions: LOGIC_FUNCTION_NAMES });
        let said: string | null = null;
        if (problem === 'braces') said = say(words, 'inspect.expressionBraces');
        else if (problem === 'brackets') said = say(words, 'inspect.expressionBrackets');
        else if (problem === 'function') said = fill(say(words, 'inspect.expressionFunction'), { name: expressionCalls(bare).find((name) => !LOGIC_FUNCTION_NAMES.includes(name)) ?? '' });
        if (said !== null) return fill(say(words, 'views.logic.refusedAt'), { label: lineLabel(line, words), message: said });
    }
    return null;
}

/** The unit's value as a logic read holds it (undefined when the app has none) */
function heldIn(logic: unknown, id: string): unknown {
    const units = isRecord(logic) && Array.isArray(logic['units']) ? logic['units'].filter(isRecord) : [];
    const unit = units.find((each) => `${text(each['group'])}.${text(each['name'])}` === id);
    return unit ? unit['value'] : undefined;
}

/** The write of the unit, set to value (null removes it), with the Undo step that sets it back to held */
function unitWrite(app: string, id: string, value: unknown, held: unknown, sent: number): Record_ {
    const forward: Record_ = value === null ? { unit: id, remove: true } : { unit: id, value };
    const back: Record_ = held === null || held === undefined ? { unit: id, remove: true } : { unit: id, value: held };
    return { app, what: 'logic', ...forward, sent, undo: { what: id, back: [{ effect: 'viewsWrite', request: { app, what: 'logic', units: [back] } }] } };
}

/** What the panel shows of the unit: its title and notes, its lines or its JSON, who made it, and the switch to JSON and back */
function drawn(state: UnitState, words: Words): Record_ {
    if (state.id === '') return {};
    const kind = `${say(words, `views.unit.${state.kind}`) || state.kind} · ${say(words, `views.runs.${state.runs || 'server'}`)}`;
    const head = { title: state.name, note: kind, noNote: kind === '', detail: '', noDetail: true };
    if (state.mode === 'module') {
        const path = fill(say(words, 'views.fromModule'), { module: state.module });
        return { ...head, path, noPath: path === '', code: state.code, codeLabel: state.id, noCode: false, noSave: true };
    }
    const form = state.mode === 'form' && state.form !== null;
    const madeBy = state.madeBy;
    return {
        ...head,
        path: '',
        noPath: true,
        codeLabel: state.id,
        unitLines: form && state.form ? state.form.lines.map((line) => lineRow(line, words)) : [],
        noUnit: !form,
        noUnitPart: false,
        unitNote: state.note,
        noUnitNote: state.note === '',
        madeBy: madeBy ? fill(say(words, madeBy.kind === 'save' ? 'views.logic.madeBySave' : 'views.logic.madeByComputed'), { part: madeBy.part }) : '',
        openPartText: madeBy ? fill(say(words, 'views.logic.openPart'), { part: madeBy.part }) : '',
        noMadeBy: !madeBy || madeBy.path === '',
        noJsonSwitch: !form,
        noFormSwitch: form,
        code: form ? '' : state.code,
        noCode: form,
        noSave: form
    };
}

/** The state after an edit, drawn */
function done(state: UnitState, words: Words): { unit: UnitState; request: Record_ | null } {
    const next = { ...state, drawn: drawn(state, words) };
    return { unit: next, request: next.request };
}

/** A unit opened: `open` names it (`go` open with `unit`, or new with `group` and `name`), `logic` is the logic read, `scope` the app's for the forms */
function started(edit: Record_, at: number): { state: UnitState; fitsNot: FitsNot | null } {
    const open = isRecord(edit['open']) ? edit['open'] : {};
    const logic = isRecord(edit['logic']) ? edit['logic'] : {};
    const scope: LogicScope = { ...(isRecord(edit['scope']) ? (edit['scope'] as LogicScope) : {}), functions: Array.isArray(logic['functions']) ? (logic['functions'] as LogicScope['functions']) : [] };
    const isNew = open['go'] === 'new';
    const units = Array.isArray(logic['units']) ? logic['units'].filter(isRecord) : [];
    const unit = isNew ? { group: text(open['group']), name: text(open['name']), own: true } : units.find((each) => `${text(each['group'])}.${text(each['name'])}` === text(open['unit']));
    if (!unit || !GROUPS.includes(text(unit['group'])) || text(unit['name']) === '') return { state: { ...EMPTY, at }, fitsNot: null };
    const group = text(unit['group']) as LogicGroup;
    const id = `${group}.${text(unit['name'])}`;
    const base: UnitState = {
        ...EMPTY,
        id,
        group,
        name: text(unit['name']),
        kind: text(unit['kind']) || (GROUP_KINDS[group] ?? 'rule'),
        runs: text(unit['runs']) || 'server',
        own: unit['own'] === true,
        module: text(unit['module']),
        held: isNew ? undefined : unit['value'],
        scope,
        at
    };
    if (!base.own) return { state: { ...base, mode: 'module', code: json(unit['value']) }, fitsNot: null };
    const made = isNew ? unitLines(group, undefined, scope) : unitForm(group, unit['value'], scope);
    const fits = made.fitsNot === null;
    const state: UnitState = {
        ...base,
        form: made.form,
        mode: fits ? 'form' : 'json',
        code: json(isNew ? unitValue(made.form) : unit['value']),
        madeBy: isNew ? null : madeByOf(group, unit['value'], scope)
    };
    return { state, fitsNot: made.fitsNot };
}

/**
 * The unit at the side after an edit (`edit`, applied when newer than `base`, the state before it; the state as it is
 * when not), with the write a Save asked for (`request`, sent by the editor's `logicWrite` as a step of the Undo
 * history). An edit is `{ go, at, … }`:
 * - `start` with `open`, `logic` and `scope`: the unit opened, as a form when the form holds it, else as JSON
 * - `choose`, `add`, `up` or `remove` with the line's `id`, and `rows`: a choice made, a line added, moved up or removed
 * - `json` with `rows`, `form` with `code`: Edit as JSON, Back to the form
 * - `save` with `rows`, `code`, `app` and `logic`: the whole unit written once, after the expressions typed are checked
 * - `refused` with `error`: the save's refusal on the line it names; `saved` with `logic`: the logic read after the
 *   save, which the unit now holds, so a later change elsewhere is told; `reread` with `logic`, `rows` and `code`: the
 *   unit changed elsewhere, its lines kept as typed and the note saying so
 */
export function sideUnit(base: unknown, edit: unknown, words: Words): { unit: UnitState; request: Record_ | null } {
    const state = stateOf(base);
    const change = isRecord(edit) ? edit : {};
    const at = stamp(change['at']);
    if (at <= state.at) return done(state, words);
    const go = text(change['go']);
    if (go === 'start') {
        const { state: next, fitsNot } = started(change, at);
        return done({ ...next, note: fitsNot === null ? '' : fitsNotText(fitsNot, words) }, words);
    }
    if (state.id === '') return done({ ...state, at }, words);
    const moved = { ...state, at, note: '' };
    const form = state.form && state.mode === 'form' ? withRows(state.form, change['rows']) : state.form;
    const id = text(change['id']);
    switch (go) {
        case 'choose': {
            if (!form) return done(moved, words);
            const line = form.lines.find((each) => each.id === id);
            const row = (Array.isArray(change['rows']) ? change['rows'].filter(isRecord) : []).find((each) => each['id'] === id);
            if (!line || line.kind !== 'choice' || !row) return done({ ...moved, form }, words);
            const index = /^o(\d+)$/.exec(text(row['value']));
            const option = index ? (line.options ?? [])[Number(index[1]) - 1] : undefined;
            const value = option ? option.value : null;
            if (value === line.value) return done({ ...moved, form }, words);
            return done({ ...moved, form: unitChosen(form, id, value, state.scope) }, words);
        }
        case 'add': case 'up': case 'remove': {
            if (!form || !form.lines.some((each) => each.id === id)) return done(moved, words);
            const next = go === 'add' ? unitAdded(form, id, state.scope) : go === 'up' ? unitMoved(form, id, state.scope) : unitRemoved(form, id, state.scope);
            return done({ ...moved, form: next }, words);
        }
        case 'json': {
            if (!form || state.mode !== 'form') return done(moved, words);
            return done({ ...moved, form, mode: 'json', code: json(unitValue(form)) }, words);
        }
        case 'form': {
            if (state.mode !== 'json') return done(moved, words);
            const typedText = text(change['code']);
            let value: unknown;
            try {
                value = JSON.parse(typedText) as unknown;
            } catch {
                return done({ ...moved, code: typedText, note: say(words, 'views.notJson') }, words);
            }
            const made = unitForm(state.group as LogicGroup, value, state.scope);
            if (made.fitsNot !== null) return done({ ...moved, code: typedText, note: fitsNotText(made.fitsNot, words) }, words);
            return done({ ...moved, code: typedText, form: made.form, mode: 'form' }, words);
        }
        case 'save': {
            if (state.mode === 'module') return done(moved, words);
            const held = isRecord(change['logic']) ? heldIn(change['logic'], state.id) : state.held;
            const app = text(change['app']);
            if (state.mode === 'form' && form) {
                const refused = expressionRefusal(form, words);
                if (refused !== null) return done({ ...moved, form, note: refused }, words);
                return done({ ...moved, form, held, request: unitWrite(app, state.id, unitValue(form), held, at), saving: at }, words);
            }
            const typedText = text(change['code']);
            let value: unknown;
            try {
                value = JSON.parse(typedText) as unknown;
            } catch {
                return done({ ...moved, code: typedText, note: say(words, 'views.notJson') }, words);
            }
            return done({ ...moved, code: typedText, held, request: unitWrite(app, state.id, value, held, at), saving: at }, words);
        }
        case 'refused': return done({ ...moved, form, saving: 0, note: refusalAtLine(form, state.id, change['error'], words) }, words);
        case 'saved': return done({ ...moved, form, saving: 0, held: heldIn(change['logic'], state.id) }, words);
        case 'reread': {
            const now = heldIn(change['logic'], state.id);
            if (same(now, state.held)) return done({ ...state, at, saving: 0 }, words);
            const code = state.mode === 'json' ? text(change['code']) : state.code;
            return done({ ...moved, form, code, held: now, saving: 0, note: say(words, 'views.logic.unitChanged') }, words);
        }
        default: return done({ ...state, at }, words);
    }
}
