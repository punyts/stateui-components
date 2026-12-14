import { columnIndex, columnName, parseAddress, addressOf, rowKey, rowOfKey } from './address.js';
import { sameSheet, shiftFormula } from './formula.js';

type Entry = Record<string, unknown>;

/** A sheet's content: its cells by address, its columns by letters and its rows by `r<number>` */
export interface SheetContent {
    cells: Record<string, Entry>;
    columns: Record<string, Entry>;
    rows: Record<string, Entry>;
}

/**
 * The sheet's content with `count` rows (or columns) inserted before zero-based `at`, or deleted from `at` when
 * `count` is negative: cells, row and column entries move, every formula's references move with them, and cells
 * pushed past `limit` (the most rows or columns) are dropped. A reference naming the sheet itself (`name`) moves as one
 * without a sheet does
 */
export function reshape(content: SheetContent, axis: 'rows' | 'columns', at: number, count: number, limit: number, name?: string, grow = false): SheetContent {
    const own = (sheet: string | undefined): boolean => sheet === undefined || (name !== undefined && sameSheet(sheet, name));
    const move = (index: number): number | undefined => {
        if (index < at) return index;
        if (count < 0 && index < at - count) return undefined;
        const moved = index + count;
        return moved < limit ? moved : undefined;
    };
    const cells: Record<string, Entry> = {};
    for (const [address, cell] of Object.entries(content.cells)) {
        const place = parseAddress(address);
        if (place === undefined) continue;
        const index = move(axis === 'rows' ? place.row : place.column);
        if (index === undefined) continue;
        const next = axis === 'rows' ? { column: place.column, row: index } : { column: index, row: place.row };
        const input = cell['input'];
        cells[addressOf(next)] = typeof input === 'string' ? { ...cell, input: shiftFormula(input, axis, at, count, own, grow) } : { ...cell };
    }
    const lines = (entries: Record<string, Entry>, indexOf: (key: string) => number, keyOf: (index: number) => string): Record<string, Entry> => {
        const result: Record<string, Entry> = {};
        for (const [key, entry] of Object.entries(entries)) {
            const index = indexOf(key);
            if (index < 0) continue;
            const moved = move(index);
            if (moved !== undefined) result[keyOf(moved)] = entry;
        }
        return result;
    };
    return {
        cells,
        columns: axis === 'columns' ? lines(content.columns, columnIndex, columnName) : { ...content.columns },
        rows: axis === 'rows' ? lines(content.rows, rowOfKey, rowKey) : { ...content.rows }
    };
}
