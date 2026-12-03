import type { ControllerContext } from '@punyts/stateui';
import { pathAt, placeOf, scanJson } from '../shared/code/jsonScan.js';
import type { JsonPlace, JsonToken } from '../shared/code/jsonScan.js';

interface CommandHost {
    commands?: Record<string, () => void>;
}

/** A problem as given: at a JSON path (`$.root.children.hero`) or a line (from 1), with its message */
interface GivenProblem {
    readonly path?: unknown;
    readonly line?: unknown;
    readonly message?: unknown;
}

/** The indent Tab inserts and a new line after `{` or `[` adds */
const INDENT = '    ';

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/**
 * An editable code area. The text is a native text area laid over a highlighted copy of the same text (the runtime
 * `lines`, keyed `l0`, `l1`, …, each with its tokens keyed `t0`, …), so typing, selecting, undo and the screen reader
 * are the text area's own; both sit in one box that scrolls, beside the line numbers. With `language` `json` the text
 * is scanned (`scanJson`) for highlighting and for where each value is, and `parsed` says whether it is JSON. `path`
 * goes both ways: the path of the value at the cursor is written to it (and raised as `pathChange`), and a path
 * written from outside moves the cursor to that value and brings its line into view (or its nearest parent's, when the
 * text has no such value). `problems` (by any key: `{ path | line, message }`) mark their lines and are listed under
 * the text, each a button that goes to its line. Tab indents (Escape first lets Tab leave), Enter keeps the line's
 * indent, and Ctrl or Cmd+S raises `save` with the text. Commands: `focus`, `format` (JSON laid out with four spaces,
 * keys in their order), `reveal` (goes to `path` again)
 */
export default function controller({ element, store, basePath }: ControllerContext) {
    const read = (name: string): unknown => store.get<unknown>(`${basePath}.${name}`);
    const control = (): HTMLTextAreaElement | null => element.shadowRoot?.querySelector('textarea') ?? null;
    const raise = (name: string, detail: unknown): void => {
        element.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
    };

    let places: JsonPlace[] = [];
    let lineStarts: number[] = [0];
    /** The path this editor last wrote, so a path written back from outside does not move the cursor */
    let ownPath = text(read('path'));
    let leaving = false;

    const refresh = (): void => {
        const value = text(read('value'));
        const json = read('language') !== 'text';
        let lines: JsonToken[][];
        if (json) {
            const scanned = scanJson(value);
            places = scanned.places;
            lines = scanned.lines;
        } else {
            places = [];
            lines = value.split('\n').map((line) => (line === '' ? [] : [{ kind: 'space', text: line }]));
        }
        lineStarts = [0];
        for (let index = value.indexOf('\n'); index !== -1; index = value.indexOf('\n', index + 1)) lineStarts.push(index + 1);

        let parsed = true;
        if (json && value.trim() !== '') {
            try {
                JSON.parse(value);
            } catch {
                parsed = false;
            }
        }

        const byLine = new Map<number, string[]>();
        const list: Record<string, { number: number; line: number; message: string }> = {};
        const given = read('problems');
        let count = 0;
        if (typeof given === 'object' && given !== null) {
            for (const problem of Object.values(given as Record<string, GivenProblem>)) {
                if (typeof problem !== 'object' || problem === null) continue;
                const message = text(problem.message);
                const atLine = typeof problem.line === 'number' ? problem.line - 1 : typeof problem.path === 'string' ? (placeOf(places, problem.path)?.line ?? 0) : 0;
                const line = Math.min(Math.max(0, atLine), lines.length - 1);
                byLine.set(line, [...(byLine.get(line) ?? []), message]);
                list[`p${count}`] = { number: line + 1, line, message };
                count++;
            }
        }

        const shown: Record<string, { number: number; problem: string; tokens: Record<string, JsonToken> }> = {};
        lines.forEach((tokens, index) => {
            shown[`l${index}`] = {
                number: index + 1,
                problem: (byLine.get(index) ?? []).join(' '),
                tokens: Object.fromEntries(tokens.map((token, at) => [`t${at}`, token]))
            };
        });
        store.set(`${basePath}.lines`, shown);
        store.set(`${basePath}.problemList`, list);
        store.set(`${basePath}.problemCount`, count);
        store.set(`${basePath}.parsed`, parsed);
    };
    let queued = false;
    const queueRefresh = (): void => {
        if (queued) return;
        queued = true;
        queueMicrotask(() => {
            queued = false;
            refresh();
        });
    };

    /** Brings a line into view inside the editor's own box */
    const showLine = (line: number): void => {
        const shown = element.shadowRoot?.querySelectorAll<HTMLElement>('.shown .line')[line];
        shown?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    };
    const goTo = (offset: number, line: number): void => {
        const current = control();
        if (current === null) return;
        current.setSelectionRange(offset, offset);
        showLine(line);
    };
    const reveal = (): void => {
        const path = text(read('path'));
        if (path === '') return;
        const place = placeOf(places, path);
        if (place !== undefined) goTo(place.start, place.line);
    };

    const onPath = (): void => {
        const path = text(read('path'));
        if (path === ownPath) return;
        ownPath = path;
        // after the text the same write may bring
        queueMicrotask(() => queueMicrotask(reveal));
    };
    const cursor = (): void => {
        const current = control();
        if (current === null || read('language') === 'text') return;
        const path = pathAt(places, current.selectionStart) ?? '';
        if (path === ownPath) return;
        ownPath = path;
        store.set(`${basePath}.path`, path);
        raise('pathChange', { path });
    };

    /** Replaces the selection with `insert`, as typing would, and tells the bound value */
    const type = (current: HTMLTextAreaElement, insert: string, start = current.selectionStart, end = current.selectionEnd): void => {
        current.setRangeText(insert, start, end, 'end');
        store.set(`${basePath}.value`, current.value);
        raise('input', current.value);
    };
    const lineStartOf = (value: string, offset: number): number => value.lastIndexOf('\n', offset - 1) + 1;

    const watched = [`${basePath}.value`, `${basePath}.problems`, `${basePath}.language`];
    store.on(watched, queueRefresh);
    store.on([`${basePath}.path`], onPath);
    refresh();
    if (ownPath !== '') queueMicrotask(reveal);

    const host = element as Element & CommandHost;
    host.commands = {
        focus: () => control()?.focus(),
        format: () => {
            try {
                const formatted = JSON.stringify(JSON.parse(text(read('value'))), null, INDENT.length);
                store.set(`${basePath}.value`, formatted);
                raise('input', formatted);
            } catch {
                // text that is not JSON stays as typed
            }
        },
        reveal
    };
    return {
        // The native input event is composed; the component raises its own with the text, so the native one stops here
        onInput: (event: Event) => {
            event.stopPropagation();
            const current = control();
            if (current === null) return;
            raise('input', current.value);
            queueMicrotask(cursor);
        },
        onChange: (event: Event) => {
            event.stopPropagation();
            raise('change', control()?.value ?? '');
        },
        onCursor: () => cursor(),
        onKeyDown: (event: KeyboardEvent) => {
            const current = control();
            if (current === null) return;
            if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 's') {
                event.preventDefault();
                raise('save', { value: current.value });
                return;
            }
            if (event.key === 'Escape') {
                leaving = true;
                return;
            }
            const wasLeaving = leaving;
            leaving = false;
            if (current.readOnly || current.disabled) return;
            if (event.key === 'Tab' && !wasLeaving && !event.ctrlKey && !event.metaKey && !event.altKey) {
                event.preventDefault();
                const value = current.value;
                const { selectionStart, selectionEnd } = current;
                if (!event.shiftKey && !value.slice(selectionStart, selectionEnd).includes('\n')) {
                    type(current, INDENT);
                    return;
                }
                // Every line the selection touches (or the cursor's line) is indented or outdented, and stays selected
                const start = lineStartOf(value, selectionStart);
                const lastEnd = value.indexOf('\n', selectionEnd > selectionStart ? selectionEnd - 1 : selectionEnd);
                const end = lastEnd < 0 ? value.length : lastEnd;
                const block = value.slice(start, end);
                const changed = block.split('\n').map((line) => (event.shiftKey ? line.replace(/^ {1,4}/, '') : INDENT + line)).join('\n');
                if (changed === block) return;
                type(current, changed, start, end);
                if (selectionEnd > selectionStart) current.setSelectionRange(start, start + changed.length);
                return;
            }
            if (event.key === 'Enter' && !event.isComposing && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) {
                event.preventDefault();
                const value = current.value;
                const start = lineStartOf(value, current.selectionStart);
                const indent = /^[ \t]*/.exec(value.slice(start))?.[0] ?? '';
                const before = value.slice(0, current.selectionStart).trimEnd();
                const opens = before.endsWith('{') || before.endsWith('[');
                type(current, `\n${indent}${opens ? INDENT : ''}`);
            }
        },
        onProblem: (event: Event) => {
            const line = Number((event.currentTarget as HTMLElement).dataset['line']);
            if (!Number.isInteger(line)) return;
            const current = control();
            current?.focus();
            goTo(lineStarts[line] ?? 0, line);
        },
        dispose: () => {
            store.off(watched, queueRefresh);
            store.off([`${basePath}.path`], onPath);
            delete host.commands;
        }
    };
}
