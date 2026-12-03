/** What a piece of JSON text is, for highlighting */
export type JsonTokenKind = 'key' | 'string' | 'number' | 'literal' | 'punct' | 'space' | 'invalid';

export interface JsonToken {
    readonly kind: JsonTokenKind;
    readonly text: string;
}

/** Where a value is in the text: its path (`$`, `$.root.children.hero`, `$.items[2]`), its offsets and its first line (from 0) */
export interface JsonPlace {
    readonly path: string;
    readonly start: number;
    readonly end: number;
    readonly line: number;
}

export interface JsonScan {
    /** The tokens of each line; a line is never empty of tokens unless its text is */
    readonly lines: JsonToken[][];
    /** Every value, in the order it starts */
    readonly places: JsonPlace[];
}

const NUMBER = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
const LITERAL = /true|false|null/y;
const SPACE = /[ \t\r\n]+/y;

/** A key as a path step: `.name` for a plain key, `["…"]` for one with dots, brackets or quotes */
export function pathStep(key: string): string {
    return key !== '' && /^[^.[\]"\s]+$/.test(key) ? `.${key}` : `[${JSON.stringify(key)}]`;
}

interface Frame {
    readonly kind: 'object' | 'array';
    readonly path: string;
    readonly start: number;
    readonly line: number;
    /** The next key (object) or index (array) */
    key: string | undefined;
    index: number;
    /** An object waits for a key, not a value */
    expectsKey: boolean;
}

/**
 * Scans JSON text into highlighted tokens per line and the place of every value. It is forgiving: text that is not
 * JSON is scanned as far as it can be and the rest marked `invalid`, so an editor can highlight while it is typed
 */
export function scanJson(text: string): JsonScan {
    const tokens: { kind: JsonTokenKind; start: number; end: number }[] = [];
    const places: JsonPlace[] = [];
    const stack: Frame[] = [];
    let line = 0;
    let at = 0;
    let rootDone = false;

    const push = (kind: JsonTokenKind, end: number): void => {
        tokens.push({ kind, start: at, end });
        for (let index = at; index < end; index++) if (text.charCodeAt(index) === 10) line++;
        at = end;
    };
    const top = (): Frame | undefined => stack[stack.length - 1];
    /** The path of a value that starts here, or undefined where no value may start */
    const valuePath = (): string | undefined => {
        const frame = top();
        if (frame === undefined) return rootDone ? undefined : '$';
        if (frame.kind === 'array') return `${frame.path}[${frame.index}]`;
        return frame.expectsKey || frame.key === undefined ? undefined : `${frame.path}${pathStep(frame.key)}`;
    };
    const valueDone = (): void => {
        const frame = top();
        if (frame === undefined) rootDone = true;
        else if (frame.kind === 'array') frame.index++;
        else frame.key = undefined;
    };
    const match = (pattern: RegExp): number | undefined => {
        pattern.lastIndex = at;
        return pattern.test(text) ? pattern.lastIndex : undefined;
    };
    const stringEnd = (): number => {
        let index = at + 1;
        while (index < text.length) {
            const char = text[index];
            if (char === '\\') index += 2;
            else if (char === '"') return index + 1;
            else if (char === '\n') return index;
            else index++;
        }
        return text.length;
    };

    while (at < text.length) {
        const char = text[at] as string;
        const space = match(SPACE);
        if (space !== undefined) {
            push('space', space);
            continue;
        }
        const frame = top();
        if (char === '"') {
            const end = stringEnd();
            if (frame?.kind === 'object' && frame.expectsKey) {
                const raw = text.slice(at, end);
                let key: string;
                try {
                    key = JSON.parse(raw) as string;
                } catch {
                    key = raw.slice(1, raw.endsWith('"') ? -1 : undefined);
                }
                frame.key = key;
                push('key', end);
                continue;
            }
            const path = valuePath();
            if (path !== undefined) places.push({ path, start: at, end, line });
            push('string', end);
            if (path !== undefined) valueDone();
            continue;
        }
        if (char === '{' || char === '[') {
            const path = valuePath();
            if (path !== undefined) {
                stack.push({ kind: char === '{' ? 'object' : 'array', path, start: at, line, key: undefined, index: 0, expectsKey: char === '{' });
            }
            push('punct', at + 1);
            continue;
        }
        if (char === '}' || char === ']') {
            const closing = top();
            if (closing !== undefined && closing.kind === (char === '}' ? 'object' : 'array')) {
                stack.pop();
                places.push({ path: closing.path, start: closing.start, end: at + 1, line: closing.line });
                push('punct', at + 1);
                valueDone();
                continue;
            }
            push('invalid', at + 1);
            continue;
        }
        if (char === ':') {
            if (frame?.kind === 'object') frame.expectsKey = false;
            push('punct', at + 1);
            continue;
        }
        if (char === ',') {
            if (frame?.kind === 'object') {
                frame.expectsKey = true;
                frame.key = undefined;
            }
            push('punct', at + 1);
            continue;
        }
        const number = match(NUMBER) ?? undefined;
        const literal = number === undefined ? match(LITERAL) : undefined;
        const end = number ?? literal;
        if (end !== undefined) {
            const path = valuePath();
            if (path !== undefined) places.push({ path, start: at, end, line });
            push(number !== undefined ? 'number' : 'literal', end);
            if (path !== undefined) valueDone();
            continue;
        }
        push('invalid', at + 1);
    }
    // Containers left open run to the end of the text
    for (const open of stack.reverse()) places.push({ path: open.path, start: open.start, end: text.length, line: open.line });
    places.sort((a, b) => a.start - b.start || b.end - a.end);
    return { lines: splitLines(text, tokens), places };
}

/** The tokens cut at line breaks, one list per line of the text */
function splitLines(text: string, tokens: readonly { kind: JsonTokenKind; start: number; end: number }[]): JsonToken[][] {
    const lines: JsonToken[][] = [[]];
    for (const token of tokens) {
        const parts = text.slice(token.start, token.end).split('\n');
        parts.forEach((part, index) => {
            if (index > 0) lines.push([]);
            if (part !== '') (lines[lines.length - 1] as JsonToken[]).push({ kind: token.kind, text: part });
        });
    }
    return lines;
}

/** The path of the innermost value at an offset of the text, or undefined outside every value */
export function pathAt(places: readonly JsonPlace[], offset: number): string | undefined {
    let found: JsonPlace | undefined;
    for (const place of places) {
        if (place.start > offset) break;
        if (offset <= place.end && (found === undefined || place.end - place.start <= found.end - found.start)) found = place;
    }
    return found?.path;
}

/** The place of a path, or of the nearest value above it the text has */
export function placeOf(places: readonly JsonPlace[], path: string): JsonPlace | undefined {
    const byPath = new Map(places.map((place) => [place.path, place]));
    let current = path;
    while (current !== '') {
        const found = byPath.get(current);
        if (found !== undefined) return found;
        const cut = Math.max(current.lastIndexOf('.'), current.lastIndexOf('['));
        if (cut <= 0) return byPath.get('$');
        current = current.slice(0, cut);
    }
    return undefined;
}
