import { MAX_COLUMNS, MAX_ROWS, columnIndex, columnName } from './address.js';
import type { Area } from './address.js';

/** The text a reference to a deleted row, column or sheet becomes; a formula holding it is `#REF` */
export const DELETED_REFERENCE = '#REF!';

/** The most characters a sheet's name has */
export const MAX_SHEET_NAME = 31;

/** One reference of a formula: the name the expression reads it by, the sheet it names and the cells it covers */
export interface Reference {
    name: string;
    /** The sheet's name as written (`Costs` of `Costs!B2`, unquoted); undefined for the formula's own sheet */
    sheet?: string;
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
 * A cell reference or range outside a quoted text: `A1`, `$B$2`, `A1:C3`, each optionally after a sheet's name and `!`
 * (`Costs!B2`, `'Q1 costs'!B2:B9`). It may not follow a letter, digit, `_`, `$.` path step or `#`, nor be followed by a
 * letter, digit, `_` or `(` (so `atan2(` and `log10` stay names)
 */
const REFERENCE =
    /(?<![A-Za-z0-9_.#$'])(?:([A-Za-z_][A-Za-z0-9_]*|'[^'!\\]+')!)?(?<![A-Za-z0-9_.#$])(\$?[A-Za-z]{1,2}\$?[1-9][0-9]{0,3})(?::(\$?[A-Za-z]{1,2}\$?[1-9][0-9]{0,3}))?(?![A-Za-z0-9_(])/g;
const PART = /^(\$?)([A-Za-z]{1,2})(\$?)([0-9]+)$/;
const CALL = /(?<![A-Za-z0-9_$.])([A-Za-z_][A-Za-z0-9_]*)(\s*\()/g;

/**
 * Applies `change` to the parts of a text outside its quoted strings. A single-quoted text right before `!` is a sheet's
 * name (`'Q1 costs'!B2`), part of the code around it
 */
export function outsideQuotes(text: string, change: (part: string) => string): string {
    let result = '';
    let code = '';
    let index = 0;
    while (index < text.length) {
        const quote = text[index] as string;
        if (quote !== "'" && quote !== '"' && quote !== '`') {
            code += quote;
            index += 1;
            continue;
        }
        let end = index + 1;
        while (end < text.length && text[end] !== quote) end += text[end] === '\\' ? 2 : 1;
        if (end >= text.length) {
            code += text.slice(index);
            break;
        }
        const quoted = text.slice(index, end + 1);
        if (quote === "'" && text[end + 1] === '!') code += quoted;
        else {
            result += change(code) + quoted;
            code = '';
        }
        index = end + 1;
    }
    return result + change(code);
}

/** A sheet's name as written before `!` in a reference: quoted unless it is a plain name that is not an address */
export function sheetPrefix(name: string): string {
    return /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) && !/^[A-Za-z]{1,2}[0-9]+$/.test(name) ? `${name}!` : `'${name}'!`;
}

/** Whether a text may name a sheet: 1 to 31 characters, none of them `'`, `!` or `\`, not blank at either end */
export function isSheetName(name: string): boolean {
    return name.length > 0 && name.length <= MAX_SHEET_NAME && name.trim() === name && !/['!\\]/.test(name);
}

/** Whether two sheet names are the same, as references read them: without regard to case */
export const sameSheet = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/** The sheet's name of a reference's prefix, unquoted; undefined when there is none */
const sheetOf = (prefix: string | undefined): string | undefined => (prefix === undefined ? undefined : prefix.startsWith("'") ? prefix.slice(1, -1) : prefix);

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

/** The size of a sheet a formula names, or of its own sheet (undefined); undefined when there is no such sheet */
export type SheetSize = (sheet: string | undefined) => { columns: number; rows: number } | undefined;

/**
 * A formula's text (after its `=`) as an expression: each reference becomes a name (`$$c0`), each function name the
 * library knows is written in its own case (`SUM(` reads `sum(`). Undefined when it refers to a deleted row, column or
 * sheet, to a sheet `sizeOf` does not know, or to a cell outside its sheet
 */
export function translateFormula(formula: string, functionNames: ReadonlySet<string>, sizeOf: SheetSize): Translated | undefined {
    const references: Reference[] = [];
    let outside = false;
    let deleted = false;
    const text = outsideQuotes(formula, (part) => {
        if (part.includes(DELETED_REFERENCE)) deleted = true;
        return spaceComparisons(part)
            .replace(REFERENCE, (_whole, prefix: string | undefined, first: string, second: string | undefined) => {
                const sheet = sheetOf(prefix);
                const size = sizeOf(sheet);
                const from = partOf(first);
                const to = second === undefined ? from : partOf(second);
                if (from === undefined || to === undefined || size === undefined) {
                    outside = true;
                    return '0';
                }
                const area: Area = {
                    top: Math.min(from.row, to.row),
                    left: Math.min(from.column, to.column),
                    bottom: Math.max(from.row, to.row),
                    right: Math.max(from.column, to.column)
                };
                if (area.right >= size.columns || area.bottom >= size.rows) outside = true;
                const name = `$$c${references.length}`;
                references.push({ name, ...(sheet !== undefined && { sheet }), area, single: second === undefined });
                return name;
            })
            .replace(CALL, (whole, name: string, open: string) => {
                const lower = name.toLowerCase();
                return lower !== name && functionNames.has(lower) ? `${lower}${open}` : whole;
            })
            .replace(/(?<![A-Za-z0-9_$.])(true|false)(?![A-Za-z0-9_$]|\s*\()/gi, (word: string) => word.toLowerCase());
    });
    return outside || deleted ? undefined : { text, references };
}

/**
 * A formula with its references moved for `count` rows (or columns) inserted before row (column) `at`, zero-based; a
 * negative count deletes that many from `at`. A reference into deleted rows becomes `#REF!`; a range loses the deleted
 * part and keeps the rest. `changed` says whether a reference's sheet (undefined: the formula's own) is the one that
 * changed; by default only references to the formula's own sheet move. With `grow`, an insert also grows a range that
 * ends on the row (column) just before `at`, as rows added below a table's records join the ranges over them
 */
export function shiftFormula(
    input: string,
    axis: 'rows' | 'columns',
    at: number,
    count: number,
    changed: (sheet: string | undefined) => boolean = (sheet) => sheet === undefined,
    grow = false
): string {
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
        part.replace(REFERENCE, (whole, prefix: string | undefined, first: string, second: string | undefined) => {
            if (!changed(sheetOf(prefix))) return whole;
            const from = partOf(first);
            const to = second === undefined ? undefined : partOf(second);
            if (from === undefined || (second !== undefined && to === undefined)) return whole;
            const sheet = prefix === undefined ? '' : `${prefix}!`;
            const indexOf = (cell: Part): number => (axis === 'rows' ? cell.row : cell.column);
            if (to === undefined) {
                const moved = move(indexOf(from));
                return moved === undefined ? DELETED_REFERENCE : sheet + write(from, moved);
            }
            const low = Math.min(indexOf(from), indexOf(to));
            const high = Math.max(indexOf(from), indexOf(to));
            let start = move(low);
            let end = grow && count > 0 && high === at - 1 && low < high ? high + count : move(high);
            if (count < 0) {
                // a range keeps what is left of it on either side of the deleted span
                if (start === undefined && end === undefined) return DELETED_REFERENCE;
                start ??= at;
                end ??= at - 1;
                if (end < start) return DELETED_REFERENCE;
            }
            const [first2, second2] = indexOf(from) <= indexOf(to) ? [from, to] : [to, from];
            return `${sheet}${write(first2, start as number)}:${write(second2, end as number)}`;
        })
    );
    return `=${body}`;
}

/**
 * A formula copied `columns` across and `rows` down, as a paste or a fill writes it: each column or row of a reference
 * without `$` moves by that much, whatever sheet it names; a reference moved off the sheet becomes `#REF!`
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
        part.replace(REFERENCE, (whole, prefix: string | undefined, first: string, second: string | undefined) => {
            const from = partOf(first);
            const to = second === undefined ? undefined : partOf(second);
            if (from === undefined || (second !== undefined && to === undefined)) return whole;
            const start = write(from);
            const end = to === undefined ? '' : write(to);
            if (start === undefined || end === undefined) return DELETED_REFERENCE;
            const sheet = prefix === undefined ? '' : `${prefix}!`;
            return to === undefined ? sheet + start : `${sheet}${start}:${end}`;
        })
    );
    return `=${body}`;
}

/**
 * A formula with each reference to the sheet named `from` renamed to `to`, or turned into `#REF!` when `to` is undefined
 * (the sheet was deleted)
 */
export function renameSheetReferences(input: string, from: string, to: string | undefined): string {
    if (!isFormula(input)) return input;
    const body = outsideQuotes(input.slice(1), (part) =>
        part.replace(REFERENCE, (whole, prefix: string | undefined, first: string, second: string | undefined) => {
            const sheet = sheetOf(prefix);
            if (sheet === undefined || !sameSheet(sheet, from)) return whole;
            if (to === undefined) return DELETED_REFERENCE;
            return `${sheetPrefix(to)}${first}${second === undefined ? '' : `:${second}`}`;
        })
    );
    return `=${body}`;
}
