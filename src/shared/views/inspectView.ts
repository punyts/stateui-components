import { libraryOf, nodeInfo, nodeScope } from '@punyts/stateui-app/document';
import type { EditorLibrary, EditorSource, Library } from '@punyts/stateui-app/document';

/**
 * The inspector's selection as the editor's logic (docs/design/editor-all-stateui.md, 6i). `inspectRead` reads the part
 * asked for from what the browser holds: the live app's assembled document, the app's source of the document's part
 * revision (`/edit/<id>/source`) and the editor library (`/assets/editor-library.json`). It answers what the inspector
 * shows of it: the node and what it may name, the breadcrumb to its parent, the heading, the Style tab's tokens and
 * theme, and the mark on the live card. A part the document does not hold is no selection. `inspectCrumb` turns a crumb
 * pressed into the part it selects.
 */

type JsonRecord = Record<string, unknown>;

/** The words of the inspector's selection: the breadcrumb's (the app's, a row's, an empty node's, a cell's with `{column}`) and the heading with none */
export const INSPECT_WORDS = ['app', 'row', 'empty', 'cell', 'pressS'] as const;

/** What the live app shows, as the page hands it to the editor: its assembled document and the part revision it is of */
interface Live {
    readonly document: JsonRecord;
    readonly part?: number;
}

/** A crumb of the breadcrumb, by its key (`c0`, `c1`, …): its words and the part it selects */
interface CrumbItem {
    readonly _label: string;
    readonly path: string;
}

/** What `inspectRead` answers */
export interface InspectShown {
    /** The part selected: the one asked for when the document holds it, else empty */
    readonly selected: string;
    readonly info: JsonRecord | null;
    readonly scope: JsonRecord | null;
    readonly crumbs: Readonly<Record<string, CrumbItem>>;
    readonly noCrumbs: boolean;
    readonly noSelection: boolean;
    readonly hasSelection: boolean;
    readonly heading: string;
    readonly styleTokens: readonly unknown[];
    readonly styleTheme: JsonRecord;
    readonly styleNoteHidden: boolean;
    /** The part outlined on the live card, with its tag (`button · save`) */
    readonly mark: { readonly path: string; readonly tag: string } | null;
}

const isRecord = (value: unknown): value is JsonRecord => typeof value === 'object' && value !== null && !Array.isArray(value);

const libraries = new WeakMap<object, Library>();
/** The library made ready once for each library read */
function libraryFor(raw: unknown): Library | undefined {
    if (!isRecord(raw) || !isRecord(raw['catalog']) || !isRecord(raw['components'])) return undefined;
    let library = libraries.get(raw);
    if (library === undefined) {
        library = libraryOf(raw as unknown as EditorLibrary);
        libraries.set(raw, library);
    }
    return library;
}

function sourceOf(raw: unknown, part: number | undefined): EditorSource | undefined {
    if (!isRecord(raw) || typeof raw['revision'] !== 'number' || !isRecord(raw['body']) || !isRecord(raw['parts'])) return undefined;
    const source = raw as unknown as EditorSource;
    return part === undefined ? source : { ...source, revision: part };
}

function lastKey(path: string): string {
    return path.slice(path.lastIndexOf('.') + 1);
}

/** A step of a path in words: `_textRole` reads "Text role" */
function labelFor(step: string): string {
    const words = step.replace(/^_/, '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
    return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * The breadcrumb of a path: a crumb for the app or the screen, then one for each child by its key, and one for each
 * slot's node in words ("Row", "Empty", "Cell of title"); any other step is named in words. The steps that only lead to a
 * node (children, a table's columns property and the column's key) have none
 */
export function crumbsOf(path: string, words: Readonly<Record<string, string>>): { path: string; label: string }[] {
    const steps = path.slice(2).split('.');
    const list: { path: string; label: string }[] = [];
    let at: string;
    let rest: string[];
    if (steps[0] === 'app') {
        at = '$.app';
        list.push({ path: at, label: words['app'] ?? 'App' });
        rest = steps.slice(1);
    } else {
        at = `$.screens.${steps[1]}`;
        list.push({ path: at, label: `${steps[1]} screen` });
        rest = steps.slice(2);
    }
    let columnsAt = -2;
    rest.forEach((step, index) => {
        at += `.${step}`;
        const before = index > 0 ? rest[index - 1] : '';
        if (step === 'children') return;
        if (before === 'children') {
            list.push({ path: at, label: step });
            return;
        }
        if (columnsAt === index - 1) return;
        if (step === 'columns') {
            columnsAt = index;
            return;
        }
        if (step === 'cell' && columnsAt === index - 2) {
            list.push({ path: at, label: (words['cell'] ?? 'Cell of {column}').split('{column}').join(String(before)) });
            return;
        }
        list.push({ path: at, label: step === 'row' ? (words['row'] ?? 'Row') : step === 'empty' ? (words['empty'] ?? 'Empty') : labelFor(step) });
    });
    return list;
}

/** Nothing selected: the heading says how to select */
function none(words: Readonly<Record<string, string>>): InspectShown {
    return { selected: '', info: null, scope: null, crumbs: {}, noCrumbs: true, noSelection: true, hasSelection: false, heading: words['pressS'] ?? '', styleTokens: [], styleTheme: {}, styleNoteHidden: true, mark: null };
}

/**
 * The part asked for (`asked`, a node path) as the inspector shows it, read from the live app's document, the source and
 * the library. `again` is a stamp that has it read once more as it is (a write refused leaves the part as it was while
 * its fields show what was typed): it goes with the node read, so the sections draw it again
 */
export function inspectRead(asked: unknown, live: unknown, source: unknown, library: unknown, again: unknown, words: Readonly<Record<string, string>>): InspectShown {
    const path = typeof asked === 'string' ? asked : '';
    if (path === '' || !isRecord(live) || !isRecord(live['document'])) return none(words);
    const shown = live as unknown as Live;
    const ready = libraryFor(library);
    const read = sourceOf(source, typeof shown.part === 'number' ? shown.part : undefined);
    if (ready === undefined || read === undefined) return none(words);
    const info = nodeInfo(shown.document, read, ready, path);
    const scope = info === undefined ? undefined : nodeScope(shown.document, read, ready, path);
    if (info === undefined || scope === undefined) return none(words);
    // The trail to the part's parent: the heading below it names the part itself
    const crumbs = crumbsOf(path, words).slice(0, -1);
    const component = info.component;
    const name = String(info.settings['component'] ?? '');
    const summary = isRecord(component) && typeof component['summary'] === 'string' && component['summary'] !== '' ? `. ${component['summary']}` : '';
    const tokens = isRecord(component) && Array.isArray(component['tokens']) ? (component['tokens'] as unknown[]) : [];
    return {
        selected: path,
        info: { ...(info as unknown as JsonRecord), ...(typeof again === 'number' && again > 0 && { again }) },
        scope: scope as unknown as JsonRecord,
        crumbs: Object.fromEntries(crumbs.map((crumb, index) => [`c${index}`, { _label: crumb.label, path: crumb.path }])),
        noCrumbs: crumbs.length === 0,
        noSelection: false,
        hasSelection: true,
        heading: name + summary,
        styleTokens: tokens,
        styleTheme: isRecord(info.settings['theme']) ? (info.settings['theme'] as JsonRecord) : {},
        styleNoteHidden: tokens.length > 0,
        mark: { path, tag: `${name} · ${lastKey(path)}` }
    };
}

/** The part a crumb pressed selects (`pressed`, its key, or the breadcrumb's event with its key), as an ask stamped with when, or null for none */
export function inspectCrumb(pressed: unknown, crumbs: unknown, at: unknown): { path: string; at: number } | null {
    const key = isRecord(pressed) ? (pressed['key'] ?? pressed['value']) : pressed;
    if (typeof key !== 'string' || !isRecord(crumbs)) return null;
    const crumb = crumbs[key];
    return isRecord(crumb) && typeof crumb['path'] === 'string' ? { path: crumb['path'], at: typeof at === 'number' ? at : 0 } : null;
}
