import { recordLabel } from './recordLabel.js';
import { graphNodes, statenetNote } from './statenetView.js';
import type { GraphNode } from './statenetView.js';

type Record_ = Record<string, unknown>;
type Words = Readonly<Record<string, string>>;

/*
 * The side panel as a page of its own (docs/design/editor-all-stateui.md, 5d): what Statenet opens beside a card and the
 * Logic view opens for a unit. Its reads (`sideReads`), what it shows of the part open (`sideShow`), what a button
 * asks for (`sideAct`) and the line it says (`sideSaid`); a logic unit's form is `sideUnit` (sideUnit.ts). The page's
 * computes run them in the browser (embeddedApp's functions). A word is the text of its key, `views.create` read as the
 * page's word `views_create`
 */

/** The types a model's field takes, as `ui_model_write` takes them */
export const FIELD_TYPES: readonly string[] = ['string', 'number', 'integer', 'boolean', 'array', 'object', 'any', 'url'];
/** The methods an endpoint of a connection takes */
export const METHODS: readonly string[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
/** The groups a module's new unit is made in, and the kind of unit each holds */
const UNIT_GROUPS = ['rules', 'machines', 'tables'];
const GROUP_KINDS: Readonly<Record<string, string>> = { machines: 'machine', rules: 'rule', tables: 'table', computes: 'compute', effects: 'effect' };
/** The kinds a part is counted by in the app's uses */
const COUNTED = ['theme', 'dataset', 'model', 'module', 'component', 'connection'];
/** What a + adds under a node of each kind */
const ADDS = ['app', 'screen', 'binding', 'theme', 'dataset', 'model', 'module', 'unit'];
/** The kinds of authentication a connection has */
const AUTH_KINDS = ['none', 'key', 'oauth-client', 'oauth-code'];

/**
 * The side panel's data by namespace, each with every section hidden: one record at `$.data.<namespace>` named for the
 * part of the panel its fields are about. A field's name is unique across the namespaces
 */
export const SIDE_RECORDS: Readonly<Record<string, Readonly<Record_>>> = {
    part: {
        title: '', note: '', detail: '', path: '', noNote: true, noDetail: true, noPath: true, noNotes: true, noActions: true, noOpenApp: true, noOpenLogic: true,
        noEditTheme: true, noMakeDefault: true, noRemoveTheme: true, noUse: true, noOpenConnections: true
    },
    links: { links: [], linksTitle: '', noLinks: true },
    form: { form: { name: '', choice: '', second: '', record: [] }, formNote: '', nameLabel: '', choiceLabel: '', secondLabel: '', choices: {}, submitText: '', noForm: true, noName: true, noChoice: true, noSecond: true, noRecord: true },
    unit: { unitLines: [], unitNote: '', noUnitNote: true, madeBy: '', noMadeBy: true, openPartText: '', noJsonSwitch: true, noFormSwitch: true, noUnit: true, noUnitPart: true },
    code: { code: '', codeLabel: '', noCode: true, noSave: true, noDelete: true, inputs: '', outputs: '', noInputs: true, noOutputs: true },
    dataset: { records: [], noRecords: true, more: '', noMore: true },
    model: { fields: [], noFields: true },
    connection: { baseUrl: '', secret: '', noManage: true, noSecret: true, noConnect: true, endpoints: [], noEndpoints: true, tried: '', noTried: true }
};

/** The flags of the buttons under the notes: the row of them shows when one does */
const ACTION_FLAGS = ['noOpenApp', 'noOpenLogic', 'noEditTheme', 'noMakeDefault', 'noRemoveTheme', 'noUse', 'noOpenConnections'];

/** The keys of the words the side panel's functions say, besides Statenet's (`STATENET_WORDS`) and the logic forms' (`views.logic.*`) */
export const SIDE_WORDS: readonly string[] = [
    'views.create', 'views.name', 'views.noFreeDataset', 'views.dataset', 'views.bindingName', 'views.bindingAuto', 'views.newTheme', 'views.themeName', 'views.preset',
    'views.needModel', 'views.model', 'views.firstRecord', 'views.fieldName', 'views.fieldType', 'views.fieldNameNeeded', 'views.needBinding', 'views.worksOn',
    'views.unitKind', 'views.unitName', 'views.unitBody', 'views.connectionsPage', 'views.note.anotherApp', 'views.uses', 'views.screens', 'views.noScreens',
    'views.note.unused', 'views.note.defaultTheme', 'views.removeThemeConfirm', 'views.placedOn', 'views.componentNote', 'views.notPlaced', 'views.moduleNote',
    'views.fromModule', 'views.removeUnitAsk', 'views.personNote', 'views.instanceNote', 'views.libraryNote', 'views.fn.fixed', 'views.functionNote', 'views.ofModel',
    'views.noFields', 'views.removeRecord', 'views.moreRecords', 'views.newRecord', 'views.add', 'views.removeRecordAsk', 'views.recordEmpty', 'views.removeField',
    'views.addField', 'views.removeFieldAsk', 'views.stateNote', 'views.secretSet', 'views.secretNotSet', 'views.removeEndpoint', 'views.noManage', 'views.addEndpoint',
    'views.endpointName', 'views.method', 'views.endpointPath', 'views.removeEndpointAsk', 'views.notJson', 'views.saving', 'views.saved', 'views.changedElsewhere',
    'views.refused', 'views.themeTaken', 'views.unreachable', 'views.loadFailed', 'views.addTo', 'views.kind.function', 'views.kind.connection', 'views.kind.theme',
    ...ADDS.map((add) => `views.new.${add}`),
    ...COUNTED.map((kind) => `views.kind.${kind}`),
    ...Object.values(GROUP_KINDS).map((kind) => `views.unit.${kind}`),
    ...AUTH_KINDS.map((kind) => `views.auth.${kind}`),
    'views.runs.server', 'views.runs.browser'
];

const isRecord = (value: unknown): value is Record_ => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((each): each is string => typeof each === 'string') : []);
const stamp = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
/** A word by its key: the page's word is the key with `_` for each `.` */
export const say = (words: Words, key: string): string => text(words[key.replace(/[.-]/g, '_')]);
/** A word with its `{name}` places filled */
const fill = (word: string, values: Readonly<Record<string, string | number>>): string => word.replace(/\{(\w+)\}/g, (whole, name: string) => (name in values ? String(values[name]) : whole));
/** A typed value as JSON when it reads as JSON (a number, true, an object), else as the text typed */
const typed = (value: string): unknown => {
    try {
        return JSON.parse(value) as unknown;
    } catch {
        return value;
    }
};
/** A value as a field shows it: a text as it is, anything else as JSON */
const shown = (value: unknown): string => (value === undefined ? '' : typeof value === 'string' ? value : JSON.stringify(value));
const json = (value: unknown): string => JSON.stringify(value ?? null, null, 2);

/** What the side shows: a node of Statenet's tree opened or added to (`from: 'net'`), or a logic unit (`from: 'logic'`) */
interface Opened {
    readonly from: string;
    readonly go: string;
    readonly id: string;
    readonly at: number;
}
function openedOf(open: unknown): Opened {
    const value = isRecord(open) ? open : {};
    return { from: text(value['from']), go: text(value['go']), id: text(value['id']), at: stamp(value['at']) };
}

/** The last segment of a node's path: the part's or record's own name */
const nameOf = (node: GraphNode): string => node.id.slice(node.id.lastIndexOf('.') + 1);
/** The node a node hangs from, so many levels up */
function above(nodes: readonly GraphNode[], node: GraphNode, levels: number): GraphNode | undefined {
    let at: GraphNode | undefined = node;
    for (let index = 0; index < levels && at; index++) {
        const parent: string | null = at.parent;
        at = nodes.find((each) => each.id === parent);
    }
    return at;
}
/** The names of the workspace's parts of a kind: the nodes of it right under a branch of the owner */
const namesOf = (nodes: readonly GraphNode[], kind: string): string[] => nodes.filter((node) => node.kind === kind && node.parent !== null && node.parent.split('.').length === 2).map(nameOf);
/** The fields of a model, by the tree */
const modelFields = (nodes: readonly GraphNode[], model: string): GraphNode[] => nodes.filter((each) => each.kind === 'field' && each.parent === `$.models.${model}`);

/** The part read a node needs to show (or a + under it to add), as `kind` and `name` of `GET part`; undefined for none */
function partOf(nodes: readonly GraphNode[], node: GraphNode, go: string): { kind: string; name: string } | undefined {
    const parentName = (): string => {
        const parent = above(nodes, node, 1);
        return parent ? nameOf(parent) : '';
    };
    if (go === 'add') {
        if (node['add'] === 'record') return { kind: 'data', name: nameOf(node) };
        if (node['add'] === 'field') return { kind: 'models', name: nameOf(node) };
        if (node['add'] === 'unit') return { kind: 'logic', name: nameOf(node) };
        return undefined;
    }
    switch (node.kind) {
        case 'binding': return { kind: 'data', name: text(node['note']) };
        case 'dataset': return { kind: 'data', name: nameOf(node) };
        case 'record': return { kind: 'data', name: parentName() };
        case 'model': return { kind: 'models', name: nameOf(node) };
        case 'field': return { kind: 'models', name: parentName() };
        case 'unit': return { kind: 'logic', name: parentName() };
        case 'connection': return { kind: 'connections', name: nameOf(node) };
        case 'endpoint': return { kind: 'connections', name: node['missing'] ? text(node['note']) : parentName() };
        default: return undefined;
    }
}
/** The path of the running state a node shows */
function stateOf(node: GraphNode, go: string): string | undefined {
    if (go !== 'open') return undefined;
    if (node.kind === 'personal') return `$.data.${node.label}`;
    if (node.kind === 'state') return text(node['note']);
    return undefined;
}

/**
 * What the side reads for a node of Statenet's tree it opened: the part (`GET part`: a dataset, model, logic module or
 * connection) or the path of the running state (`GET state`) it shows, read again at each stamp (`again`, after a
 * change). A screen opened is shown in the Screens view instead (`go`). Each null when the node needs none
 */
export function sideReads(app: unknown, open: unknown, graph: unknown, again: unknown): { part: Record_ | null; state: Record_ | null; go: Record_ | null } {
    const opened = openedOf(open);
    const none = { part: null, state: null, go: null };
    if (typeof app !== 'string' || app === '' || opened.from !== 'net') return none;
    const nodes = graphNodes(graph);
    const node = nodes.find((each) => each.id === opened.id);
    if (!node) return none;
    const at = Math.max(opened.at, stamp(again));
    if (opened.go === 'open' && node.kind === 'screen') return { ...none, go: { to: 'screen', name: node.label, at: opened.at } };
    const part = partOf(nodes, node, opened.go);
    const path = stateOf(node, opened.go);
    return { part: part ? { app, ...part, at } : null, state: path === undefined ? null : { app, path, at }, go: null };
}

/** The part read when it is the one the node needs, else undefined (not read yet, or a read of the node open before) */
function partRead(read: unknown, wanted: { kind: string; name: string } | undefined): Record_ | undefined {
    if (!wanted || !isRecord(read)) return undefined;
    if (wanted.kind === 'connections') return read['name'] === wanted.name && Array.isArray(read['endpoints']) ? read : undefined;
    return read['kind'] === wanted.kind && read['name'] === wanted.name ? read : undefined;
}

type Fields = Record_;

/** The fields of a note, a line of text and a path */
const notes = (note: string, detail = '', path = ''): Fields => ({ note, noNote: !note, detail, noDetail: !detail, path, noPath: !path });
/** A list of links under a title */
const linked = (title: string, labels: readonly string[]): Fields => ({ linksTitle: title, links: labels.map((label, index) => ({ id: `l${index}`, label })), noLinks: labels.length === 0 });

/** A form's spec: a name, a choice among values (with their texts), a second line and the fields of a record */
interface FormSpec {
    readonly note?: string;
    readonly submit?: string;
    readonly name?: string;
    readonly choice?: { readonly label: string; readonly values: readonly string[]; readonly texts?: readonly string[] };
    readonly second?: string;
    readonly record?: readonly Record_[];
}
/** A form's fields, with what is typed in it (`typed`: the form as last sent, when the person chose since the side opened) */
function formOf(spec: FormSpec, words: Words, typedForm?: Record_): Fields {
    const choice = spec.choice;
    const chosen = typedForm !== undefined && choice !== undefined && choice.values.includes(text(typedForm['choice'])) ? text(typedForm['choice']) : choice?.values[0] ?? '';
    return {
        noForm: false,
        formNote: spec.note ?? '',
        submitText: spec.submit ?? say(words, 'views.create'),
        form: { name: typedForm ? text(typedForm['name']) : '', choice: chosen, second: typedForm ? text(typedForm['second']) : '', record: spec.record ?? [] },
        nameLabel: spec.name ?? '',
        noName: !spec.name,
        choiceLabel: choice?.label ?? '',
        noChoice: !choice,
        choices: choice ? Object.fromEntries(choice.values.map((value, index) => [value, { _label: choice.texts?.[index] ?? value }])) : {},
        secondLabel: spec.second ?? '',
        noSecond: !spec.second,
        noRecord: !spec.record
    };
}
/** The choice a form holds now: the one chosen since the side opened, else its first */
const choiceOf = (fields: Fields): string => text(isRecord(fields['form']) ? fields['form']['choice'] : '');
/** The fields of a model as a record's fields to fill in */
const recordOf = (nodes: readonly GraphNode[], model: string): Record_[] =>
    modelFields(nodes, model).map((each) => ({ id: `f-${each.label}`, label: each.label, value: '', type: text(each['note']) }));

/** A unit to start from in a module, on its first need: a rule, a machine or a table over that need's fields */
export function moduleTemplate(nodes: readonly GraphNode[], body: unknown, group: string): Record_ {
    const needs = isRecord(body) && isRecord(body['needs']) ? body['needs'] : {};
    const need = Object.keys(needs)[0] ?? 'items';
    const declared = needs[need];
    const model = isRecord(declared) ? text(declared['model']) : '';
    const fields = modelFields(nodes, model).map((each) => each.label);
    const first = fields[0] ?? 'name';
    const second = fields[1] ?? `${first}Copy`;
    const at = (name: string): string => `$.data.${need}.{id}.${name}`;
    if (group === 'machines') return { state: `$.data.${need}.status`, initial: 'idle', transitions: [{ from: 'idle', when: { path: at(first), is: 'example' }, to: 'done' }] };
    if (group === 'tables') return { inputs: { value: at(first) }, outputs: { copy: at(second) }, rows: [{ copy: '{{ $value }}' }] };
    return { when: { path: at(first), is: 'example' }, do: [{ command: 'set', target: at(first), value: '' }] };
}

/** The presets a new theme starts from, as the graph read lists them */
function presetsOf(graph: unknown): { name: string; title: string }[] {
    const presets = isRecord(graph) && Array.isArray(graph['presets']) ? graph['presets'].filter(isRecord) : [];
    return presets.map((preset) => ({ name: text(preset['name']), title: text(preset['title']) || text(preset['name']) })).filter((preset) => preset.name !== '');
}

/** What the side shows of a + of a node: the form of a new part, or the editor of the part with its add form */
function addFields(node: GraphNode, nodes: readonly GraphNode[], graph: unknown, part: Record_ | undefined, words: Words, chose: Record_ | undefined): Fields | undefined {
    const T = (key: string): string => say(words, key);
    const addTo = (detail = ''): Fields => notes('', detail, fill(T('views.addTo'), { path: node.id }));
    const form = (title: string, spec: FormSpec): Fields => ({ title, ...addTo(), ...formOf(spec, words, chose) });
    switch (node['add']) {
        case 'app': return form(T('views.new.app'), { name: T('views.name') });
        case 'screen': return form(T('views.new.screen'), { name: T('views.name') });
        case 'binding': {
            const bound = new Set(nodes.filter((each) => each.kind === 'binding').map((each) => text(each['note'])));
            const free = namesOf(nodes, 'dataset').filter((name) => !bound.has(name));
            if (free.length === 0) return { title: T('views.new.binding'), ...notes(T('views.noFreeDataset')) };
            return { title: T('views.new.binding'), ...notes('', T('views.bindingAuto'), fill(T('views.addTo'), { path: node.id })), ...formOf({ choice: { label: T('views.dataset'), values: free }, second: T('views.bindingName') }, words, chose) };
        }
        case 'theme': {
            const presets = presetsOf(graph);
            return form(T('views.newTheme'), { name: T('views.themeName'), choice: { label: T('views.preset'), values: presets.map((each) => each.name), texts: presets.map((each) => each.title) } });
        }
        case 'dataset': {
            const models = namesOf(nodes, 'model');
            if (models.length === 0) return { title: T('views.new.dataset'), ...notes(T('views.needModel')) };
            // The first record's fields follow the model chosen
            const fields = form(T('views.new.dataset'), { name: T('views.name'), choice: { label: T('views.model'), values: models }, note: T('views.firstRecord') });
            const record = recordOf(nodes, choiceOf(fields));
            return { ...fields, noRecord: false, form: { ...(fields['form'] as Record_), record } };
        }
        case 'record': return part ? datasetFields(part, words) : undefined;
        case 'model': return form(T('views.new.model'), { name: T('views.name'), second: T('views.fieldName'), choice: { label: T('views.fieldType'), values: FIELD_TYPES } });
        case 'field': return part ? modelFields_(part, words) : undefined;
        case 'module': {
            // A module works on data it needs: one of the app's dataset bindings
            const bindings = nodes.filter((each) => each.kind === 'binding').map((each) => each.label);
            if (bindings.length === 0) return { title: T('views.new.module'), ...notes(T('views.needBinding')) };
            return form(T('views.new.module'), { name: T('views.name'), choice: { label: T('views.worksOn'), values: bindings } });
        }
        case 'unit': {
            if (!part) return undefined;
            // A module's unit works on what the module needs: the form starts from one on its first need's fields
            const fields = form(T('views.new.unit'), { choice: { label: T('views.unitKind'), values: UNIT_GROUPS, texts: UNIT_GROUPS.map((group) => T(`views.unit.${GROUP_KINDS[group] ?? ''}`)) }, second: T('views.unitName') });
            return { ...fields, code: json(moduleTemplate(nodes, part['body'], choiceOf(fields))), codeLabel: T('views.unitBody'), noCode: false };
        }
        case 'connection': return { title: T('views.kind.connection'), ...notes(T('views.connectionsPage')), noOpenConnections: false };
        default: return undefined;
    }
}

/** A dataset's records, a row per field of each record, and a new record's fields below */
function datasetFields(part: Record_, words: Words, unused = false): Fields {
    const T = (key: string): string => say(words, key);
    const declared = isRecord(part['fields']) ? part['fields'] : {};
    const records = isRecord(part['records']) ? part['records'] : {};
    const keys = Object.keys(records);
    const columns = Object.keys(declared).length > 0 ? Object.keys(declared) : [...new Set(keys.flatMap((key) => Object.keys(isRecord(records[key]) ? records[key] : {})))];
    const types = declared as Readonly<Record<string, { readonly type?: unknown } | undefined>>;
    // A record is called by its first text field, not the key the store made for it
    const rows = keys.flatMap((key) => {
        const record = isRecord(records[key]) ? records[key] : {};
        const called = recordLabel(key, records[key], types);
        return columns.map((field, index) => ({
            id: `${key}/${field}`,
            key,
            keyShown: index === 0 ? called : '',
            field,
            value: shown(record[field]),
            label: `${called} ${field}`,
            noRemove: index !== 0,
            removeText: `${T('views.removeRecord')} ${called}`
        }));
    });
    const count = stamp(part['count']);
    const model = text(part['model']);
    const record = columns.map((field) => {
        const declaration = declared[field];
        return { id: `f-${field}`, label: field, value: '', type: isRecord(declaration) ? text(declaration['type']) : '' };
    });
    return {
        title: text(part['name']),
        ...notes(model ? fill(T('views.ofModel'), { model }) : '', columns.length === 0 ? T('views.noFields') : ''),
        records: rows,
        noRecords: rows.length === 0,
        more: count > keys.length ? fill(T('views.moreRecords'), { shown: keys.length, count }) : '',
        noMore: !(count > keys.length),
        ...(columns.length > 0 ? formOf({ record, note: T('views.newRecord'), submit: T('views.add') }, words) : {}),
        ...(unused ? { noUse: false } : {})
    };
}

/** A model's fields, each with its type and whether it is required, and a new field below (as typed, once a type was chosen) */
function modelFields_(part: Record_, words: Words, chose?: Record_): Fields {
    const T = (key: string): string => say(words, key);
    const declared = isRecord(part['fields']) ? part['fields'] : {};
    const fields = Object.entries(declared).map(([field, declaration]) => ({
        id: `f-${field}`,
        name: field,
        type: (isRecord(declaration) && text(declaration['type'])) || 'any',
        required: isRecord(declaration) && declaration['required'] === true,
        removeText: `${T('views.removeField')} ${field}`
    }));
    return {
        title: text(part['name']),
        fields,
        noFields: fields.length === 0,
        ...formOf({ second: T('views.fieldName'), choice: { label: T('views.fieldType'), values: FIELD_TYPES }, submit: T('views.addField') }, words, chose)
    };
}

/** A connection and its endpoints: those who manage connections change its base URL, its secret and its endpoints, and try them */
function connectionFields(info: Record_, endpointName: string | undefined, tried: unknown, words: Words, chose?: Record_): Fields {
    const T = (key: string): string => say(words, key);
    const auth = isRecord(info['auth']) ? info['auth'] : {};
    const kind = text(auth['kind']) || 'none';
    const manages = info['manages'] === true;
    const secretKept = info['keySet'] || info['clientSecretSet'] ? T('views.secretSet') : T('views.secretNotSet');
    const endpoints = (Array.isArray(info['endpoints']) ? info['endpoints'].filter(isRecord) : []).map((endpoint) => {
        const name = text(endpoint['name']);
        return { id: `e-${name}`, noManage: !manages, name: name === endpointName ? `▸ ${name}` : name, endpoint: name, does: `${text(endpoint['method'])} ${text(endpoint['path'])}`, removeText: `${T('views.removeEndpoint')} ${name}` };
    });
    const answered = isRecord(tried) ? `${String(tried['status'] ?? '')}\n${text(tried['body'])}` : '';
    return {
        title: text(info['name']),
        ...notes(`${text(info['baseUrl'])} · ${T(`views.auth.${kind}`)}${kind === 'none' ? '' : ` · ${secretKept}`}`, manages ? '' : T('views.noManage')),
        noManage: !manages,
        baseUrl: text(info['baseUrl']),
        noSecret: !manages || kind === 'none',
        noConnect: !manages || kind !== 'oauth-code',
        endpoints,
        noEndpoints: false,
        tried: answered,
        noTried: answered === '',
        ...(manages
            ? formOf({ note: T('views.addEndpoint'), name: T('views.endpointName'), choice: { label: T('views.method'), values: METHODS }, second: T('views.endpointPath'), submit: T('views.addEndpoint') }, words, chose)
            : {})
    };
}

/** A function's panel: what it is and does, where it runs, and its schemas; nothing to edit */
function functionFields(node: GraphNode, words: Words): Fields {
    const fn = isRecord(node['fn']) ? node['fn'] : {};
    const fixed = fn['fixed'] === true;
    const schema = (value: unknown): string => (value === undefined ? '' : json(value));
    return {
        title: node.label,
        ...notes(`${text(words[`kind_${node.kind}`])} · ${statenetNote(node, words)}`, text(fn['summary']), node.id),
        inputs: schema(fn['inputs']),
        noInputs: fn['inputs'] === undefined,
        outputs: schema(fn['outputs']),
        noOutputs: fn['outputs'] === undefined,
        more: fixed ? fill(say(words, 'views.fn.fixed'), { component: (node.parent ?? '').split('.')[2] ?? '' }) : say(words, 'views.functionNote'),
        noMore: false
    };
}

/** What the side shows of a node of the tree opened: its editor, once the part or state it shows is read */
function openFields(node: GraphNode, nodes: readonly GraphNode[], part: Record_ | undefined, state: unknown, tried: unknown, words: Words, chose?: Record_): Fields | undefined {
    const T = (key: string): string => say(words, key);
    const kind = text(words[`kind_${node.kind}`]) || node.kind;
    const note = statenetNote(node, words);
    switch (node.kind) {
        case 'app': {
            if (!node['current']) return { title: node.label, ...notes(T('views.note.anotherApp')), noOpenApp: false };
            const screens = strings(node['screens']);
            const counts = new Map<string, number>();
            for (const each of nodes) if (each['used'] && COUNTED.includes(each.kind)) counts.set(each.kind, (counts.get(each.kind) ?? 0) + 1);
            const uses = [...counts].map(([counted, count]) => `${T(`views.kind.${counted}`) || counted}: ${count}`).join(' · ');
            return { title: node.label, ...notes(note, uses ? `${T('views.uses')}: ${uses}` : '', screens.length === 0 ? T('views.noScreens') : ''), ...linked(T('views.screens'), screens) };
        }
        case 'binding': case 'dataset': case 'record': return part ? datasetFields(part, words, node.kind === 'dataset' && !node['used']) : undefined;
        case 'personal': case 'state': {
            if (!isRecord(state)) return undefined;
            const path = text(state['path']);
            return { title: path, ...notes(T('views.stateNote')), code: json(state['value']), codeLabel: path, noCode: false, noSave: false };
        }
        case 'model': case 'field': return part ? modelFields_(part, words, chose) : undefined;
        case 'theme': {
            const name = nameOf(node);
            if (!node['used']) return { title: name, ...notes(T('views.note.unused')), noUse: false };
            return { title: name, ...notes(node['isDefault'] ? T('views.note.defaultTheme') : T('views.kind.theme')), noEditTheme: false, noMakeDefault: Boolean(node['isDefault']), noRemoveTheme: false };
        }
        case 'module': return { title: node.label, ...notes(T('views.moduleNote')), ...(node['used'] ? { noOpenLogic: false } : { noUse: false }) };
        case 'unit': {
            if (!part) return undefined;
            const unit = `${text(node['note'])}.${node.label}`;
            const body = isRecord(part['body']) ? part['body'] : {};
            const records = isRecord(body[text(node['note'])]) ? (body[text(node['note'])] as Record_) : {};
            return { title: unit, ...notes(fill(T('views.fromModule'), { module: text(part['name']) })), code: json(records[node.label] ?? {}), codeLabel: unit, noCode: false, noSave: false, noDelete: false };
        }
        case 'component': {
            const screens = strings(node['screens']);
            return { title: node.label, ...notes(T('views.componentNote'), '', screens.length === 0 ? T('views.notPlaced') : ''), ...linked(T('views.placedOn'), screens) };
        }
        case 'connection': return part ? connectionFields(part, undefined, tried, words, chose) : undefined;
        case 'endpoint': return part ? connectionFields(part, node.label, tried, words, chose) : undefined;
        case 'person': return { title: node.label, ...notes(T('views.personNote')) };
        case 'instance': return { title: node.label, ...notes(T('views.instanceNote'), note, text(node['address'])), ...(node['current'] ? {} : { noOpenApp: false }) };
        case 'function': return functionFields(node, words);
        case 'library': {
            // What it holds, which the board leaves out when the app does not place it
            const functions = nodes.filter((each) => each.parent === node.id && each.kind === 'function').map((each) => each.label);
            return { title: node.label, ...notes(T('views.libraryNote'), strings(node['screens']).join(', ')), ...linked(T('views.kind.function'), functions) };
        }
        default: return { title: node.label, ...notes(kind + (note ? ` · ${note}` : ''), text(node['address'])) };
    }
}

/** The fields of the namespaces, from the fields shown over the blank, with the notes and the buttons' rows shown when one is */
export function sideNamespaces(fields: Fields): Record<string, Record_> {
    const all: Record_ = Object.assign({}, ...Object.values(SIDE_RECORDS), fields);
    all['noNotes'] = Boolean(all['noNote'] && all['noDetail'] && all['noPath']);
    all['noActions'] = ACTION_FLAGS.every((flag) => all[flag]);
    return Object.fromEntries(Object.entries(SIDE_RECORDS).map(([namespace, blank]) => [namespace, Object.fromEntries(Object.keys(blank).map((name) => [name, all[name]]))]));
}

/**
 * What the side panel shows, by namespace (`part`, `links`, `form`, `unit`, `code`, `dataset`, `model`, `connection`):
 * the node of Statenet's tree open, or added to, with the part or state read for it (`part`, `state`), what a try of an
 * endpoint answered (`tried`) and the form as the person last chose in it (`chose`: `{ form, at }`, kept while newer
 * than the side's open); or the logic unit open (`unit`, sideUnit's state). Before its read only the title shows
 */
export function sideShow(open: unknown, graph: unknown, part: unknown, state: unknown, tried: unknown, chose: unknown, unit: unknown, words: Words): Record<string, Record_> {
    const opened = openedOf(open);
    if (opened.from === 'logic') return sideNamespaces(unitFields(unit));
    if (opened.from !== 'net') return sideNamespaces({});
    const nodes = graphNodes(graph);
    const node = nodes.find((each) => each.id === opened.id);
    if (!node) return sideNamespaces({});
    const read = partRead(part, partOf(nodes, node, opened.go));
    const choseNow = isRecord(chose) && stamp(chose['at']) > opened.at && isRecord(chose['form']) ? chose['form'] : undefined;
    const stateNow = isRecord(state) && text(state['path']) === stateOf(node, opened.go) ? state : undefined;
    const fields = opened.go === 'add' ? addFields(node, nodes, graph, read, words, choseNow) : openFields(node, nodes, read, stateNow, tried, words, choseNow);
    return sideNamespaces(fields ?? { title: node.label });
}

/** The fields of a logic unit open: sideUnit's state as the panel shows it (sideUnit.ts draws its lines) */
function unitFields(unit: unknown): Fields {
    const state = isRecord(unit) ? unit : {};
    return isRecord(state['drawn']) ? { ...state['drawn'] } : {};
}

/** What a button asked for, with what the side held when it was pressed */
interface Act {
    readonly name: string;
    readonly arg: string;
    readonly at: number;
    readonly app: string;
    readonly open: Opened;
    readonly nodes: GraphNode[];
    readonly graph: unknown;
    readonly part: Record_ | undefined;
    readonly state: Record_ | undefined;
    readonly form: Record_;
    readonly code: string;
    readonly records: Record_[];
    readonly fields: Record_[];
    readonly baseUrl: string;
    readonly secret: string;
}
function actOf(act: unknown): Act | undefined {
    if (!isRecord(act) || text(act['name']) === '') return undefined;
    const open = openedOf(act['open']);
    const nodes = graphNodes(act['graph']);
    const node = nodes.find((each) => each.id === open.id);
    return {
        name: text(act['name']),
        arg: text(act['arg']),
        at: stamp(act['at']),
        app: text(act['app']),
        open,
        nodes,
        graph: act['graph'],
        part: node ? partRead(act['part'], partOf(nodes, node, open.go)) : undefined,
        state: isRecord(act['state']) ? act['state'] : undefined,
        form: isRecord(act['form']) ? act['form'] : {},
        code: text(act['code']),
        records: Array.isArray(act['records']) ? act['records'].filter(isRecord) : [],
        fields: Array.isArray(act['fields']) ? act['fields'].filter(isRecord) : [],
        baseUrl: text(act['baseUrl']),
        secret: text(act['secret'])
    };
}

/** What a button press asks for: a write of the app, of a part, of the screens or a new app; a question first; somewhere to go; a note */
export interface SideAsked {
    appWrite: Record_ | null;
    partWrite: Record_ | null;
    screenWrite: Record_ | null;
    newApp: Record_ | null;
    ask: Record_ | null;
    go: Record_ | null;
    note: Record_ | null;
    after: Record_ | null;
}

/** A record's values as typed: a string field keeps its text, any other reads as JSON when it can */
function recordValue(rows: unknown): Record_ {
    const value: Record_ = {};
    for (const row of Array.isArray(rows) ? rows.filter(isRecord) : []) {
        const typedText = row['value'];
        if (typeof typedText === 'string' && typedText.trim() !== '') value[text(row['label'])] = row['type'] === 'string' ? typedText : typed(typedText);
    }
    return value;
}
function authFields(auth: Record_): Record_ {
    const fields: Record_ = {};
    for (const key of ['tokenUrl', 'clientId', 'scope', 'authorizeUrl']) if (typeof auth[key] === 'string') fields[key] = auth[key];
    if (auth['kind'] === 'key') Object.assign(fields, { keyIn: auth['in'], keyName: auth['name'], keyPrefix: text(auth['prefix']) });
    return fields;
}

/**
 * What a button of the side asks for (`act`: its name and argument, with what the side held when it was pressed, so a
 * read again after does not make it again), each null when it asks none of it:
 * - `appWrite`: a change of the app at its revision (`POST views/<what>`: a + that puts a part to use, a theme taken in
 *   or out); `partWrite`: a change of a part at its own revision (a dataset's records, a model's fields, a module's
 *   unit, the running state, a connection); `screenWrite`: a screen added (`POST screens`); `newApp`: an app made (`POST /new`)
 * - `ask`: the question a removal asks first (`{ question, at }`), until `confirmed` is the act's stamp
 * - `go`: somewhere the editor goes (a screen, the Theme or Logic view, another app, the connections page)
 * - `note`: why nothing is sent (`{ text, at }`)
 * - `after`: what the side does once the write is answered: close (`close`), read the part again (`reopen`), open what
 *   it made (`open` with its id), the connection's answer (`connection`) or the new app (`app`)
 */
export function sideAct(act: unknown, confirmed: unknown, words: Words): SideAsked {
    const asked: SideAsked = { appWrite: null, partWrite: null, screenWrite: null, newApp: null, ask: null, go: null, note: null, after: null };
    const a = actOf(act);
    if (!a) return asked;
    const T = (key: string): string => say(words, key);
    const at = a.at;
    const sure = stamp(confirmed) === at;
    const question = (words_: string): SideAsked => ({ ...asked, ask: { question: words_, at } });
    const note = (words_: string): SideAsked => ({ ...asked, note: { text: words_, at } });
    const go = (to: string, more: Record_ = {}): SideAsked => ({ ...asked, go: { to, ...more, at } });
    const app = (what: string, body: Record_, after: Record_ = { go: 'close' }): SideAsked => ({ ...asked, appWrite: { app: a.app, what, ...body, at }, after: { ...after, at } });
    const partWrite = (what: string, body: Record_, after: Record_ = { go: 'reopen' }): SideAsked => ({ ...asked, partWrite: { app: a.app, what, ...body, at }, after: { ...after, at } });
    const node = a.nodes.find((each) => each.id === a.open.id);
    if (!node) return asked;
    const name = nameOf(node);
    const part = a.part;
    const form = a.form;
    const trimmed = (key: string): string => text(form[key]).trim();
    const codeValue = (): { value: unknown } | undefined => {
        try {
            return { value: JSON.parse(a.code) as unknown };
        } catch {
            return undefined;
        }
    };
    const adding = a.open.go === 'add' ? text(node['add']) : '';
    switch (a.name) {
        case 'openApp': return node['appId'] === undefined ? asked : go('app', { id: text(node['appId']) });
        case 'openLogic': return go('logic');
        case 'openConnections': return go('connections');
        case 'editTheme': return go('theme', { name });
        case 'makeDefault': return app('theme', { action: 'default', theme: name });
        case 'removeTheme': return sure ? app('theme', { action: 'remove', theme: name }) : question(fill(T('views.removeThemeConfirm'), { name }));
        case 'use': {
            if (node.kind === 'theme') return app('theme', { action: 'add', theme: name });
            if (node.kind === 'module') return app('add', { part: 'useModule', name: node.label });
            if (node.kind === 'dataset') return app('add', { part: 'binding', dataset: name });
            return asked;
        }
        case 'link': {
            const index = Number(a.arg.slice(1));
            if (node.kind === 'library') {
                const fn = a.nodes.filter((each) => each.parent === node.id && each.kind === 'function')[index];
                return fn ? go('node', { id: fn.id }) : asked;
            }
            const screen = strings(node['screens'])[index];
            return screen === undefined ? asked : go('screen', { name: screen });
        }
        case 'save': {
            const code = codeValue();
            if (code === undefined) return note(T('views.notJson'));
            if (node.kind === 'unit' && part) return partWrite('logic', { module: text(part['name']), unit: `${text(node['note'])}.${node.label}`, revision: part['revision'], value: code.value as never }, { go: 'stay' });
            if (a.state) return partWrite('state', { path: text(a.state['path']), value: code.value as never }, { go: 'stay' });
            return asked;
        }
        case 'delete': {
            if (node.kind !== 'unit' || !part) return asked;
            const unit = `${text(node['note'])}.${node.label}`;
            if (!sure) return question(fill(T('views.removeUnitAsk'), { unit }));
            return partWrite('logic', { module: text(part['name']), unit, revision: part['revision'], remove: true }, { go: 'close' });
        }
        case 'cell': {
            if (!part) return asked;
            const row = a.records.find((each) => each['id'] === a.arg);
            const records = isRecord(part['records']) ? part['records'] : {};
            if (!row) return asked;
            const key = text(row['key']);
            const field = text(row['field']);
            const was = shown(isRecord(records[key]) ? (records[key] as Record_)[field] : undefined);
            if (text(row['value']) === was) return asked;
            return partWrite('data', { dataset: text(part['name']), revision: part['revision'], operations: [{ op: 'set', path: `${key}.${field}`, value: typed(text(row['value'])) }] });
        }
        case 'removeRecord': {
            if (!part) return asked;
            const records = isRecord(part['records']) ? part['records'] : {};
            const declared = (isRecord(part['fields']) ? part['fields'] : {}) as Readonly<Record<string, { readonly type?: unknown } | undefined>>;
            if (!sure) return question(fill(T('views.removeRecordAsk'), { key: recordLabel(a.arg, records[a.arg], declared) }));
            return partWrite('data', { dataset: text(part['name']), revision: part['revision'], operations: [{ op: 'remove', path: a.arg }] });
        }
        case 'fieldType': case 'fieldRequired': {
            if (!part) return asked;
            const row = a.fields.find((each) => each['name'] === a.arg);
            const declared = isRecord(part['fields']) ? part['fields'] : {};
            const was = isRecord(declared[a.arg]) ? (declared[a.arg] as Record_) : undefined;
            if (!row || was === undefined) return asked;
            const type = text(row['type']) || 'any';
            const required = row['required'] === true;
            // A row drawn reports the type and switch it holds: that is no change and writes nothing
            if (type === (text(was['type']) || 'any') && required === (was['required'] === true)) return asked;
            // A set writes the whole declaration: all of it while the type is the one read, else only what holds for any type
            const kept: Record_ = type === was['type'] ? { ...was } : Object.fromEntries(['label', 'description', 'sensitive'].filter((key) => Object.hasOwn(was, key)).map((key) => [key, was[key]]));
            delete kept['required'];
            return partWrite('data', { model: text(part['name']), revision: part['revision'], operations: [{ op: 'set', field: a.arg, ...kept, type, ...(required ? { required: true } : {}) }] });
        }
        case 'removeField': {
            if (!part) return asked;
            if (!sure) return question(fill(T('views.removeFieldAsk'), { field: a.arg, model: text(part['name']) }));
            return partWrite('data', { model: text(part['name']), revision: part['revision'], operations: [{ op: 'remove', field: a.arg }] });
        }
        case 'saveUrl': case 'keep': case 'connect': case 'try': case 'removeEndpoint': {
            if (!part) return asked;
            const auth = isRecord(part['auth']) ? part['auth'] : {};
            const connection = (fields: Record_): SideAsked => partWrite('connections', { id: part['id'] as never, ...fields }, { go: 'connection' });
            if (a.name === 'saveUrl') return connection({ do: 'update', baseUrl: a.baseUrl, kind: auth['kind'], ...authFields(auth) });
            if (a.name === 'keep') return connection({ do: 'secret', field: auth['kind'] === 'key' ? 'key' : 'clientSecret', value: a.secret });
            if (a.name === 'connect') return connection({ do: 'connect' });
            if (a.name === 'try') return connection({ do: 'try', endpoint: a.arg, params: '' });
            if (!sure) return question(fill(T('views.removeEndpointAsk'), { name: a.arg }));
            return connection({ do: 'removeEndpoint', endpoint: a.arg });
        }
        case 'submit': {
            switch (adding) {
                case 'app': return { ...asked, newApp: { name: trimmed('name'), at }, after: { go: 'app', at } };
                case 'screen': return { ...asked, screenWrite: { app: a.app, action: 'add', name: trimmed('name'), at }, after: { go: 'close', at } };
                case 'binding': return app('add', { part: 'binding', dataset: text(form['choice']), binding: trimmed('second') });
                case 'theme': return app('theme', { action: 'create', theme: trimmed('name'), preset: text(form['choice']) });
                case 'dataset': return app('add', { part: 'dataset', name: trimmed('name'), model: text(form['choice']), record: recordValue(form['record']) });
                case 'model': {
                    if (trimmed('second') === '') return note(T('views.fieldNameNeeded'));
                    return partWrite('add', { part: 'model', name: trimmed('name'), field: trimmed('second'), type: text(form['choice']) }, { go: 'close' });
                }
                case 'module': return app('add', { part: 'module', name: trimmed('name'), need: text(form['choice']) });
                case 'unit': {
                    if (!part) return asked;
                    const code = codeValue();
                    if (code === undefined) return note(T('views.notJson'));
                    const unit = `${text(form['choice'])}.${trimmed('second')}`;
                    return partWrite('logic', { module: name, unit, revision: part['revision'], value: code.value as never }, { go: 'open', id: `${node.id}.${unit}` });
                }
                default: break;
            }
            if (!part) return asked;
            if (node.kind === 'connection' || node.kind === 'endpoint') {
                return partWrite('connections', { id: part['id'] as never, do: 'endpoint', name: trimmed('name'), method: text(form['choice']), path: trimmed('second') }, { go: 'connection' });
            }
            if (part['kind'] === 'models') {
                if (trimmed('second') === '') return note(T('views.fieldNameNeeded'));
                return partWrite('data', { model: text(part['name']), revision: part['revision'], operations: [{ op: 'set', field: trimmed('second'), type: text(form['choice']) }] });
            }
            if (part['kind'] === 'data') {
                const value = recordValue(form['record']);
                if (Object.keys(value).length === 0) return note(T('views.recordEmpty'));
                return partWrite('data', { dataset: text(part['name']), revision: part['revision'], operations: [{ op: 'add', value }] });
            }
            return asked;
        }
        default: return asked;
    }
}

/** Where a request stands: its state ('', loading, ready or error) */
const stateNow = (status: unknown): string => (isRecord(status) ? text(status['state']) : '');

/** A write refused, in the person's words: changed elsewhere for a conflict, a theme's name taken, else the first error's message or the route's */
export function sideRefused(error: unknown, words: Words): string {
    const failure = isRecord(error) ? error : {};
    if (failure['status'] === 409) return say(words, 'views.changedElsewhere');
    if (typeof failure['status'] !== 'number') return say(words, 'views.unreachable');
    const body = isRecord(failure['value']) ? failure['value'] : {};
    if (body['reason'] === 'themeTaken') return fill(say(words, 'views.themeTaken'), { name: text(body['name']) });
    const errors = Array.isArray(body['errors']) ? body['errors'].filter(isRecord) : [];
    const first = errors.find((each) => each['severity'] !== 'warning') ?? errors[0];
    return text(first?.['message']) || text(body['message']) || say(words, 'views.refused');
}

/**
 * The line the side says, from the last thing that happened (`event`, a rule's: a write under way, answered or
 * refused, a read refused, `{ state, error, at }`) or a note of a button (`note`, `{ text, at }`): `status` in the
 * line at the top, a refusal in the alert under it
 */
export function sideSaid(event: unknown, note: unknown, words: Words): { status: string; noStatus: boolean; refusal: string; noRefusal: boolean; refusalOpen: boolean } {
    const said = (status: string, refusal: string): { status: string; noStatus: boolean; refusal: string; noRefusal: boolean; refusalOpen: boolean } => ({ status, noStatus: status === '', refusal, noRefusal: refusal === '', refusalOpen: refusal !== '' });
    const happened = isRecord(event) ? event : {};
    const noted = isRecord(note) ? note : {};
    if (text(noted['text']) !== '' && stamp(noted['at']) >= stamp(happened['at'])) return said('', text(noted['text']));
    switch (stateNow(happened)) {
        case 'loading': return said(say(words, 'views.saving'), '');
        case 'ready': return said(say(words, 'views.saved'), '');
        case 'error': return said('', sideRefused(happened['error'], words));
        default: return said('', '');
    }
}

/** The part a node made adds to those made this visit (`made`), so Statenet draws it though the app does not use it yet */
export function sideMade(made: unknown, done: unknown): { next: string[] } {
    const list = strings(made);
    const value = isRecord(done) && isRecord(done['value']) ? done['value'] : {};
    const path = text(value['path']);
    return { next: path === '' || list.includes(path) ? list : [...list, path] };
}
