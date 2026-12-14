import { addressOf, columnIndex } from './address.js';

/** A page whose rows are a dataset's records: the dataset's name in the sheet's `sources`, each column's field by letter */
export interface SheetSource {
    records: string;
    columns: Record<string, string>;
    /** True when the first row shows the field names (or `labels`) above the records */
    header: boolean;
    labels: Record<string, string>;
}

const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const LETTERS = /^[A-Z]{1,2}$/;
const isEntry = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** A page's `source` read as a SheetSource, or undefined when it names no dataset or no column */
export function sourceOf(value: unknown): SheetSource | undefined {
    if (!isEntry(value) || typeof value['records'] !== 'string' || !NAME.test(value['records'])) return undefined;
    const columns: Record<string, string> = {};
    if (isEntry(value['columns'])) {
        for (const [letter, field] of Object.entries(value['columns'])) {
            if (LETTERS.test(letter) && typeof field === 'string' && NAME.test(field)) columns[letter] = field;
        }
    }
    if (Object.keys(columns).length === 0) return undefined;
    const labels: Record<string, string> = {};
    if (isEntry(value['labels'])) for (const [letter, label] of Object.entries(value['labels'])) if (typeof label === 'string') labels[letter] = label;
    return { records: value['records'], columns, header: value['header'] !== false, labels };
}

/** The row of the first record: below the header when there is one */
export const firstRecordRow = (source: SheetSource): number => (source.header ? 1 : 0);

/**
 * The record shown on each row, in order: the keys the page last kept that are still records, then the records it has
 * not kept yet, in the dataset's order, so a record keeps its row while others come and go
 */
export function shownKeys(kept: unknown, records: Record<string, unknown>): string[] {
    const known = Array.isArray(kept) ? kept.filter((key): key is string => typeof key === 'string' && Object.hasOwn(records, key)) : [];
    const seen = new Set(known);
    return [...known, ...Object.keys(records).filter((key) => !seen.has(key))];
}

/** How the rows change from the keys the page kept to the records now: the kept indices to delete (last first), then how many to add after the rest */
export function keyChanges(kept: readonly string[], records: Record<string, unknown>): { removed: number[]; added: number } {
    const removed: number[] = [];
    kept.forEach((key, index) => {
        if (!Object.hasOwn(records, key)) removed.unshift(index);
    });
    const known = new Set(kept);
    return { removed, added: Object.keys(records).filter((key) => !known.has(key)).length };
}

/** A field's value as a cell's input: a text that would read as a number, a boolean or a formula keeps a leading `'` */
export function inputOfValue(value: unknown): string {
    if (value === null || value === undefined) return '';
    if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
    if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
    if (typeof value !== 'string') return '';
    const text = value;
    return /^[=']/.test(text) || /^(true|false)$/i.test(text) || (text.trim() !== '' && Number.isFinite(Number(text))) ? `'${text}` : text;
}

/** A cell's input as a field's value: a number, a boolean, a text, or null when empty; undefined for a formula, which a record does not hold */
export function valueOfInput(input: string): { value: string | number | boolean | null } | undefined {
    if (input === '') return { value: null };
    if (input.startsWith('=')) return undefined;
    if (input.startsWith("'")) return { value: input.slice(1) };
    if (/^true$/i.test(input)) return { value: true };
    if (/^false$/i.test(input)) return { value: false };
    const number = Number(input);
    return { value: input.trim() !== '' && Number.isFinite(number) ? number : input };
}

/** The inputs a sourced page shows by address: the header's labels, then each record's fields in its row */
export function sourcedInputs(source: SheetSource, records: Record<string, unknown>, keys: readonly string[]): Record<string, string> {
    const inputs: Record<string, string> = {};
    const first = firstRecordRow(source);
    for (const [letter, field] of Object.entries(source.columns)) {
        const column = columnIndex(letter);
        if (column < 0) continue;
        if (source.header) inputs[addressOf({ column, row: 0 })] = inputOfValue(source.labels[letter] ?? field);
        keys.forEach((key, index) => {
            const record = records[key];
            inputs[addressOf({ column, row: first + index })] = inputOfValue(isEntry(record) ? record[field] : undefined);
        });
    }
    return inputs;
}

/** Where a cell of a sourced page sits: the header, a record's field, or outside the dataset's columns and rows */
export function sourcedPlace(source: SheetSource, keys: readonly string[], column: number, row: number):
    { kind: 'header' } | { kind: 'field'; key: string; field: string } | { kind: 'new'; field: string } | undefined {
    const letter = Object.keys(source.columns).find((candidate) => columnIndex(candidate) === column);
    if (letter === undefined) return undefined;
    const field = source.columns[letter] as string;
    if (source.header && row === 0) return { kind: 'header' };
    const index = row - firstRecordRow(source);
    if (index < keys.length) return { kind: 'field', key: keys[index] as string, field };
    // the first row below the records takes a new one
    return index === keys.length ? { kind: 'new', field } : undefined;
}

/** A new record's key: `r` and the lowest number no record has */
export function freeRecordKey(records: Record<string, unknown>): string {
    let number = 1;
    while (Object.hasOwn(records, `r${number}`)) number += 1;
    return `r${number}`;
}

/** A sourced page's column letters moved as a column insert or delete moves them; a deleted column's field is no longer shown */
export function shiftSourceColumns(source: SheetSource, at: number, count: number, letterOf: (index: number) => string): Record<string, string> {
    const columns: Record<string, string> = {};
    for (const [letter, field] of Object.entries(source.columns)) {
        const index = columnIndex(letter);
        if (index < 0) continue;
        if (index < at) columns[letter] = field;
        else if (count > 0) columns[letterOf(index + count)] = field;
        else if (index >= at - count) columns[letterOf(index + count)] = field;
    }
    return columns;
}
