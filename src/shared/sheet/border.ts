/** The border commands: which lines of the selection to draw, thin unless the name says thick, or none to remove them */
export const BORDER_COMMANDS = ['all', 'outline', 'inside', 'top', 'bottom', 'left', 'right', 'thickOutline', 'thickBottom', 'none'] as const;
export type BorderCommand = (typeof BORDER_COMMANDS)[number];

/** The four sides of a cell's border, each `thin` or `thick` */
export const BORDER_SIDES = ['borderTop', 'borderRight', 'borderBottom', 'borderLeft'] as const;
export type BorderSide = (typeof BORDER_SIDES)[number];
/** The sides a border command writes: a weight draws the side, null removes it */
export type BorderPatch = Partial<Record<BorderSide, 'thin' | 'thick' | null>>;

/** The style patches a border command makes: cells by `column,row`, rows and columns by index */
export interface BorderWrites {
    cells: Map<string, BorderPatch>;
    rows: Map<number, BorderPatch>;
    columns: Map<number, BorderPatch>;
}

interface Box {
    left: number;
    right: number;
    top: number;
    bottom: number;
}

type Target = 'cells' | 'rows' | 'columns';

/**
 * The style patches that draw a border command over a selection. A line between two cells is drawn by one of them
 * (the lower or later cell inside the selection, the edge cell on its outline), and the facing side of the other is
 * removed, so no line is drawn twice. Whole rows take their horizontal lines as row styles, whole columns (and the
 * whole sheet) their vertical lines as column styles; the lines along them are styles of every row or column too, and
 * only the outline across them is written to the edge cells.
 */
export function borderWrites(command: BorderCommand, kind: 'cells' | 'rows' | 'columns' | 'all', box: Box, size: { columns: number; rows: number }): BorderWrites {
    const weight = command === 'none' ? null : command.startsWith('thick') ? 'thick' : 'thin';
    const lines = command === 'thickOutline' ? 'outline' : command === 'thickBottom' ? 'bottom' : command;
    const every = lines === 'all' || lines === 'none';
    const outer = {
        top: every || lines === 'outline' || lines === 'top',
        bottom: every || lines === 'outline' || lines === 'bottom',
        left: every || lines === 'outline' || lines === 'left',
        right: every || lines === 'outline' || lines === 'right'
    };
    const inner = every || lines === 'inside';
    const across: Target = kind === 'rows' ? 'rows' : 'cells';
    const along: Target = kind === 'columns' || kind === 'all' ? 'columns' : 'cells';
    const writes: BorderWrites = { cells: new Map(), rows: new Map(), columns: new Map() };
    const clears: BorderWrites = { cells: new Map(), rows: new Map(), columns: new Map() };
    const put = (into: BorderWrites, target: Target, column: number, row: number, side: BorderSide, value: 'thin' | 'thick' | null): void => {
        if (column < 0 || row < 0 || column >= size.columns || row >= size.rows) return;
        const map = into[target] as Map<string | number, BorderPatch>;
        const key = target === 'cells' ? `${column},${row}` : target === 'rows' ? row : column;
        map.set(key, { ...map.get(key), [side]: value });
    };
    // a horizontal line above row y (or below the last row when y is past it), from the left column to the right
    const horizontal = (y: number, edge: boolean): void => {
        const below = y <= box.bottom;
        const at = below ? y : box.bottom;
        const side: BorderSide = below ? 'borderTop' : 'borderBottom';
        const other = below ? y - 1 : box.bottom + 1;
        const facing: BorderSide = below ? 'borderBottom' : 'borderTop';
        if (across === 'rows') {
            put(writes, 'rows', 0, at, side, weight);
            put(clears, 'rows', 0, other, facing, null);
        } else if (along === 'columns' && !edge) {
            for (let column = box.left; column <= box.right; column++) {
                put(writes, 'columns', column, 0, 'borderTop', weight);
                put(clears, 'columns', column, 0, 'borderBottom', null);
            }
        } else {
            for (let column = box.left; column <= box.right; column++) {
                put(writes, 'cells', column, at, side, weight);
                put(clears, 'cells', column, other, facing, null);
            }
        }
    };
    // a vertical line before column x (or after the last column when x is past it), from the top row to the bottom
    const vertical = (x: number, edge: boolean): void => {
        const after = x <= box.right;
        const at = after ? x : box.right;
        const side: BorderSide = after ? 'borderLeft' : 'borderRight';
        const other = after ? x - 1 : box.right + 1;
        const facing: BorderSide = after ? 'borderRight' : 'borderLeft';
        if (along === 'columns') {
            put(writes, 'columns', at, 0, side, weight);
            put(clears, 'columns', other, 0, facing, null);
        } else if (across === 'rows' && !edge) {
            for (let row = box.top; row <= box.bottom; row++) {
                put(writes, 'rows', 0, row, 'borderLeft', weight);
                put(clears, 'rows', 0, row, 'borderRight', null);
            }
        } else {
            for (let row = box.top; row <= box.bottom; row++) {
                put(writes, 'cells', at, row, side, weight);
                put(clears, 'cells', other, row, facing, null);
            }
        }
    };
    if (outer.top) horizontal(box.top, true);
    if (inner) for (let y = box.top + 1; y <= box.bottom; y++) horizontal(y, false);
    if (outer.bottom) horizontal(box.bottom + 1, true);
    if (outer.left) vertical(box.left, true);
    if (inner) for (let x = box.left + 1; x <= box.right; x++) vertical(x, false);
    if (outer.right) vertical(box.right + 1, true);
    // a side drawn wins over the same side removed as another line's facing side
    for (const target of ['cells', 'rows', 'columns'] as const) {
        const merged = clears[target] as Map<string | number, BorderPatch>;
        for (const [key, patch] of writes[target] as Map<string | number, BorderPatch>) merged.set(key, { ...merged.get(key), ...patch });
    }
    return clears;
}
