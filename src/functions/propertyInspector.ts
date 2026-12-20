import { EVENTS_WORDS, PROPERTIES_WORDS, dataView, dataWrite, eventsView, eventsWrite, layoutView, layoutWrite, nameView, nameWrite, propertiesView, propertiesWrite } from '@punyts/stateui-app/document';
import type { NodeRead, Scope, SectionProblem, SectionWrite } from '@punyts/stateui-app/document';
import type { FunctionEntry, JsonValue, LogicComputeFunction } from '@punyts/stateui-app/core';
import type { ComponentFunctions } from './types.js';

const OBJECT = { type: 'object' } as const;
const ANY = {} as const;

/**
 * One section of the inspector as a compute: from the node's `info` (`nodeInfo`) and `scope` (`nodeScope`) it makes
 * what the section shows, each field of its view an output of its own (`outputs`), which the section's nodes take
 * as their own state; and from what the person did (`intent`) the section's `write`: a node write with the
 * operations that take it back, or the problem that keeps it from being made (null with no intent). A section that
 * holds something while the person works reads it as `held`, which its writes hand back to be kept
 */
interface Section {
    readonly id: string;
    readonly name: string;
    readonly summary: string;
    /** The fields of the view, each an output */
    readonly outputs: readonly string[];
    /** The texts its composition gives it, each an input by name */
    readonly words: readonly string[];
    /** What else it reads, each an input by name, given to view and write as it is */
    readonly more?: readonly string[];
    /** What it shows; `words` are the texts its composition gives it (a choice of Nothing), by name */
    readonly view: (info: NodeRead | null, scope: Scope | null, words: Readonly<Record<string, string>>, held: unknown, more: Readonly<Record<string, unknown>>) => object;
    readonly write: (info: NodeRead | null, scope: Scope | null, intent: unknown, held: unknown, words: Readonly<Record<string, string>>, more: Readonly<Record<string, unknown>>) => SectionWrite | SectionProblem | null;
}

const SECTIONS: readonly Section[] = [
    {
        id: 'b6f1c2a4-3e5d-4b8a-9f71-2d0c6e8a5b13',
        name: 'nameSection',
        summary: "Reads a node's name and the places that name it, and makes the node write of a new name typed for it (intent: the name)",
        outputs: ['values', 'places', 'named', 'unnamed', 'used', 'notUsed', 'fixed', 'notFixed', 'renamable'],
        words: [],
        view: (info, scope) => nameView(info, scope),
        write: (info, scope, intent) => nameWrite(info, scope, intent)
    },
    {
        id: '2352b3be-1200-42e8-977c-8ef1fb55ff50',
        name: 'dataSection',
        summary: "Reads what a list or a table shows (a dataset of the app, a row's field, the columns) and makes the node write of a choice made in it (intent: { shows }, { row }, { column, on }, { title, value }, { edit: 'row' } or { open: 'statenet' })",
        outputs: ['hidden', 'noneHidden', 'showsOptions', 'showsValue', 'rowsHidden', 'rowPartsHidden', 'rowShowsHidden', 'rowOptions', 'rowValue', 'misfitHidden', 'misfitValues', 'rowEditHidden', 'columnsHidden', 'columns', 'moreColumns', 'moreHidden', 'moreValues'],
        words: ['nothing'],
        view: (info, scope, words) => dataView(info, scope, words),
        write: (info, scope, intent) => dataWrite(info, scope, intent)
    },
    {
        id: '7c4e9a21-5b3f-4d68-8e0a-1f6b2c9d4e57',
        name: 'layoutSection',
        summary: "Reads the type a node lays its parts out with, that type's settings and the fields its parent's layout places it by, and makes the node write of a change made to them (intent: { type }, { setting, value } or { place, value })",
        outputs: ['layoutHidden', 'typeOptions', 'typeValue', 'settings', 'placeHidden', 'places'],
        words: ['notSet'],
        view: (info, _scope, words) => layoutView(info, words),
        write: (info, _scope, intent) => layoutWrite(info, intent)
    },
    {
        id: '93225d44-8ef3-451d-b271-7dfa97959b9d',
        name: 'eventsSection',
        summary: "Reads what the events of a node do (each a list of actions as sentences, the logic units its state triggers, Save a record) and makes the write of a change made to them, with what the section holds while the person works (intent: { pick, event, n, value }, { up, event, n }, { remove, event, n }, { add, kind }, { open }, { save, … }, { editSave }, { openUnit }, { removeUnits, sure })",
        outputs: ['eventsHidden', 'lines', 'moreHidden', 'moreOptions', 'saveHidden', 'noDataHidden', 'intoHidden', 'intoOptions', 'intoValue', 'formHidden', 'formChecked', 'sources', 'guard', 'guardHidden', 'clearChecked', 'thenOptions', 'thenValue', 'names', 'applyDisabled'],
        words: EVENTS_WORDS,
        view: (info, scope, words, held) => eventsView(info, scope, held, words),
        write: (info, scope, intent, held) => eventsWrite(info, scope, intent, held)
    },
    {
        id: 'e3a1f6c2-8d4b-4f0e-9a57-6b2c1d8e4f93',
        name: 'propertiesSection',
        summary: "Reads a node's properties for the property inspector (shapes, values, choices) with, in place of a field, what a linked property reads, the rule that computes it, the Link chooser and a text's translations, and makes the write of a change made to them (intent: { link }, { cancel }, { from, value }, { field, value }, { apply, value }, { unlink }, { remove }, { removeSure }, { keep }, { logic }, { openData }, { own, value } or { translate, code, value }; in place of value, typed names the key of typed, the texts its fields typed)",
        outputs: ['hidden', 'shapes', 'groups', 'values', 'hide', 'choices', 'replace', 'linksHidden', 'links', 'linkOptions', 'linkChosen'],
        words: PROPERTIES_WORDS,
        more: ['languages', 'typed'],
        view: (info, scope, words, held, more) => propertiesView(info, scope, held, more['languages'], words),
        write: (info, scope, intent, held, words, more) => propertiesWrite(info, scope, intent, held, words, more['typed'])
    }
];

const asRecord = <T>(value: unknown): T | null => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as T) : null);

function entryOf(section: Section): FunctionEntry {
    return {
        id: section.id,
        path: `$.components.propertyInspector.functions.${section.name}`,
        kind: 'compute',
        runs: ['browser'],
        summary: section.summary,
        inputs: { type: 'object', properties: { info: OBJECT, scope: OBJECT, intent: ANY, held: ANY, ...Object.fromEntries([...section.words, ...(section.more ?? [])].map((word) => [word, ANY])) } },
        outputs: { type: 'object', properties: { ...Object.fromEntries(section.outputs.map((output) => [output, ANY])), write: ANY } }
    };
}

function codeOf(section: Section): LogicComputeFunction {
    return (inputs) => {
        const info = asRecord<NodeRead>(inputs['info']);
        const scope = asRecord<Scope>(inputs['scope']);
        const intent = inputs['intent'];
        const held = inputs['held'];
        const words: Record<string, string> = Object.fromEntries(section.words.filter((word) => typeof inputs[word] === 'string').map((word) => [word, inputs[word] as string]));
        const more: Record<string, unknown> = Object.fromEntries((section.more ?? []).map((name) => [name, inputs[name]]));
        const view = asRecord<Record<string, JsonValue>>(section.view(info, scope, words, held, more)) ?? {};
        return {
            ...Object.fromEntries(section.outputs.map((output) => [output, view[output] ?? null])),
            write: (intent === undefined || intent === null ? null : (section.write(info, scope, intent, held, words, more) ?? null)) as JsonValue
        };
    };
}

/** The last step of a stack of a document write history (`LogicRevision.history`), as the words show it, or undefined */
function lastStep(stack: unknown): string | undefined {
    if (!Array.isArray(stack) || stack.length === 0) return undefined;
    const step = asRecord<Record<string, unknown>>(stack[stack.length - 1]);
    return step === null ? undefined : typeof step['what'] === 'string' ? step['what'] : '';
}

const HISTORY_VIEW_ID = '5d0b8e2f-4a7c-4e19-b36d-8f2a1c7e9b40';

/**
 * Undo and Redo of a document write history: each button's title, the words (`undo`, `redo`, with `{what}` for the
 * step's own `what`), and whether it hides, while its stack is empty
 */
const historyView: LogicComputeFunction = (inputs) => {
    const history = asRecord<Record<string, unknown>>(inputs['history']);
    const back = lastStep(history?.['undo']);
    const again = lastStep(history?.['redo']);
    const words = (name: string, what: string | undefined): string => (what === undefined || typeof inputs[name] !== 'string' ? '' : (inputs[name] as string).replace('{what}', what));
    return { undoTitle: words('undo', back), redoTitle: words('redo', again), noUndo: back === undefined, noRedo: again === undefined };
};

const HISTORY_ENTRY: FunctionEntry = {
    id: HISTORY_VIEW_ID,
    path: '$.components.propertyInspector.functions.historyView',
    kind: 'compute',
    runs: ['browser'],
    summary: "Reads a document write history's Undo and Redo stacks into each button's title (the words undo and redo, {what} the step's what) and whether it hides",
    inputs: { type: 'object', properties: { history: OBJECT, undo: ANY, redo: ANY } },
    outputs: { type: 'object', properties: { undoTitle: ANY, redoTitle: ANY, noUndo: ANY, noRedo: ANY } }
};

/** `propertyInspector`'s functions: one compute per section of the inspector, each its view and its write, and Undo and Redo's view */
export const FUNCTIONS: ComponentFunctions = {
    entries: [...SECTIONS.map(entryOf), HISTORY_ENTRY],
    code: { ...Object.fromEntries(SECTIONS.map((section) => [section.id, codeOf(section)])), [HISTORY_VIEW_ID]: historyView }
};
