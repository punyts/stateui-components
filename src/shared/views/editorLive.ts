/*
 * The live app as the editor's own logic (docs/design/editor-all-stateui.md, 6p): the page's host hands the editor each
 * document the live app shows (`message.live`: the document, its revision and part revision, the app's language and
 * the one shown, the screen), and follows a node's values and the app's data for it (`message.liveNode`,
 * `message.liveData`). From them the editor lists the screens, holds the app's revision, says the language the board
 * shows, draws the Data tab's links and asks the Logic view's side for a unit with the app's scope
 */
import { appScope, libraryOf, readScreens, readState } from '@punyts/stateui-app/document';
import type { EditorLibrary, EditorSource, Library } from '@punyts/stateui-app/document';

type Record_ = Record<string, unknown>;

const isRecord = (value: unknown): value is Record_ => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const fill = (template: string, values: Record<string, string>): string => template.replace(/\{(\w+)\}/g, (whole, name: string) => values[name] ?? whole);

/** What the host says the live app shows (`message.live`) */
export interface LiveShownApp {
    readonly document: Record_;
    readonly revision: number;
    readonly part?: number;
    readonly base: string;
    readonly locale?: string;
    readonly screen: string | null;
}

/** The live app of a `message.live`, or undefined when it is not one */
export function liveOf(value: unknown): LiveShownApp | undefined {
    if (!isRecord(value) || !isRecord(value['document']) || typeof value['revision'] !== 'number') return undefined;
    return {
        document: value['document'],
        revision: value['revision'],
        ...(typeof value['part'] === 'number' && { part: value['part'] }),
        base: text(value['base']) || 'en',
        ...(text(value['locale']) !== '' && { locale: text(value['locale']) }),
        screen: text(value['screen']) || null
    };
}

/** The editor's words for the live app (`frameWords`) */
export interface LiveWords {
    readonly shownIn?: string;
    readonly backToDefault?: string;
    readonly value?: string;
    readonly readBy?: string;
    readonly writtenBy?: string;
    readonly nothing?: string;
    readonly andMore?: string;
}

/** A language's name in the editor's language, else its code */
function languageName(code: string, language: string): string {
    try {
        return new Intl.DisplayNames([language || 'en'], { type: 'language' }).of(code) ?? code;
    } catch {
        return code;
    }
}

/** What the editor shows of the live app */
export interface LiveShown {
    /** The app part's revision the document shown was assembled from, which the writes send; null before one */
    readonly revision: number | null;
    /** The screens of the document shown and the one it starts on, at its part revision: the board's list */
    readonly list: { readonly revision: number; readonly start: string | null; readonly screens: readonly unknown[] } | null;
    /** The language the board shows the app in when it is not the app's own; '' when it is */
    readonly boardLocale: string;
    readonly noShownIn: boolean;
    readonly shownIn: string;
    readonly backToDefault: string;
    /** The languages the properties section draws translations in besides the app's */
    readonly languages: { readonly held: readonly string[]; readonly shown: string | null };
    /** The part selected is on a screen the live app no longer shows: the selection lets it go */
    readonly letGo: boolean;
}

/**
 * What the editor shows of the live app from what the host said it shows (`live`): the board's list of screens, the
 * line saying the language the board shows the app in (none in another view than Screens, `appView`), the languages
 * the properties section translates into (`held`, the Locale view's unsaved ones, and the board's), and whether the
 * part selected is on another screen than the one shown
 */
export function liveShown(sources: { live?: unknown; appView?: unknown; held?: unknown; selected?: unknown; language?: unknown; words?: unknown }): LiveShown {
    const live = liveOf(sources.live);
    const words = (isRecord(sources.words) ? sources.words : {}) as LiveWords;
    const shown = live?.locale ?? null;
    const language = text(sources.language);
    const held = Array.isArray(sources.held) ? sources.held.filter((code): code is string => typeof code === 'string') : [];
    const selected = text(sources.selected);
    const on = /^\$\.screens\.([^.]+)/.exec(selected)?.[1];
    return {
        revision: live?.part ?? null,
        list: live === undefined ? null : readScreens(live.document as never, live.part ?? live.revision),
        boardLocale: shown ?? '',
        noShownIn: shown === null || sources.appView === true,
        shownIn: shown === null ? '' : fill(text(words.shownIn), { language: languageName(shown, language) }),
        backToDefault: shown === null ? '' : fill(text(words.backToDefault), { language: languageName(live?.base ?? 'en', language) }),
        languages: { held, shown },
        letGo: on !== undefined && live !== undefined && live.screen !== null && on !== live.screen
    };
}

/**
 * What the editor follows of the running app (the `live` effect's `follow`): the values the selected part's events
 * write (its component's `writtenOn` properties), shown in the Events tab, and the app's data while the Data tab shows
 */
export function liveFollow(sources: { selected?: unknown; info?: unknown; tab?: unknown }): { ask: Record_ } {
    const path = text(sources.selected);
    const info = isRecord(sources.info) && sources.info['path'] === path ? sources.info : undefined;
    const component = info !== undefined && isRecord(info['component']) ? info['component'] : {};
    const properties = isRecord(component['properties']) ? component['properties'] : {};
    const names = Object.keys(properties).filter((name) => {
        const property = properties[name];
        return isRecord(property) && Array.isArray(property['writtenOn']);
    });
    const data = sources.tab === 'data' && path !== '';
    if (path === '' || (names.length === 0 && !data)) return { ask: { follow: null } };
    return { ask: { follow: { ...(names.length > 0 && { path, names }), ...(data && { data: true }) } } };
}

/** The values of the selected part as the running app holds them (`message.liveNode`), for the Events tab */
export function liveNodeShown(sources: { node?: unknown; selected?: unknown }): { state: Record_ } {
    const node = isRecord(sources.node) ? sources.node : undefined;
    return { state: node !== undefined && node['path'] === sources.selected && isRecord(node['values']) ? node['values'] : {} };
}

const libraries = new WeakMap<object, Library>();
/** The library made ready once for each library read */
function libraryFor(raw: unknown): Library | undefined {
    if (!isRecord(raw)) return undefined;
    let library = libraries.get(raw);
    if (library === undefined) {
        library = libraryOf(raw as unknown as EditorLibrary);
        libraries.set(raw, library);
    }
    return library;
}

/** True when a path a unit or binding names (`*` and `{param}` match any step) and a path of the data meet */
function related(pattern: string, path: string): boolean {
    const a = pattern.split('.');
    const b = path.split('.');
    for (let index = 0; index < Math.min(a.length, b.length); index++) {
        if (a[index] === '*' || /^\{.*\}$/.test(a[index] ?? '')) continue;
        if (a[index] !== b[index]) return false;
    }
    return true;
}

function valueAt(data: unknown, path: string): unknown {
    let value: unknown = { data };
    for (const step of path.slice(2).split('.')) value = isRecord(value) ? value[step] : undefined;
    return value;
}

const lastKey = (path: string): string => path.slice(path.lastIndexOf('.') + 1);
const clip = (value: string, size: number): string => (value.length > size ? `${value.slice(0, size - 1)}…` : value);

/**
 * The Data tab's lines for the selected part: each property linked to a path of `$.data`, with the path's value as the
 * running app holds it (`message.liveData`), the logic that reads it and the parts and logic that write it; none
 * while nothing is selected or the data is not followed
 */
export function livePartData(sources: { live?: unknown; data?: unknown; library?: unknown; selected?: unknown; words?: unknown }): { rows: Record_ } {
    const live = liveOf(sources.live);
    const library = libraryFor(sources.library);
    const selected = text(sources.selected);
    const followed = isRecord(sources.data) ? sources.data : undefined;
    if (live === undefined || library === undefined || selected === '' || followed === undefined) return { rows: {} };
    const words = (isRecord(sources.words) ? sources.words : {}) as LiveWords;
    const state = readState(live.document as never, followed['data'], library);
    const nothing = text(words.nothing);
    const names = (list: readonly string[]): string => (list.length === 0 ? nothing : list.length > 8 ? fill(text(words.andMore), { list: list.slice(0, 8).join(', '), count: String(list.length - 8) }) : list.join(', '));
    const preview = (value: unknown): string => clip(value === undefined ? nothing : JSON.stringify(value), 48);
    const rows: Record_ = {};
    state.bindings
        .filter((binding) => binding.node === selected)
        .forEach((binding, index) => {
            const path = binding.path;
            const readBy = state.logic.filter((unit) => unit.reads.some((read) => related(read, path))).map((unit) => `${unit.kind} ${unit.name}`);
            // A link is two way: a part whose component writes the linked property (a field's value) writes the path too
            const writtenBy = [
                ...state.bindings.filter((other) => other.writes && related(other.path, path)).map((other) => `${lastKey(other.node)}.${other.property}`),
                ...state.logic.filter((unit) => unit.writes.some((write) => related(write, path))).map((unit) => `${unit.kind} ${unit.name}`)
            ];
            const note = [fill(text(words.value), { value: preview(valueAt(state.data, path)) }), fill(text(words.readBy), { names: names(readBy) }), fill(text(words.writtenBy), { names: names(writtenBy) })].join(' · ');
            rows[`l${index}`] = { id: `l${index}`, line: `${binding.property.replace(/^_/, '')} ← ${path}`, note };
        });
    return { rows };
}

/**
 * The unit the Logic view's side is asked to open (`asking`: from the Logic view, the inspector or the X-ray, each
 * stamped `at`), with what a unit may name across the app (`appScope`) once the app's source asked with it and the
 * library are read; null until then. A source or library that failed gives an empty scope: the forms still take a
 * typed path
 */
export function liveUnitAsk(sources: { asking?: unknown; live?: unknown; source?: unknown; sourceStatus?: unknown; library?: unknown; libraryStatus?: unknown }): { asked: Record_ | null } {
    const asking = isRecord(sources.asking) ? sources.asking : undefined;
    if (asking === undefined || typeof asking['at'] !== 'number' || asking['at'] <= 0 || text(asking['go']) === '') return { asked: null };
    const state = (status: unknown): string => (isRecord(status) ? text(status['state']) : '');
    const settled = (status: unknown): boolean => state(status) === 'ready' || state(status) === 'error';
    if (!settled(sources.sourceStatus) || !settled(sources.libraryStatus)) return { asked: null };
    const live = liveOf(sources.live);
    const library = state(sources.libraryStatus) === 'ready' ? libraryFor(sources.library) : undefined;
    const source = state(sources.sourceStatus) === 'ready' && isRecord(sources.source) ? (sources.source as unknown as EditorSource) : undefined;
    let scope: unknown = {};
    if (live !== undefined && library !== undefined && source !== undefined) {
        try {
            scope = appScope(live.document as never, { ...source, revision: live.part ?? source.revision }, library);
        } catch {
            scope = {};
        }
    }
    return { asked: { go: text(asking['go']), unit: text(asking['unit']), group: text(asking['group']), name: text(asking['name']), scope, at: asking['at'] } };
}
