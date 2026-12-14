import { addressOf, areaOf, parseRange, rangeText } from './address.js';
import type { Area } from './address.js';
import type { CellValue, Computed } from './calc.js';
import { moveFormula, shiftFormula } from './formula.js';
import { cleanStyle } from './style.js';
import type { SheetStyle } from './style.js';

/**
 * One conditional format of a sheet: a range and what it shows. `compare` styles the cells that pass `test`, `formula`
 * the cells where a formula written for the range's first cell (moved for each cell, as a fill moves it) holds, `scale`
 * tints each number between two or three `colors` from the lowest to the highest, and `bar` draws a bar of `color` as
 * long as each number's share of the highest
 */
export interface ConditionalFormat {
    range: string;
    kind: 'compare' | 'formula' | 'scale' | 'bar';
    test?: string;
    value?: unknown;
    to?: unknown;
    formula?: string;
    style?: unknown;
    colors?: unknown;
    color?: unknown;
}

/** The tests of a `compare` format */
export const CONDITION_TESTS = [
    'greater', 'greaterOrEqual', 'less', 'lessOrEqual', 'equal', 'notEqual', 'between', 'notBetween',
    'contains', 'notContains', 'startsWith', 'endsWith', 'blank', 'notBlank', 'error', 'notError',
    'top', 'bottom', 'aboveAverage', 'belowAverage', 'duplicate', 'unique'
] as const;
/** The tests that compare with `value`, so a command without one takes the active cell's */
export const VALUE_TESTS: ReadonlySet<string> = new Set(['greater', 'greaterOrEqual', 'less', 'lessOrEqual', 'equal', 'notEqual', 'between', 'notBetween', 'contains', 'notContains', 'startsWith', 'endsWith']);
/** The tones of a scale's colours and a bar: the sheet's fills */
export const CONDITION_TONES = ['accent', 'danger', 'success', 'warning', 'info', 'neutral', 'data1', 'data2', 'data3', 'data4', 'data5', 'data6', 'data7', 'data8'] as const;
/** The style keys a conditional format may set */
const LOOK_KEYS = ['bold', 'italic', 'underline', 'strike', 'color', 'fill'] as const;
/** The style a format gets when it names none: a soft red fill with red text */
export const DEFAULT_LOOK: SheetStyle = { fill: 'danger', color: 'danger' };
/** The most cells one format's formula is checked for */
const MAX_CHECKS = 26_000;

/** What conditional formats show on one cell: style keys over its own, a scale's tint, a bar */
export interface Highlight {
    style?: SheetStyle;
    scale?: { from: string; to: string; at: number };
    bar?: { tone: string; at: number };
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isTone = (value: unknown): value is string => typeof value === 'string' && (CONDITION_TONES as readonly string[]).includes(value);

/** A format read from the node: undefined when its range, kind or parts are not ones the sheet knows */
export function formatOf(value: unknown): ConditionalFormat | undefined {
    if (!isRecord(value) || typeof value['range'] !== 'string') return undefined;
    const kind = value['kind'];
    if (kind === 'compare' && (CONDITION_TESTS as readonly string[]).includes(String(value['test']))) return value as unknown as ConditionalFormat;
    if (kind === 'formula' && typeof value['formula'] === 'string' && value['formula'].startsWith('=')) return value as unknown as ConditionalFormat;
    if (kind === 'scale' && Array.isArray(value['colors']) && value['colors'].length >= 2 && value['colors'].length <= 3 && value['colors'].every(isTone)) {
        return value as unknown as ConditionalFormat;
    }
    if (kind === 'bar' && isTone(value['color'])) return value as unknown as ConditionalFormat;
    return undefined;
}

/** The style keys of a format, only those it may set; the default look when it sets none */
function lookOf(format: ConditionalFormat): SheetStyle {
    const clean = cleanStyle(format.style) as Record<string, unknown>;
    const look: Record<string, unknown> = {};
    for (const key of LOOK_KEYS) if (clean[key] !== undefined) look[key] = clean[key];
    return Object.keys(look).length > 0 ? (look as SheetStyle) : DEFAULT_LOOK;
}

/** The area of a format's range on a sheet of that size, or undefined when it names none */
function areaIn(format: ConditionalFormat, columns: number, rows: number): Area | undefined {
    const range = parseRange(format.range, columns, rows);
    if (range === undefined) return undefined;
    const area = areaOf(range.from, range.to);
    return { top: area.top, left: area.left, bottom: Math.min(area.bottom, rows - 1), right: Math.min(area.right, columns - 1) };
}

function eachCell(area: Area, visit: (address: string, column: number, row: number) => void): void {
    for (let row = area.top; row <= area.bottom; row++) {
        for (let column = area.left; column <= area.right; column++) visit(addressOf({ column, row }), column, row);
    }
}

/** The formulas a sheet's `formula` formats need checked: each moved to a cell of its range */
export function formulaChecks(formats: Readonly<Record<string, unknown>>, columns: number, rows: number): { key: string; address: string; formula: string }[] {
    const checks: { key: string; address: string; formula: string }[] = [];
    for (const [key, value] of Object.entries(formats)) {
        const format = formatOf(value);
        if (format?.kind !== 'formula') continue;
        const area = areaIn(format, columns, rows);
        if (area === undefined || (area.bottom - area.top + 1) * (area.right - area.left + 1) > MAX_CHECKS) continue;
        eachCell(area, (address, column, row) => checks.push({ key, address, formula: moveFormula(format.formula as string, column - area.left, row - area.top) }));
    }
    return checks;
}

const NUMBER = /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?$/i;
const numberOf = (value: unknown): number | undefined =>
    typeof value === 'number' && Number.isFinite(value) ? value : typeof value === 'string' && NUMBER.test(value.trim()) ? Number(value.trim()) : undefined;
const textOf = (value: unknown): string => (value === null || value === undefined ? '' : String(value).toLowerCase());
const blank = (value: unknown): boolean => value === null || value === undefined || value === '';
const sameValue = (a: unknown, b: unknown): boolean => {
    const left = numberOf(a);
    const right = numberOf(b);
    return left !== undefined && right !== undefined ? left === right : textOf(a) === textOf(b);
};

/** The test of a `compare` format for the cells of its area, which `top`, the averages and duplicates read as a whole */
function compareTest(format: ConditionalFormat, values: readonly CellValue[]): (value: CellValue, error: boolean) => boolean {
    const target = numberOf(format.value);
    const other = numberOf(format.to);
    const numbers = values.map(numberOf).filter((item): item is number => item !== undefined);
    const needle = textOf(format.value);
    const numeric = (check: (value: number) => boolean) => (value: CellValue, error: boolean) => {
        const number = typeof value === 'number' ? value : undefined;
        return !error && number !== undefined && check(number);
    };
    switch (format.test) {
        case 'greater': return numeric((value) => target !== undefined && value > target);
        case 'greaterOrEqual': return numeric((value) => target !== undefined && value >= target);
        case 'less': return numeric((value) => target !== undefined && value < target);
        case 'lessOrEqual': return numeric((value) => target !== undefined && value <= target);
        case 'between':
        case 'notBetween': {
            if (target === undefined || other === undefined) return () => false;
            const [low, high] = target <= other ? [target, other] : [other, target];
            const inside = numeric((value) => value >= low && value <= high);
            return format.test === 'between' ? inside : (value, error) => !error && typeof value === 'number' && !inside(value, error);
        }
        case 'equal': return (value, error) => !error && !blank(value) && sameValue(value, format.value);
        case 'notEqual': return (value, error) => !error && !blank(value) && !sameValue(value, format.value);
        case 'contains': return (value, error) => !error && needle !== '' && textOf(value).includes(needle);
        case 'notContains': return (value, error) => !error && !blank(value) && !textOf(value).includes(needle);
        case 'startsWith': return (value, error) => !error && needle !== '' && textOf(value).startsWith(needle);
        case 'endsWith': return (value, error) => !error && needle !== '' && textOf(value).endsWith(needle);
        case 'blank': return (value, error) => !error && blank(value);
        case 'notBlank': return (value, error) => error || !blank(value);
        case 'error': return (_value, error) => error;
        case 'notError': return (_value, error) => !error;
        case 'top':
        case 'bottom': {
            const count = Math.max(1, Math.trunc(target ?? 10));
            const sorted = [...numbers].sort((a, b) => (format.test === 'top' ? b - a : a - b));
            const edge = sorted[Math.min(count, sorted.length) - 1];
            if (edge === undefined) return () => false;
            return numeric((value) => (format.test === 'top' ? value >= edge : value <= edge));
        }
        case 'aboveAverage':
        case 'belowAverage': {
            if (numbers.length === 0) return () => false;
            const mean = numbers.reduce((sum, item) => sum + item, 0) / numbers.length;
            return numeric((value) => (format.test === 'aboveAverage' ? value > mean : value < mean));
        }
        case 'duplicate':
        case 'unique': {
            const counts = new Map<string, number>();
            for (const value of values) if (!blank(value)) counts.set(textOf(value), (counts.get(textOf(value)) ?? 0) + 1);
            return (value, error) => !error && !blank(value) && ((counts.get(textOf(value)) ?? 0) > 1) === (format.test === 'duplicate');
        }
        default: return () => false;
    }
}

/**
 * What a sheet's conditional formats show, by address. Formats come in priority order: for each style key, and for the
 * scale and the bar, the first format that sets it on a cell wins. `holds` says whether a `formula` format's formula
 * holds at a cell (checked by recalculation from `formulaChecks`)
 */
export function highlightsOf(
    formats: Readonly<Record<string, unknown>>,
    computed: Computed,
    columns: number,
    rows: number,
    holds: (key: string, address: string) => boolean
): Map<string, Highlight> {
    const result = new Map<string, Highlight>();
    const at = (address: string): Highlight => {
        let highlight = result.get(address);
        if (highlight === undefined) {
            highlight = {};
            result.set(address, highlight);
        }
        return highlight;
    };
    const lay = (address: string, look: SheetStyle): void => {
        const highlight = at(address);
        highlight.style = { ...look, ...highlight.style };
    };
    for (const [key, value] of Object.entries(formats)) {
        const format = formatOf(value);
        if (format === undefined) continue;
        const area = areaIn(format, columns, rows);
        if (area === undefined) continue;
        const values: CellValue[] = [];
        eachCell(area, (address) => values.push(computed.errors.has(address) ? null : (computed.values[address] ?? null)));
        if (format.kind === 'compare' || format.kind === 'formula') {
            const look = lookOf(format);
            const test = format.kind === 'compare' ? compareTest(format, values) : (_value: CellValue, _error: boolean, address: string) => holds(key, address);
            eachCell(area, (address) => {
                if (test(computed.values[address] ?? null, computed.errors.has(address), address)) lay(address, look);
            });
            continue;
        }
        const numbers = values.map((item) => (typeof item === 'number' ? item : undefined));
        const present = numbers.filter((item): item is number => item !== undefined);
        if (present.length === 0) continue;
        const low = Math.min(...present);
        const high = Math.max(...present);
        eachCell(area, (address) => {
            const number = computed.errors.has(address) ? undefined : computed.values[address];
            if (typeof number !== 'number') return;
            const highlight = at(address);
            if (format.kind === 'bar') {
                if (highlight.bar !== undefined) return;
                const base = Math.min(0, low);
                const share = high === base ? 1 : (number - base) / (high - base);
                highlight.bar = { tone: format.color as string, at: Math.round(share * 100) };
                return;
            }
            if (highlight.scale !== undefined) return;
            const colors = format.colors as string[];
            const share = high === low ? 0 : (number - low) / (high - low);
            if (colors.length === 2) highlight.scale = { from: colors[0] as string, to: colors[1] as string, at: Math.round(share * 100) };
            else if (share <= 0.5) highlight.scale = { from: colors[0] as string, to: colors[1] as string, at: Math.round(share * 200) };
            else highlight.scale = { from: colors[1] as string, to: colors[2] as string, at: Math.round((share - 0.5) * 200) };
        });
    }
    return result;
}

/**
 * A range moved by lines inserted (`count` > 0) or deleted (< 0) at `at` along an axis: null when every line of it was
 * deleted, undefined when the text is not a range; a range that ends before a deleted block, or starts in it, keeps
 * what is left
 */
export function shiftRange(text: string, axis: 'rows' | 'columns', at: number, count: number, columns: number, rows: number): string | null | undefined {
    const range = parseRange(text, columns, rows);
    if (range === undefined) return undefined;
    const move = (index: number): number => (index < at ? index : count > 0 ? index + count : Math.max(at, index + count));
    const area = areaOf(range.from, range.to);
    const [first, last] = axis === 'rows' ? [area.top, area.bottom] : [area.left, area.right];
    if (count < 0 && first >= at && last < at - count) return null;
    const from = count < 0 && first >= at && first < at - count ? at : move(first);
    const to = count < 0 && last >= at && last < at - count ? at - 1 : move(last);
    const moved: Area = axis === 'rows' ? { ...area, top: from, bottom: Math.max(from, to) } : { ...area, left: from, right: Math.max(from, to) };
    return rangeText(range.kind, moved);
}

/**
 * A sheet's formats after rows or columns are inserted (a positive `count`) or deleted at `at`: each range moves or
 * shrinks with them, and a format whose whole range is deleted goes; a formula format's formula moves too
 */
export function shiftFormats(
    formats: Readonly<Record<string, unknown>>,
    axis: 'rows' | 'columns',
    at: number,
    count: number,
    columns: number,
    rows: number
): Record<string, unknown> {
    const next: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(formats)) {
        const format = formatOf(value);
        const range = format === undefined ? undefined : parseRange(format.range, columns, rows);
        if (format === undefined || range === undefined) {
            next[key] = value;
            continue;
        }
        const shifted = shiftRange(format.range, axis, at, count, columns, rows);
        if (shifted === null) continue;
        const kept: Record<string, unknown> = { ...(value as Record<string, unknown>), range: shifted ?? format.range };
        if (format.kind === 'formula') kept['formula'] = shiftFormula(format.formula as string, axis, at, count);
        next[key] = kept;
    }
    return next;
}
