/**
 * The editor views' reads computed in the page (docs/design/editor-all-stateui.md, 6x): the Locale view's texts, the
 * Logic view's and the side panel's units, and the Code pane's parts and one part's code, each from the live app's
 * document (`message.live`), the app's source (`/edit/<id>/source`) and the editor library, which the editor holds and
 * hands its views. Each answers null until what it reads from has come
 */
import { codePart, codeParts, CODE_KINDS, libraryOf, localeInfo, logicInfo } from '@punyts/stateui-app/document';
import type { CodeKind, EditorLibrary, EditorSource, Library } from '@punyts/stateui-app/document';
import { liveOf } from './editorLive.js';

type JsonRecord = Record<string, unknown>;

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

function sourceOf(raw: unknown): EditorSource | undefined {
    if (!isRecord(raw) || typeof raw['revision'] !== 'number' || !isRecord(raw['body']) || !isRecord(raw['parts'])) return undefined;
    return raw as unknown as EditorSource;
}

/** The Locale view's read: the app's texts, each with its translations, at the source's revision */
export function localeRead(live: unknown, source: unknown, library: unknown): { read: JsonRecord | null } {
    const shown = liveOf(live);
    const held = sourceOf(source);
    const ready = libraryFor(library);
    if (shown === undefined || held === undefined || ready === undefined) return { read: null };
    return { read: { revision: held.revision, ...localeInfo(shown.document, held.body, ready.locale) } as JsonRecord };
}

/**
 * The Logic view's and the side panel's read: the units, the screens' handlers and the screens at the source's
 * revision, with what the server says of them (`run`, its `GET views/logic`): each unit's last failure, the
 * connections and the functions
 */
export function logicRead(live: unknown, source: unknown, library: unknown, run: unknown): { read: JsonRecord | null } {
    const shown = liveOf(live);
    const held = sourceOf(source);
    const ready = libraryFor(library);
    if (shown === undefined || held === undefined || ready === undefined) return { read: null };
    const server = isRecord(run) ? run : {};
    const failures = isRecord(server['failures']) ? (server['failures'] as Record<string, string>) : {};
    return {
        read: {
            revision: held.revision,
            ...logicInfo(shown.document, held.body, ready.shapes, failures),
            connections: Array.isArray(server['connections']) ? server['connections'] : [],
            functions: Array.isArray(server['functions']) ? server['functions'] : []
        } as unknown as JsonRecord
    };
}

/**
 * The Code pane's answers: to its list request (`{ app, at }`) the parts, and to its read request
 * (`{ app, kind, name, at, min }`) the part's code, or `failed` when the app has no such part. A part the source holds
 * at a revision below `min` (the one a write answered) is not answered yet: the source is read again as the live app
 * moves on. Each answer carries the request's `at`, which Code mode matches to what it asked
 */
export function codeAnswers(live: unknown, source: unknown, list: unknown, read: unknown): { listed: JsonRecord | null; part: JsonRecord | null } {
    const held = sourceOf(source);
    const shown = liveOf(live);
    const listed = isRecord(list) && held !== undefined ? { at: list['at'] ?? 0, parts: codeParts(held) } : null;
    let part: JsonRecord | null = null;
    if (isRecord(read) && held !== undefined && shown !== undefined) {
        const kind = read['kind'];
        const name = typeof read['name'] === 'string' ? read['name'] : '';
        const answer = CODE_KINDS.includes(kind as CodeKind) ? codePart(shown.document, held, kind as CodeKind, name) : undefined;
        const min = typeof read['min'] === 'number' ? read['min'] : 0;
        if (answer === undefined) part = { at: read['at'] ?? 0, failed: '' };
        else if (answer.revision >= min) part = { at: read['at'] ?? 0, answer: answer as unknown as JsonRecord };
    }
    return { listed: listed as JsonRecord | null, part };
}
