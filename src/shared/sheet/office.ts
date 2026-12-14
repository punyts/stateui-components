import type { FolioConditionalFormat, FolioConditionalStyle } from '@punyts/stateui-folio';
import { areaOf, parseRange, rangeText } from './address.js';
import { DEFAULT_LOOK, formatOf } from './conditional.js';
import { isFormula } from './formula.js';
import type { SheetStyle } from './style.js';
import { cleanStyle, defaultDecimals } from './style.js';

/**
 * The sheet functions a spreadsheet program has by the same name and arguments. A formula calling any other is
 * exported as its value alone
 */
const OFFICE_FUNCTIONS = new Set([
    'sum', 'min', 'max', 'average', 'median', 'product', 'count', 'counta', 'if', 'and', 'or', 'not', 'concat', 'mod', 'power',
    'sumif', 'sumifs', 'countif', 'countifs', 'averageif', 'averageifs', 'match', 'index', 'vlookup', 'xlookup',
    'today', 'date', 'year', 'month', 'day', 'weekday', 'days', 'edate', 'eomonth', 'abs', 'sqrt', 'sin', 'cos', 'lower', 'upper', 'trim',
    'round', 'hlookup', 'iferror', 'ifna', 'iserror', 'isna', 'isblank', 'isnumber', 'istext', 'islogical', 'left', 'right', 'mid', 'len',
    'find', 'search', 'substitute', 'replace', 'proper', 'rept', 'exact', 'value', 'text', 'textjoin', 'sumproduct', 'roundup',
    'rounddown', 'int', 'rank', 'countblank', 'now', 'time', 'hour', 'minute', 'networkdays'
]);

/** A text in single or double quotes, an operator the translation rewrites, a name, a number, or any other character */
const TOKEN = /(?:[A-Za-z_][A-Za-z0-9_]*|'[^'!\\]+')!\$?[A-Za-z]{1,2}\$?\d{1,4}|'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|==|!=|<>|<=|>=|\*\*|[A-Za-z_$][A-Za-z0-9_$]*|\d+(?:\.\d+)?(?:e[-+]?\d+)?|\s+|./gi;
/** The characters a formula may hold outside quotes and still be read the same by a spreadsheet program */
const SAFE = /^[-+*/(),:<>=\s]$/;

/**
 * A formula of the sheet as a spreadsheet program writes it (`SUM(B2:B9)/$E$8`, without the `=`), or undefined when it
 * holds anything the two read differently: a function the program lacks, a path, a list, `?`, `!` (but in a reference to
 * another sheet, `Costs!B2`), `%`, `&&` or `||`.
 * `==` becomes `=`, `!=` becomes `<>`, `**` becomes `^`, texts move to double quotes and names to capitals
 */
export function officeFormula(input: string): string | undefined {
    if (!isFormula(input)) return undefined;
    let result = '';
    const tokens = input.slice(1).match(TOKEN) ?? [];
    for (let index = 0; index < tokens.length; index++) {
        const token = tokens[index] as string;
        const qualified = /^(.+!)(\$?[A-Za-z]{1,2}\$?\d{1,4})$/.exec(token);
        if (qualified !== null) result += `${qualified[1] as string}${(qualified[2] as string).toUpperCase()}`;
        else if (token.startsWith("'") || token.startsWith('"')) {
            const inner = token.slice(1, -1).replace(/\\(.)/g, '$1');
            result += `"${inner.replace(/"/g, '""')}"`;
        } else if (token === '==') result += '=';
        else if (token === '!=' || token === '<>') result += '<>';
        else if (token === '**') result += '^';
        else if (token === '<=' || token === '>=') result += token;
        else if (/^[A-Za-z_$]/.test(token)) {
            const lower = token.toLowerCase();
            const next = tokens.slice(index + 1).find((item) => item.trim() !== '');
            if (next === '(') {
                if (!OFFICE_FUNCTIONS.has(lower)) return undefined;
                result += token.toUpperCase();
            } else if (lower === 'true' || lower === 'false') result += token.toUpperCase();
            else if (/^\$?[A-Za-z]{1,2}\$?\d{1,4}$/.test(token)) result += token.toUpperCase();
            else return undefined;
        } else if (/^\d/.test(token)) result += token;
        else if (SAFE.test(token) || /^\s+$/.test(token)) result += token;
        else return undefined;
    }
    return result.trim() === '' ? undefined : result.trim();
}

/** The sheet's errors as a spreadsheet program writes them */
export const OFFICE_ERRORS: Readonly<Record<string, string>> = {
    '#ERROR': '#VALUE!',
    '#REF': '#REF!',
    '#CYCLE': '#REF!',
    '#NUM': '#NUM!',
    '#VALUE': '#VALUE!',
    '#N/A': '#N/A'
};

/** The days between the spreadsheet programs' day zero (30 December 1899) and 1 January 1970 */
export const OFFICE_EPOCH_DAYS = 25569;

/**
 * The number format code of a style for a spreadsheet program: `#,##0.00` for number, the currency's symbol in quotes
 * before it for currency, `0.0%` for percent, `yyyy-mm-dd` for date, `@` for text; general with set decimals gives
 * `0.000`. Undefined for general without decimals
 */
export function officeNumberFormat(style: SheetStyle, currencySymbol: string): string | undefined {
    const format = style.format ?? 'general';
    const decimals = style.decimals ?? defaultDecimals(format);
    const fraction = decimals > 0 ? `.${'0'.repeat(decimals)}` : '';
    if (format === 'text') return '@';
    if (format === 'date') return 'yyyy-mm-dd';
    if (format === 'number') return `#,##0${fraction}`;
    if (format === 'percent') return `0${fraction}%`;
    if (format === 'currency') return `"${currencySymbol.replace(/"/g, '')}"#,##0${fraction}`;
    return style.decimals === undefined ? undefined : `0${fraction}`;
}

/**
 * A computed CSS colour as six hex digits after `#`: `#rgb`, `#rrggbb`, `rgb()`/`rgba()` and `color(srgb …)` are read,
 * a colour with transparency is laid over `under`. Undefined for anything else
 */
export function hexOfColor(text: string, under = '#ffffff'): string | undefined {
    const value = text.trim().toLowerCase();
    const hex = (parts: number[]): string => `#${parts.map((part) => Math.round(Math.min(255, Math.max(0, part))).toString(16).padStart(2, '0')).join('')}`;
    let rgb: number[] | undefined;
    let alpha = 1;
    const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(value);
    const long = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/.exec(value);
    const functional = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(value);
    const srgb = /^color\(srgb\s+([\d.e-]+)\s+([\d.e-]+)\s+([\d.e-]+)(?:\s*\/\s*([\d.]+%?))?\s*\)$/.exec(value);
    const alphaOf = (part: string | undefined): number => (part === undefined ? 1 : part.endsWith('%') ? Number(part.slice(0, -1)) / 100 : Number(part));
    if (short !== null) rgb = short.slice(1, 4).map((part) => parseInt(`${part}${part}`, 16));
    else if (long !== null) rgb = long.slice(1, 4).map((part) => parseInt(part, 16));
    else if (functional !== null) {
        rgb = functional.slice(1, 4).map(Number);
        alpha = alphaOf(functional[4]);
    } else if (srgb !== null) {
        rgb = srgb.slice(1, 4).map((part) => Number(part) * 255);
        alpha = alphaOf(srgb[4]);
    }
    if (rgb === undefined || rgb.some((part) => !Number.isFinite(part))) return undefined;
    if (alpha < 1) {
        const base = hexOfColor(under) ?? '#ffffff';
        const back = [1, 3, 5].map((at) => parseInt(base.slice(at, at + 2), 16));
        rgb = rgb.map((part, index) => part * alpha + (back[index] as number) * (1 - alpha));
    }
    return hex(rgb);
}

const OFFICE_OPERATORS: Readonly<Record<string, FolioConditionalFormat['operator']>> = {
    greater: 'greaterThan', greaterOrEqual: 'greaterThanOrEqual', less: 'lessThan', lessOrEqual: 'lessThanOrEqual',
    equal: 'equal', notEqual: 'notEqual', between: 'between', notBetween: 'notBetween'
};
const OFFICE_TEXT_RULES: Readonly<Record<string, FolioConditionalFormat['rule']>> = {
    contains: 'containsText', notContains: 'notContainsText', startsWith: 'beginsWith', endsWith: 'endsWith',
    blank: 'containsBlanks', notBlank: 'notContainsBlanks', error: 'containsErrors', notError: 'notContainsErrors',
    duplicate: 'duplicateValues', unique: 'uniqueValues'
};
/** A value a conditional format compares with, as a spreadsheet program's formula writes it */
const officeLiteral = (value: unknown): string =>
    typeof value === 'number' ? String(value) : typeof value === 'boolean' ? (value ? 'TRUE' : 'FALSE') : `"${String(value ?? '').replace(/"/g, '""')}"`;

/**
 * A sheet's conditional formats as a workbook writes them, in priority order: ranges as cell ranges, tones as the hex
 * colours `tone` reads from the theme, and a formula format only when its formula reads the same in a spreadsheet program
 */
export function officeConditionalFormats(
    formats: Readonly<Record<string, unknown>>,
    columns: number,
    rows: number,
    tone: (key: 'color' | 'fill', tone: string) => string | undefined
): FolioConditionalFormat[] {
    const written: FolioConditionalFormat[] = [];
    for (const value of Object.values(formats)) {
        const format = formatOf(value);
        const range = format === undefined ? undefined : parseRange(format.range, columns, rows);
        if (format === undefined || range === undefined) continue;
        const box = areaOf(range.from, range.to);
        const cells = rangeText('cells', { ...box, bottom: Math.min(box.bottom, rows - 1), right: Math.min(box.right, columns - 1) });
        if (format.kind === 'scale') {
            const colors = (format.colors as string[]).map((item) => tone('fill', item)).filter((item): item is string => item !== undefined);
            if (colors.length >= 2) written.push({ range: cells, rule: 'colorScale', colors });
            continue;
        }
        if (format.kind === 'bar') {
            const color = tone('color', format.color === 'neutral' ? 'muted' : (format.color as string));
            if (color !== undefined) written.push({ range: cells, rule: 'dataBar', colors: [color] });
            continue;
        }
        const look = cleanStyle(format.style) as Record<string, unknown>;
        const keys = ['bold', 'italic', 'underline', 'strike', 'color', 'fill'].filter((key) => look[key] !== undefined);
        const own = keys.length > 0 ? look : (DEFAULT_LOOK as Record<string, unknown>);
        const style: FolioConditionalStyle = {
            ...(own['bold'] === true && { bold: true }),
            ...(own['italic'] === true && { italic: true }),
            ...(own['underline'] === true && { underline: true }),
            ...(own['strike'] === true && { strike: true })
        };
        const color = typeof own['color'] === 'string' ? tone('color', own['color']) : undefined;
        const fill = typeof own['fill'] === 'string' && own['fill'] !== 'none' ? tone('fill', own['fill']) : undefined;
        if (color !== undefined) style.color = color;
        if (fill !== undefined) style.fill = fill;
        if (format.kind === 'formula') {
            const formula = officeFormula(format.formula as string);
            if (formula !== undefined) written.push({ range: cells, rule: 'expression', formulas: [formula], style });
            continue;
        }
        const test = format.test as string;
        const operator = OFFICE_OPERATORS[test];
        const textRule = OFFICE_TEXT_RULES[test];
        if (operator !== undefined) {
            written.push({ range: cells, rule: 'cellIs', operator, formulas: [officeLiteral(format.value), ...(format.to === undefined ? [] : [officeLiteral(format.to)])], style });
        } else if (textRule !== undefined) {
            written.push({ range: cells, rule: textRule, ...(format.value !== undefined && { text: String(format.value) }), style });
        } else if (test === 'top' || test === 'bottom') {
            written.push({ range: cells, rule: 'top10', rank: Math.max(1, Math.trunc(Number(format.value ?? 10)) || 10), bottom: test === 'bottom', style });
        } else if (test === 'aboveAverage' || test === 'belowAverage') {
            written.push({ range: cells, rule: 'aboveAverage', below: test === 'belowAverage', style });
        }
    }
    return written;
}
