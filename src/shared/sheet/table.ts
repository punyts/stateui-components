import type { Area, Cell } from './address.js';
import type { CellValue } from './calc.js';

/**
 * The block of filled cells around `start`, as a spreadsheet's current region: it grows by a row or column on any side
 * where the next row or column holds a filled cell beside the block, until none does
 */
export function currentRegion(filled: (cell: Cell) => boolean, start: Cell, columns: number, rows: number): Area {
    const box: Area = { top: start.row, left: start.column, bottom: start.row, right: start.column };
    const anyInRow = (row: number, from: number, to: number): boolean => {
        for (let column = Math.max(0, from); column <= Math.min(columns - 1, to); column++) if (filled({ column, row })) return true;
        return false;
    };
    const anyInColumn = (column: number, from: number, to: number): boolean => {
        for (let row = Math.max(0, from); row <= Math.min(rows - 1, to); row++) if (filled({ column, row })) return true;
        return false;
    };
    for (let grew = true; grew; ) {
        grew = false;
        if (box.top > 0 && anyInRow(box.top - 1, box.left - 1, box.right + 1)) {
            box.top -= 1;
            grew = true;
        }
        if (box.bottom < rows - 1 && anyInRow(box.bottom + 1, box.left - 1, box.right + 1)) {
            box.bottom += 1;
            grew = true;
        }
        if (box.left > 0 && anyInColumn(box.left - 1, box.top - 1, box.bottom + 1)) {
            box.left -= 1;
            grew = true;
        }
        if (box.right < columns - 1 && anyInColumn(box.right + 1, box.top - 1, box.bottom + 1)) {
            box.right += 1;
            grew = true;
        }
    }
    return box;
}

/** The rank of a value's kind in a sort: numbers, then texts, then booleans; an empty cell sorts apart, always last */
const kindOf = (value: CellValue): number => (typeof value === 'number' ? 0 : typeof value === 'string' ? 1 : 2);
const empty = (value: CellValue): boolean => value === null || value === '';

/**
 * The order of `values` sorted ascending or descending, as indexes into them: numbers by size, texts by the locale's
 * order with digits read as numbers and case ignored, booleans false first. Equal values keep their order, and empty
 * values come last either way
 */
export function sortOrder(values: readonly CellValue[], descending: boolean, locale: string): number[] {
    let collator: Intl.Collator;
    try {
        collator = new Intl.Collator(locale, { sensitivity: 'base', numeric: true });
    } catch {
        collator = new Intl.Collator('en', { sensitivity: 'base', numeric: true });
    }
    const compare = (a: CellValue, b: CellValue): number => {
        const kinds = kindOf(a) - kindOf(b);
        if (kinds !== 0) return kinds;
        if (typeof a === 'number' && typeof b === 'number') return a - b;
        if (typeof a === 'string' && typeof b === 'string') return collator.compare(a, b);
        return Number(a) - Number(b);
    };
    return values
        .map((value, index) => ({ value, index }))
        .sort((a, b) => {
            const blank = Number(empty(a.value)) - Number(empty(b.value));
            if (blank !== 0) return blank;
            if (empty(a.value)) return a.index - b.index;
            const order = compare(a.value, b.value);
            return (descending ? -order : order) || a.index - b.index;
        })
        .map((entry) => entry.index);
}
