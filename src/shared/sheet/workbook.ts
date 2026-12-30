import type { FolioSheet, FolioSheetCell, FolioSheetStyle, FolioWorkbook } from '@punyts/stateui-folio';
import { MAX_COLUMNS, MAX_ROWS, columnName, rowKey } from './address.js';
import { OFFICE_EPOCH_DAYS } from './office.js';
import type { SheetStyle } from './style.js';
import { MAX_DECIMALS } from './style.js';

const DAY_MS = 86_400_000;
/** The most rows and columns a read workbook may freeze, as the sheet allows */
const MAX_FROZEN_ROWS = 20;
const MAX_FROZEN_COLUMNS = 10;

/** True for a number format that shows a date or time: day, month, year or hour tokens outside quotes and brackets */
function isDateFormat(code: string): boolean {
    const bare = code.replace(/"[^"]*"|\[[^\]]*\]|\\./g, '');
    return /[dmyhs]/i.test(bare) && !/^[#0.,%E+-]+$/i.test(bare);
}

/** A workbook's day number as ISO text: a date, or a date and time when it has a part of a day */
function isoOfSerial(serial: number, timed: boolean): string {
    const at = new Date(Math.round((serial - OFFICE_EPOCH_DAYS) * DAY_MS));
    const date = at.toISOString().slice(0, 10);
    return timed && serial % 1 !== 0 ? `${date} ${at.toISOString().slice(11, 16)}` : date;
}

/**
 * What the sheet takes as typed for a read cell: its value as text (a number in a date format as an ISO date, a
 * boolean as TRUE or FALSE), or the error it shows. A formula's value is entered, not the formula: a file's formulas
 * are not run, as with CSV, and a text starting with `=` is kept as text
 */
export function cellInputOf(cell: FolioSheetCell): string {
    if (cell.error !== undefined) return cell.error;
    const { value } = cell;
    if (value === null) return '';
    if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
    if (typeof value === 'number') {
        const format = cell.style?.numberFormat;
        return format !== undefined && isDateFormat(format) ? isoOfSerial(value, /[hs]/i.test(format.replace(/"[^"]*"/g, ''))) : String(value);
    }
    return value.startsWith('=') ? `'${value}` : value;
}

/**
 * A read cell's style as the sheet's: its flags, alignment and borders, and its number format as the closest of the
 * sheet's (percent, currency, date, text, number with its decimals). Colours are left out: the sheet draws only theme
 * colours
 */
export function sheetStyleOf(style: FolioSheetStyle | undefined): SheetStyle {
    if (style === undefined) return {};
    const out: SheetStyle = {};
    if (style.bold) out.bold = true;
    if (style.italic) out.italic = true;
    if (style.underline) out.underline = true;
    if (style.strike) out.strike = true;
    if (style.wrap) out.wrap = true;
    if (style.align !== undefined) out.align = style.align;
    if (style.valign !== undefined) out.valign = style.valign;
    if (style.size !== undefined) out.size = style.size <= 9 ? 'sm' : style.size >= 13 ? 'lg' : 'md';
    for (const side of ['borderTop', 'borderRight', 'borderBottom', 'borderLeft'] as const) {
        const line = style[side];
        if (line !== undefined) out[side] = line;
    }
    const code = style.numberFormat;
    if (code !== undefined && code !== 'General') {
        const decimals = /\.(0+)/.exec(code)?.[1]?.length;
        if (code === '@') out.format = 'text';
        else if (isDateFormat(code)) out.format = 'date';
        else if (code.includes('%')) out.format = 'percent';
        else if (/[$€£¥]|\[\$/.test(code)) out.format = 'currency';
        else if (/[0#]/.test(code)) out.format = 'number';
        if (decimals !== undefined && out.format !== 'date' && out.format !== 'text') out.decimals = Math.min(decimals, MAX_DECIMALS);
    }
    if (out.size === 'md') delete out.size;
    return out;
}

/** One sheet's page as the sheet keeps it: cells by address, column widths and row heights, counts and frozen panes */
export interface SheetPage {
    name: string;
    cells: Record<string, { input: string; style?: SheetStyle }>;
    columns?: Record<string, { width: number }>;
    rows?: Record<string, { height: number }>;
    rowCount: number;
    columnCount: number;
    frozenRows?: number;
    frozenColumns?: number;
}

/** A read sheet as a page, cut to the sheet's limits (`MAX_ROWS` rows, `MAX_COLUMNS` columns) */
export function sheetPageOf(sheet: FolioSheet): SheetPage {
    const cells: SheetPage['cells'] = {};
    let bottom = 0;
    let right = 0;
    for (const cell of sheet.cells) {
        if (cell.row >= MAX_ROWS || cell.column >= MAX_COLUMNS) continue;
        const input = cellInputOf(cell);
        const style = sheetStyleOf(cell.style);
        const styled = Object.keys(style).length > 0;
        if (input === '' && !styled) continue;
        cells[`${columnName(cell.column)}${cell.row + 1}`] = { input, ...(styled && { style }) };
        bottom = Math.max(bottom, cell.row + 1);
        right = Math.max(right, cell.column + 1);
    }
    const columns: Record<string, { width: number }> = {};
    for (const [column, width] of Object.entries(sheet.widths ?? {})) {
        if (Number(column) < MAX_COLUMNS && width > 0) columns[columnName(Number(column))] = { width: Math.round(width) };
    }
    const rows: Record<string, { height: number }> = {};
    for (const [row, height] of Object.entries(sheet.heights ?? {})) {
        if (Number(row) < MAX_ROWS && height > 0) rows[rowKey(Number(row))] = { height: Math.round(height) };
    }
    const frozenRows = Math.min(sheet.frozen?.rows ?? 0, MAX_FROZEN_ROWS);
    const frozenColumns = Math.min(sheet.frozen?.columns ?? 0, MAX_FROZEN_COLUMNS);
    return {
        name: sheet.name,
        cells,
        ...(Object.keys(columns).length > 0 && { columns }),
        ...(Object.keys(rows).length > 0 && { rows }),
        rowCount: Math.max(50, Math.min(MAX_ROWS, bottom + 10)),
        columnCount: Math.max(12, Math.min(MAX_COLUMNS, right + 2)),
        ...(frozenRows > 0 && { frozenRows }),
        ...(frozenColumns > 0 && { frozenColumns })
    };
}

/** A read workbook as the sheet's `sheets`: its pages keyed s1, s2… in tab order */
export function sheetPagesOf(workbook: FolioWorkbook): Record<string, SheetPage> {
    return Object.fromEntries(workbook.sheets.map((sheet, index) => [`s${index + 1}`, sheetPageOf(sheet)]));
}
