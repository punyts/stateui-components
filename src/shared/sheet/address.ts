/** The most columns a sheet has: A to AZ */
export const MAX_COLUMNS = 52;
/** The most rows a sheet has */
export const MAX_ROWS = 500;

/** A cell by its zero-based column and row */
export interface Cell {
    column: number;
    row: number;
}

/** A rectangle of cells, zero-based and inclusive */
export interface Area {
    top: number;
    left: number;
    bottom: number;
    right: number;
}

/** What a selection holds: cells, whole rows, whole columns or the whole sheet */
export type SelectionKind = 'cells' | 'rows' | 'columns' | 'all';

const ADDRESS = /^\$?([A-Za-z]{1,2})\$?([1-9][0-9]{0,3})$/;
const COLUMNS = /^([A-Za-z]{1,2}):([A-Za-z]{1,2})$/;
const ROWS = /^([1-9][0-9]{0,3}):([1-9][0-9]{0,3})$/;

/** The letters of a zero-based column: 0 is A, 25 Z, 26 AA */
export function columnName(index: number): string {
    const first = Math.floor(index / 26);
    const letter = String.fromCharCode(65 + (index % 26));
    return first === 0 ? letter : `${String.fromCharCode(64 + first)}${letter}`;
}

/** The zero-based column of letters (`A`, `AB`); -1 when they name none */
export function columnIndex(name: string): number {
    const upper = name.toUpperCase();
    if (!/^[A-Z]{1,2}$/.test(upper)) return -1;
    if (upper.length === 1) return upper.charCodeAt(0) - 65;
    return (upper.charCodeAt(0) - 64) * 26 + (upper.charCodeAt(1) - 65);
}

/** A cell's address: `B3` */
export function addressOf(cell: Cell): string {
    return `${columnName(cell.column)}${cell.row + 1}`;
}

/** The cell an address names (`B3`, `$B$3`); undefined when it names none */
export function parseAddress(text: string): Cell | undefined {
    const found = ADDRESS.exec(text.trim());
    if (found === null) return undefined;
    const column = columnIndex(found[1] as string);
    return column < 0 ? undefined : { column, row: Number(found[2]) - 1 };
}

/** The key of a row in a sheet's `rows` map: `r1` for the first, so the map never has an integer-like key */
export const rowKey = (row: number): string => `r${row + 1}`;

/** The zero-based row of a `rows` key; -1 when it is none */
export function rowOfKey(key: string): number {
    const found = /^r([1-9][0-9]{0,3})$/.exec(key);
    return found === null ? -1 : Number(found[1]) - 1;
}

/** The area between two cells, in either order */
export function areaOf(from: Cell, to: Cell): Area {
    return {
        top: Math.min(from.row, to.row),
        left: Math.min(from.column, to.column),
        bottom: Math.max(from.row, to.row),
        right: Math.max(from.column, to.column)
    };
}

/** Whether a cell lies in an area */
export const inArea = (area: Area, cell: Cell): boolean =>
    cell.row >= area.top && cell.row <= area.bottom && cell.column >= area.left && cell.column <= area.right;

/**
 * A range text as a selection on a sheet of `columns` by `rows`: `B3`, `A1:C4`, `B:D` (columns), `2:5` (rows);
 * undefined when it names nothing on the sheet
 */
export function parseRange(text: string, columns: number, rows: number): { kind: SelectionKind; from: Cell; to: Cell } | undefined {
    const trimmed = text.trim();
    const columnsFound = COLUMNS.exec(trimmed);
    if (columnsFound !== null) {
        const first = columnIndex(columnsFound[1] as string);
        const last = columnIndex(columnsFound[2] as string);
        if (first < 0 || last < 0 || first >= columns || last >= columns) return undefined;
        return { kind: 'columns', from: { column: first, row: 0 }, to: { column: last, row: rows - 1 } };
    }
    const rowsFound = ROWS.exec(trimmed);
    if (rowsFound !== null) {
        const first = Number(rowsFound[1]) - 1;
        const last = Number(rowsFound[2]) - 1;
        if (first >= rows || last >= rows) return undefined;
        return { kind: 'rows', from: { column: 0, row: first }, to: { column: columns - 1, row: last } };
    }
    const [start, end, extra] = trimmed.split(':');
    if (start === undefined || extra !== undefined) return undefined;
    const from = parseAddress(start);
    const to = end === undefined ? from : parseAddress(end);
    if (from === undefined || to === undefined) return undefined;
    const fits = (cell: Cell): boolean => cell.column < columns && cell.row < rows;
    return fits(from) && fits(to) ? { kind: 'cells', from, to } : undefined;
}

/** A selection as range text: `B3`, `A1:C4`, `B:D`, `2:5`, or `A:AZ` for the whole sheet's columns */
export function rangeText(kind: SelectionKind, area: Area): string {
    if (kind === 'columns' || kind === 'all') return `${columnName(area.left)}:${columnName(area.right)}`;
    if (kind === 'rows') return `${area.top + 1}:${area.bottom + 1}`;
    const from = addressOf({ column: area.left, row: area.top });
    const to = addressOf({ column: area.right, row: area.bottom });
    return from === to ? from : `${from}:${to}`;
}
