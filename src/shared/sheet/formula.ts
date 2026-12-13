import { MAX_COLUMNS, MAX_ROWS, columnIndex, columnName } from './address.js';
import type { Area } from './address.js';

/** The text a reference to a deleted row or column becomes; a formula holding it is `#REF` */
export const DELETED_REFERENCE = '#REF!';

/** One reference of a formula: the name the expression reads it by and the cells it covers */
export interface Reference {
    name: string;
    area: Area;
    /** True for one cell (`A1`), whose value is the cell's; false for a range (`A1:B3`), whose value is a list */
    single: boolean;
}

/** A formula turned into an expression of `@punyts/expression`, with the references it reads */
export interface Translated {
    text: string;
    references: Reference[];
}

/**
 * A cell reference or range outside a quoted text: `A1`, `$B$2`, `A1:C3`. It may not follow a letter, digit, `_`,
 * `$.` path step or `#`, nor be followed by a letter, digit, `_` or `(` (so `atan2(` and `log10` stay names)
 */
const REFERENCE = /(?<![A-Za-z0-9_.#$])(\$?[A-Za-z]{1,2}\$?[1-9][0-9]{0,3})(?::(\$?[A-Za-z]{1,2}\$?[1-9][0-9]{0,3}))?(?![A-Za-z0-9_(])/g;
const PART = /^(\$?)([A-Za-z]{1,2})(\$?)([0-9]+)$/;
const CALL = /(?<![A-Za-z0-9_$.])([A-Za-z_][A-Za-z0-9_]*)(\s*\()/g;
const QUOTED = /'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`/g;

/** Applies `change` to the parts of a text outside its quoted strings */
function outsideQuotes(text: string, change: (part: string) => string): string {
    let result = '';
    let last = 0;
    for (const found of text.matchAll(QUOTED)) {
        result += change(text.slice(last, found.index)) + found[0];
        last = (found.index ?? 0) + found[0].length;
    }
    return result + change(text.slice(last));
}

/** A comparison with spaces around it, as the expression language reads one; `=` and `<>` are written `==` and `!=` */
const COMPARISON = /\s*(>=|<=|==|!=|<>|=|<|>)\s*/g;

function spaceComparisons(part: string): string {
    return part.replace(COMPARISON, (_whole, operator: string) => ` ${operator === '=' ? '==' : operator === '<>' ? '!=' : operator} `);
}

/** Whether an input is a formula: `=` and something after it */
export const isFormula = (input: string): boolean => input.startsWith('=') && input.trim().length > 1;

interface Part {
    column: number;
    row: number;
    columnFixed: string;
    rowFixed: string;
}

function partOf(text: string): Part | undefined {
    const found = PART.exec(text);
    if (found === null) return undefined;
    const column = columnIndex(found[2] as string);
    return column < 0 ? undefined : { column, row: Number(found[4]) - 1, columnFixed: found[1] as string, rowFixed: found[3] as string };
}

/**
 * A formula's text (after its `=`) as an expression: each reference becomes a name (`$$c0`), each function name the
 * library knows is written in its own case (`SUM(` reads `sum(`). Undefined when it refers to a deleted row or column,
 * or to a cell outside a sheet of `columns` by `rows`
 */
export function translateFormula(formula: string, functionNames: ReadonlySet<string>, columns: number, rows: number): Translated | undefined {
    const references: Reference[] = [];
    let outside = false;
    let deleted = false;
    const text = outsideQuotes(formula, (part) => {
        if (part.includes(DELETED_REFERENCE)) deleted = true;
        return spaceComparisons(part)
            .replace(REFERENCE, (_whole, first: string, second: string | undefined) => {
                const from = partOf(first);
                const to = second === undefined ? from : partOf(second);
                if (from === undefined || to === undefined) {
                    outside = true;
                    return '0';
                }
                const area: Area = {
                    top: Math.min(from.row, to.row),
                    left: Math.min(from.column, to.column),
                    bottom: Math.max(from.row, to.row),
                    right: Math.max(from.column, to.column)
                };
                if (area.right >= columns || area.bottom >= rows) outside = true;
                const name = `$$c${references.length}`;
                references.push({ name, area, single: second === undefined });
                return name;
            })
            .replace(CALL, (whole, name: string, open: string) => {
                const lower = name.toLowerCase();
                return lower !== name && functionNames.has(lower) ? `${lower}${open}` : whole;
            });
    });
    return outside || deleted ? undefined : { text, references };
}

/** The addresses a formula reads, for its dependencies; empty when it reads none */
export function referencedAreas(formula: string, functionNames: ReadonlySet<string>): Area[] {
    return translateFormula(formula, functionNames, Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER)?.references.map((reference) => reference.area) ?? [];
}

/**
 * A formula with its references moved for `count` rows (or columns) inserted before row (column) `at`, zero-based;
 * a negative count deletes that many from `at`. A reference into deleted rows becomes `#REF!`; a range loses the
 * deleted part and keeps the rest
 */
export function shiftFormula(input: string, axis: 'rows' | 'columns', at: number, count: number): string {
    if (!isFormula(input) || count === 0) return input;
    const move = (index: number): number | undefined => {
        if (index < at) return index;
        if (count > 0) return index + count;
        return index < at - count ? undefined : index + count;
    };
    const write = (part: Part, index: number): string =>
        axis === 'rows'
            ? `${part.columnFixed}${columnName(part.column)}${part.rowFixed}${index + 1}`
            : `${part.columnFixed}${columnName(index)}${part.rowFixed}${part.row + 1}`;
    const body = outsideQuotes(input.slice(1), (part) =>
        part.replace(REFERENCE, (whole, first: string, second: string | undefined) => {
            const from = partOf(first);
            const to = second === undefined ? undefined : partOf(second);
            if (from === undefined || (second !== undefined && to === undefined)) return whole;
            const indexOf = (cell: Part): number => (axis === 'rows' ? cell.row : cell.column);
            if (to === undefined) {
                const moved = move(indexOf(from));
                return moved === undefined ? DELETED_REFERENCE : write(from, moved);
            }
            const low = Math.min(indexOf(from), indexOf(to));
            const high = Math.max(indexOf(from), indexOf(to));
            let start = move(low);
            let end = move(high);
            if (count < 0) {
                // a range keeps what is left of it on either side of the deleted span
                if (start === undefined && end === undefined) return DELETED_REFERENCE;
                start ??= at;
                end ??= at - 1;
                if (end < start) return DELETED_REFERENCE;
            }
            const [first2, second2] = indexOf(from) <= indexOf(to) ? [from, to] : [to, from];
            return `${write(first2, start as number)}:${write(second2, end as number)}`;
        })
    );
    return `=${body}`;
}

/**
 * A formula copied `columns` across and `rows` down, as a paste or a fill writes it: each column or row of a
 * reference without `$` moves by that much; a reference moved off the sheet becomes `#REF!`
 */
export function moveFormula(input: string, columns: number, rows: number): string {
    if (!isFormula(input) || (columns === 0 && rows === 0)) return input;
    const write = (part: Part): string | undefined => {
        const column = part.columnFixed === '' ? part.column + columns : part.column;
        const row = part.rowFixed === '' ? part.row + rows : part.row;
        if (column < 0 || row < 0 || column >= MAX_COLUMNS || row >= MAX_ROWS) return undefined;
        return `${part.columnFixed}${columnName(column)}${part.rowFixed}${row + 1}`;
    };
    const body = outsideQuotes(input.slice(1), (part) =>
        part.replace(REFERENCE, (whole, first: string, second: string | undefined) => {
            const from = partOf(first);
            const to = second === undefined ? undefined : partOf(second);
            if (from === undefined || (second !== undefined && to === undefined)) return whole;
            const start = write(from);
            const end = to === undefined ? '' : write(to);
            if (start === undefined || end === undefined) return DELETED_REFERENCE;
            return to === undefined ? start : `${start}:${end}`;
        })
    );
    return `=${body}`;
}
