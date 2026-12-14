import Expression from '@punyts/expression';
import type { CompiledExpression } from '@punyts/expression';
import { BASIC_FUNCTIONS } from '@punyts/stateui-app/core';
import { addressOf, parseAddress } from './address.js';
import type { Cell } from './address.js';
import { isFormula, translateFormula } from './formula.js';

/** A cell's computed value; an error is one of `SHEET_ERRORS` */
export type CellValue = number | string | boolean | null;

/** The errors a cell can show */
export const SHEET_ERRORS = ['#ERROR', '#REF', '#CYCLE', '#NUM', '#VALUE', '#N/A'] as const;
export type SheetError = (typeof SHEET_ERRORS)[number];

/** What a sheet holds at one address */
export interface SheetCell {
    input?: unknown;
    style?: unknown;
}

/** The computed sheet: each non-empty value by address, and the addresses that hold an error */
export interface Computed {
    values: Record<string, CellValue>;
    errors: Set<string>;
    /** Whether each formula `computeWorkbook` was asked to check on this sheet holds: true, no error */
    checks?: boolean[];
}

/** Every number in the arguments, one level of lists flattened, so `sum(A1, B1:B3)` adds all four */
function numbersOf(args: readonly unknown[]): number[] {
    return args.flatMap((item) => (Array.isArray(item) ? item : [item])).filter((item): item is number => typeof item === 'number' && Number.isFinite(item));
}
const flat = (args: readonly unknown[]): unknown[] => args.flatMap((item) => (Array.isArray(item) ? item : [item]));
const truthy = (value: unknown): boolean => (Array.isArray(value) ? value.some(Boolean) : Boolean(value));

const NUMBER = /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?$/i;

/** Thrown by a sheet function to give its formula an error, such as `#N/A` for a lookup that finds nothing */
class SheetFailure extends Error {
    constructor(readonly code: SheetError) {
        super(code);
    }
}

/** How many columns each range value of the formula being run spans, for the lookups that read it as a table */
const widths = new WeakMap<readonly unknown[], number>();
const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : [value]);
const widthOf = (value: unknown): number => (Array.isArray(value) ? (widths.get(value) ?? 1) : 1);

const CRITERION = /^(>=|<=|<>|=|<|>)?([\s\S]*)$/;
const lowerText = (value: unknown): string => (value === null || value === undefined ? '' : String(value).toLowerCase());
const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, (char) => `\\${char}`);

/** A text pattern with `*` (any run) and `?` (any one character), `~` escaping either, as a regular expression's source */
function wildcardSource(pattern: string): string {
    let source = '';
    for (let index = 0; index < pattern.length; index++) {
        const char = pattern[index] as string;
        if (char === '~' && index + 1 < pattern.length) source += escapeRegExp(pattern[++index] as string);
        else if (char === '*') source += '[\\s\\S]*';
        else if (char === '?') source += '[\\s\\S]';
        else source += escapeRegExp(char);
    }
    return source;
}
/** A wildcard pattern matching a whole text, case-blind */
const wildcard = (pattern: string): RegExp => new RegExp(`^${wildcardSource(pattern)}$`, 'i');

/**
 * The test a criterion of `sumif`, `countif` and the like makes: a number or boolean matches itself; a text matches
 * case-blind with `*` and `?` wildcards, or compares when it starts with `>`, `<`, `>=`, `<=`, `=` or `<>`
 */
export function matcher(criterion: unknown): (value: unknown) => boolean {
    if (typeof criterion === 'number' || typeof criterion === 'boolean') return (value) => value === criterion;
    const [, operator = '', operand = ''] = CRITERION.exec(lowerText(criterion)) ?? [];
    const trimmed = operand.trim();
    if (NUMBER.test(trimmed)) {
        const target = Number(trimmed);
        const compare: Record<string, (value: number) => boolean> = {
            '': (value) => value === target,
            '=': (value) => value === target,
            '<>': (value) => value !== target,
            '<': (value) => value < target,
            '<=': (value) => value <= target,
            '>': (value) => value > target,
            '>=': (value) => value >= target
        };
        const test = compare[operator] as (value: number) => boolean;
        return (value) => (typeof value === 'number' ? test(value) : operator === '<>');
    }
    if (operator === '<' || operator === '<=' || operator === '>' || operator === '>=') {
        return (value) => {
            if (typeof value !== 'string') return false;
            const order = value.toLowerCase().localeCompare(operand);
            return operator === '<' ? order < 0 : operator === '<=' ? order <= 0 : operator === '>' ? order > 0 : order >= 0;
        };
    }
    const pattern = wildcard(operand);
    const matches = (value: unknown): boolean => (operand === '' ? value === null || value === undefined || value === '' : pattern.test(lowerText(value)));
    return operator === '<>' ? (value) => !matches(value) : matches;
}

/** The values of `target` at the places where every range of `pairs` (a range, then its criterion) meets its criterion */
function picked(target: unknown, pairs: readonly unknown[]): unknown[] {
    const values = listOf(target);
    const tests: { items: unknown[]; test: (value: unknown) => boolean }[] = [];
    for (let index = 0; index + 1 < pairs.length; index += 2) tests.push({ items: listOf(pairs[index]), test: matcher(pairs[index + 1]) });
    if (tests.some(({ items }) => items.length !== values.length)) throw new SheetFailure('#VALUE');
    return values.filter((_value, index) => tests.every(({ items, test }) => test(items[index])));
}

const total = (items: readonly number[]): number => items.reduce((sum, item) => sum + item, 0);
const mean = (items: readonly number[]): number => (items.length === 0 ? NaN : total(items) / items.length);

/** Whether two cell values are the same for a lookup: numbers and booleans exactly, texts case-blind */
const sameValue = (a: unknown, b: unknown): boolean => (typeof a === 'string' && typeof b === 'string' ? a.toLowerCase() === b.toLowerCase() : a === b);
/** The order of two cell values of one kind for an approximate lookup; undefined when they are not comparable */
function order(a: unknown, b: unknown): number | undefined {
    if (typeof a === 'number' && typeof b === 'number') return a - b;
    if (typeof a === 'string' && typeof b === 'string') return a.toLowerCase().localeCompare(b.toLowerCase());
    return undefined;
}

/**
 * The 1-based place of `value` in `items`: the first equal one (type 0), the last at or below it in ascending items
 * (1), or the last at or above it in descending items (-1); `#N/A` when there is none
 */
function placeOf(value: unknown, items: readonly unknown[], type: number): number {
    if (type === 0) {
        const found = items.findIndex((item) => sameValue(item, value));
        if (found < 0) throw new SheetFailure('#N/A');
        return found + 1;
    }
    let best = -1;
    for (let index = 0; index < items.length; index++) {
        const compared = order(items[index], value);
        if (compared === undefined) continue;
        if (type > 0 ? compared > 0 : compared < 0) break;
        best = index;
    }
    if (best < 0) throw new SheetFailure('#N/A');
    return best + 1;
}

/** The error a trapped argument carries to `iferror`, `ifna`, `iserror` and `isna` in place of its value */
class TrappedError {
    constructor(readonly code: SheetError) {}
}
/** The function names whose first argument the sheet evaluates on its own, so an error there reaches the function */
const TRAPS: ReadonlySet<string> = new Set(['iferror', 'ifna', 'iserror', 'isna']);

/** A cell value as a text function reads it: empty for nothing, `TRUE` and `FALSE` for booleans */
const textOf = (value: unknown): string => (value === null || value === undefined ? '' : typeof value === 'boolean' ? (value ? 'TRUE' : 'FALSE') : String(value));
/** A whole count argument of a text function, at least `least`, else `#VALUE` */
function countOf(value: unknown, fallback: number, least = 0): number {
    const count = value === undefined ? fallback : Math.trunc(Number(value));
    if (!Number.isFinite(count) || count < least) throw new SheetFailure('#VALUE');
    return count;
}
const blank = (value: unknown): boolean => value === null || value === undefined || value === '';
const MAX_TEXT = 32_767;

const DAY_MS = 86_400_000;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}/;
/** A date as a whole number of days since 1970-01-01, from such a number or an ISO date text */
function dayOf(value: unknown): number {
    if (typeof value === 'number' && Number.isFinite(value)) return Math.floor(value);
    if (typeof value === 'string' && ISO_DAY.test(value)) {
        const time = Date.parse(value.length === 10 ? `${value}T00:00:00Z` : value);
        if (Number.isFinite(time)) return Math.floor(time / DAY_MS);
    }
    throw new SheetFailure('#VALUE');
}
const dateOf = (value: unknown): Date => new Date(dayOf(value) * DAY_MS);
/** The time of day as a fraction of a day: a number's part after its whole days, or an ISO date and time text's */
function timeOf(value: unknown): number {
    if (typeof value === 'number' && Number.isFinite(value)) return value - Math.floor(value);
    if (typeof value === 'string' && ISO_DAY.test(value)) {
        const time = Date.parse(value.length === 10 ? `${value}T00:00:00Z` : value);
        if (Number.isFinite(time)) return (((time % DAY_MS) + DAY_MS) % DAY_MS) / DAY_MS;
    }
    throw new SheetFailure('#VALUE');
}

const DATE_PART = /yyyy|yy|mm|m|dd|d/gi;
const NUMBER_PART = /[#0][#0,]*(?:\.[#0]+)?|\.[#0]+/;
/**
 * A value written by a format code, as `text` writes it: a date code of `yyyy`, `yy`, `mm`, `m`, `dd` and `d`, or a
 * number code such as `0.00`, `#,##0` or `0%` with any text around it (`$#,##0.00`), in English digits
 */
function formatText(value: unknown, format: unknown): string {
    const code = textOf(format);
    if (/[yd]/i.test(code)) {
        const date = dateOf(value);
        const two = (part: number): string => String(part).padStart(2, '0');
        return code.replace(DATE_PART, (part) => {
            const lower = part.toLowerCase();
            if (lower === 'yyyy') return String(date.getUTCFullYear());
            if (lower === 'yy') return two(date.getUTCFullYear() % 100);
            if (lower === 'mm') return two(date.getUTCMonth() + 1);
            if (lower === 'm') return String(date.getUTCMonth() + 1);
            if (lower === 'dd') return two(date.getUTCDate());
            return String(date.getUTCDate());
        });
    }
    const number = typeof value === 'number' ? value : typeof value === 'string' && NUMBER.test(value.trim()) ? Number(value.trim()) : undefined;
    const core = NUMBER_PART.exec(code);
    if (number === undefined || core === null) return textOf(value);
    const [whole = '', fraction = ''] = core[0].split('.');
    const zeros = (fraction.match(/0/g) ?? []).length;
    const text = new Intl.NumberFormat('en-US', {
        minimumIntegerDigits: Math.max(1, (whole.match(/0/g) ?? []).length),
        minimumFractionDigits: zeros,
        maximumFractionDigits: fraction.length,
        useGrouping: whole.includes(',')
    }).format(code.includes('%') ? number * 100 : number);
    const unquote = (part: string): string => part.replace(/"([^"]*)"/g, '$1');
    return `${unquote(code.slice(0, core.index))}${text}${unquote(code.slice(core.index + core[0].length))}`;
}

/** Each day from one date to another, both included, Monday to Friday and not among `holidays`; negative when backwards */
function workdays(start: unknown, end: unknown, holidays: unknown): number {
    const from = dayOf(start);
    const to = dayOf(end);
    if (Math.abs(to - from) > 100_000) throw new SheetFailure('#NUM');
    const off = new Set(holidays === undefined ? [] : flat([holidays]).filter((item) => !blank(item)).map(dayOf));
    let count = 0;
    for (let day = Math.min(from, to); day <= Math.max(from, to); day++) {
        // day 0, 1970-01-01, was a Thursday
        const weekday = (((day + 4) % 7) + 7) % 7;
        if (weekday !== 0 && weekday !== 6 && !off.has(day)) count += 1;
    }
    return to < from ? -count : count;
}
const dayFrom = (year: number, month: number, day: number): number => Math.floor(Date.UTC(year, month, day) / DAY_MS);
/** A date moved by whole months, keeping its day or, past the new month's end, taking the last day */
function addMonths(value: unknown, months: unknown): Date {
    const date = dateOf(value);
    const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + Math.trunc(Number(months)), 1));
    const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
    target.setUTCDate(Math.min(date.getUTCDate(), last));
    return target;
}

/**
 * The functions a formula calls beyond the logic library's: the familiar spreadsheet ones. `sum`, `min` and `max`
 * take several values or lists here, as a spreadsheet's do; with one list they are the library's
 */
export const SHEET_FUNCTIONS: Readonly<Record<string, (...args: unknown[]) => unknown>> = {
    sum: (...args) => numbersOf(args).reduce((total, item) => total + item, 0),
    min: (...args) => (numbersOf(args).length === 0 ? 0 : Math.min(...numbersOf(args))),
    max: (...args) => (numbersOf(args).length === 0 ? 0 : Math.max(...numbersOf(args))),
    average: (...args) => {
        const items = numbersOf(args);
        return items.length === 0 ? NaN : items.reduce((total, item) => total + item, 0) / items.length;
    },
    median: (...args) => {
        const items = numbersOf(args).sort((a, b) => a - b);
        if (items.length === 0) return NaN;
        const middle = Math.floor(items.length / 2);
        return items.length % 2 === 1 ? items[middle] : ((items[middle - 1] as number) + (items[middle] as number)) / 2;
    },
    product: (...args) => numbersOf(args).reduce((total, item) => total * item, 1),
    count: (...args) => flat(args).filter((item) => typeof item === 'number' && Number.isFinite(item)).length,
    counta: (...args) => flat(args).filter((item) => item !== null && item !== undefined && item !== '').length,
    if: (test, yes, no) => (truthy(test) ? yes : (no ?? false)),
    and: (...args) => flat(args).every(Boolean),
    or: (...args) => flat(args).some(Boolean),
    not: (value) => !truthy(value),
    concat: (...args) => flat(args).map((item) => (item === null || item === undefined ? '' : String(item))).join(''),
    mod: (value, divisor) => {
        const a = Number(value);
        const b = Number(divisor);
        return a - b * Math.floor(a / b);
    },
    power: (value, exponent) => Number(value) ** Number(exponent),
    sumif: (range, criterion, sumRange) => total(numbersOf(picked(sumRange ?? range, [range, criterion]))),
    sumifs: (sumRange, ...pairs) => total(numbersOf(picked(sumRange, pairs))),
    countif: (range, criterion) => picked(range, [range, criterion]).length,
    countifs: (...pairs) => picked(pairs[0], pairs).length,
    averageif: (range, criterion, averageRange) => mean(numbersOf(picked(averageRange ?? range, [range, criterion]))),
    averageifs: (averageRange, ...pairs) => mean(numbersOf(picked(averageRange, pairs))),
    match: (value, range, type) => placeOf(value, listOf(range), type === undefined ? 1 : Math.sign(Number(type))),
    index: (range, row, column) => {
        const items = listOf(range);
        const width = widthOf(range);
        // a range one row high takes its only number as the column, as a spreadsheet does
        const [down, across] = column === undefined && width > 1 && items.length === width ? [1, Number(row)] : [Number(row), column === undefined ? 1 : Number(column)];
        if (!Number.isInteger(down) || !Number.isInteger(across) || down < 1 || across < 1 || across > width || (down - 1) * width + across > items.length) {
            throw new SheetFailure('#REF');
        }
        return items[(down - 1) * width + across - 1];
    },
    vlookup: (value, table, column, approximate) => {
        const items = listOf(table);
        const width = widthOf(table);
        const which = Number(column);
        if (!Number.isInteger(which) || which < 1 || which > width) throw new SheetFailure('#REF');
        const keys = items.filter((_item, index) => index % width === 0);
        const row = placeOf(value, keys, approximate === false || approximate === 0 ? 0 : 1);
        return items[(row - 1) * width + which - 1];
    },
    xlookup: (value, lookupRange, returnRange, notFound) => {
        const keys = listOf(lookupRange);
        const results = listOf(returnRange);
        if (results.length !== keys.length) throw new SheetFailure('#VALUE');
        const found = keys.findIndex((item) => sameValue(item, value));
        if (found >= 0) return results[found];
        if (notFound === undefined) throw new SheetFailure('#N/A');
        return notFound;
    },
    hlookup: (value, table, row, approximate) => {
        const items = listOf(table);
        const width = widthOf(table);
        const which = Number(row);
        if (!Number.isInteger(which) || which < 1 || which > items.length / width) throw new SheetFailure('#REF');
        const column = placeOf(value, items.slice(0, width), approximate === false || approximate === 0 ? 0 : 1);
        return items[(which - 1) * width + column - 1];
    },
    iferror: (value, fallback) => (value instanceof TrappedError ? fallback : value),
    ifna: (value, fallback) => (value instanceof TrappedError && value.code === '#N/A' ? fallback : value),
    iserror: (value) => value instanceof TrappedError,
    isna: (value) => value instanceof TrappedError && value.code === '#N/A',
    isblank: (value) => blank(value),
    isnumber: (value) => typeof value === 'number' && Number.isFinite(value),
    istext: (value) => typeof value === 'string',
    islogical: (value) => typeof value === 'boolean',
    left: (text, count) => textOf(text).slice(0, countOf(count, 1)),
    right: (text, count) => {
        const taken = countOf(count, 1);
        return taken === 0 ? '' : textOf(text).slice(-taken);
    },
    mid: (text, start, count) => {
        const from = countOf(start, 1, 1);
        return textOf(text).slice(from - 1, from - 1 + countOf(count, 0));
    },
    len: (text) => textOf(text).length,
    find: (needle, text, start) => {
        const found = textOf(text).indexOf(textOf(needle), countOf(start, 1, 1) - 1);
        if (found < 0) throw new SheetFailure('#VALUE');
        return found + 1;
    },
    search: (needle, text, start) => {
        const from = countOf(start, 1, 1) - 1;
        const found = new RegExp(wildcardSource(textOf(needle)), 'i').exec(textOf(text).slice(from));
        if (found === null) throw new SheetFailure('#VALUE');
        return from + found.index + 1;
    },
    substitute: (text, old, replacement, instance) => {
        const source = textOf(text);
        const from = textOf(old);
        if (from === '') return source;
        const parts = source.split(from);
        if (instance === undefined) return parts.join(textOf(replacement));
        const which = countOf(instance, 1, 1);
        if (which >= parts.length) return source;
        return parts.slice(0, which).join(from) + textOf(replacement) + parts.slice(which).join(from);
    },
    replace: (text, start, count, replacement) => {
        const source = textOf(text);
        const from = countOf(start, 1, 1) - 1;
        return source.slice(0, from) + textOf(replacement) + source.slice(from + countOf(count, 0));
    },
    proper: (text) => textOf(text).toLowerCase().replace(/(^|[^\p{L}])(\p{L})/gu, (_whole, before: string, letter: string) => before + letter.toUpperCase()),
    rept: (text, times) => {
        const source = textOf(text);
        const count = countOf(times, 0);
        if (source.length * count > MAX_TEXT) throw new SheetFailure('#VALUE');
        return source.repeat(count);
    },
    exact: (a, b) => textOf(a) === textOf(b),
    value: (text) => {
        if (typeof text === 'number') return text;
        const trimmed = textOf(text).trim().replace(/,/g, '');
        const percent = trimmed.endsWith('%');
        const digits = percent ? trimmed.slice(0, -1) : trimmed;
        if (!NUMBER.test(digits)) throw new SheetFailure('#VALUE');
        return percent ? Number(digits) / 100 : Number(digits);
    },
    text: (value, format) => formatText(value, format),
    textjoin: (delimiter, ignoreEmpty, ...args) => {
        const items = flat(args).filter((item) => !(truthy(ignoreEmpty) && blank(item)));
        return items.map(textOf).join(textOf(delimiter));
    },
    sumproduct: (...ranges) => {
        const lists = ranges.map(listOf);
        const length = lists[0]?.length ?? 0;
        if (lists.some((list) => list.length !== length)) throw new SheetFailure('#VALUE');
        let sum = 0;
        for (let index = 0; index < length; index++) {
            sum += lists.reduce((product, list) => product * (typeof list[index] === 'number' ? (list[index] as number) : 0), 1);
        }
        return sum;
    },
    roundup: (value, digits) => {
        const factor = 10 ** Math.trunc(Number(digits ?? 0));
        const number = Number(value);
        return (Math.sign(number) * Math.ceil(Math.abs(number) * factor - 1e-9)) / factor;
    },
    rounddown: (value, digits) => {
        const factor = 10 ** Math.trunc(Number(digits ?? 0));
        const number = Number(value);
        return (Math.sign(number) * Math.floor(Math.abs(number) * factor + 1e-9)) / factor;
    },
    int: (value) => Math.floor(Number(value)),
    rank: (value, range, ascending) => {
        const items = numbersOf([range]);
        if (typeof value !== 'number' || !items.includes(value)) throw new SheetFailure('#N/A');
        return 1 + items.filter((item) => (truthy(ascending) ? item < value : item > value)).length;
    },
    countblank: (...args) => flat(args).filter(blank).length,
    now: () => Date.now() / DAY_MS,
    time: (hour, minute, second) => (((Number(hour) * 60 + Number(minute ?? 0)) * 60 + Number(second ?? 0)) / 86_400) % 1,
    hour: (value) => Math.floor(timeOf(value) * 24 + 1e-9),
    minute: (value) => Math.floor(timeOf(value) * 1440 + 1e-9) % 60,
    networkdays: (start, end, holidays) => workdays(start, end, holidays),
    today: () => Math.floor(Date.now() / DAY_MS),
    date: (year, month, day) => dayFrom(Number(year), Number(month) - 1, Number(day)),
    year: (value) => dateOf(value).getUTCFullYear(),
    month: (value) => dateOf(value).getUTCMonth() + 1,
    day: (value) => dateOf(value).getUTCDate(),
    weekday: (value) => dateOf(value).getUTCDay() + 1,
    days: (end, start) => dayOf(end) - dayOf(start),
    edate: (value, months) => Math.floor(addMonths(value, months).getTime() / DAY_MS),
    eomonth: (value, months) => {
        const date = addMonths(value, months);
        return dayFrom(date.getUTCFullYear(), date.getUTCMonth() + 1, 0);
    }
};

const FUNCTIONS: Readonly<Record<string, (...args: unknown[]) => unknown>> = { ...BASIC_FUNCTIONS, ...SHEET_FUNCTIONS };

/** The names a formula may call, in their own case */
export const SHEET_FUNCTION_NAMES: ReadonlySet<string> = new Set(Object.keys(FUNCTIONS));

/** The value of an input that is not a formula: a number, a boolean (`TRUE`, `FALSE`), else its text; `'` keeps text */
export function literalOf(input: string): CellValue {
    if (input === '') return null;
    if (input.startsWith("'")) return input.slice(1);
    const trimmed = input.trim();
    if (NUMBER.test(trimmed)) return Number(trimmed);
    if (/^true$/i.test(trimmed)) return true;
    if (/^false$/i.test(trimmed)) return false;
    return input;
}

const compiled = new Map<string, CompiledExpression>();
const MAX_COMPILED = 2000;

function compile(text: string): CompiledExpression {
    const cached = compiled.get(text);
    if (cached !== undefined) return cached;
    const expression = Expression(text);
    if (compiled.size >= MAX_COMPILED) compiled.clear();
    compiled.set(text, expression);
    return expression;
}

/** How deep formulas may read formulas before the deepest gives `#ERROR`, so a long chain cannot overflow the stack */
const MAX_DEPTH = 1500;

/** A formula's result as a cell value, and whether it is an error */
function resultOf(value: unknown): { value: CellValue; error: boolean } {
    if (value === undefined || value === null) return { value: null, error: false };
    if (value instanceof TrappedError) return { value: value.code, error: true };
    if (typeof value === 'number') return Number.isFinite(value) ? { value, error: false } : { value: '#NUM', error: true };
    if (typeof value === 'string' || typeof value === 'boolean') return { value, error: false };
    return { value: '#VALUE', error: true };
}

const TRAPPED_NAME = /^\s*\$\$t\d+\s*$/;
/**
 * Where the first argument of the last call to a trap in a translated formula lies, when it is not yet a trapped name;
 * the last call's first argument holds no other call, so taking the last each time runs the innermost first
 */
function lastTrap(text: string): { start: number; end: number } | undefined {
    const calls: number[] = [];
    let quote = '';
    for (let index = 0; index < text.length; index++) {
        const char = text[index] as string;
        if (quote !== '') {
            if (char === '\\') index += 1;
            else if (char === quote) quote = '';
            continue;
        }
        if (char === "'" || char === '"' || char === '`') quote = char;
        else if (char === '(') {
            const name = /[A-Za-z_$][A-Za-z0-9_$]*\s*$/.exec(text.slice(0, index));
            if (name !== null && TRAPS.has(name[0].trim()) && !/[A-Za-z0-9_$.]/.test(text[name.index - 1] ?? '')) calls.push(index + 1);
        }
    }
    for (let at = calls.length - 1; at >= 0; at--) {
        const start = calls[at] as number;
        let depth = 0;
        let end = start;
        quote = '';
        for (; end < text.length; end++) {
            const char = text[end] as string;
            if (quote !== '') {
                if (char === '\\') end += 1;
                else if (char === quote) quote = '';
                continue;
            }
            if (char === "'" || char === '"' || char === '`') quote = char;
            else if (char === '(' || char === '[' || char === '{') depth += 1;
            else if (char === ')' || char === ']' || char === '}') {
                if (depth === 0) break;
                depth -= 1;
            } else if (char === ',' && depth === 0) break;
        }
        if (!TRAPPED_NAME.test(text.slice(start, end))) return { start, end };
    }
    return undefined;
}

/** One sheet of a workbook as recalculation reads it: its name, its cells and its size */
export interface WorkbookPage {
    name: string;
    cells: Readonly<Record<string, SheetCell>>;
    columns: number;
    rows: number;
}

/**
 * Every cell's value on every sheet of a workbook, by the sheet's key. Each formula is evaluated once, by
 * `@punyts/expression`, after the cells it reads, on its own sheet or the one a reference names (`Costs!B2`, a name
 * read without regard to case); a reference to a sheet the workbook lacks is `#REF`, a formula reading an error gives
 * that error, one that reads itself `#CYCLE`
 */
export function computeWorkbook(pages: Readonly<Record<string, WorkbookPage>>, checks: Readonly<Record<string, readonly string[]>> = {}): Record<string, Computed> {
    const results: Record<string, Computed> = {};
    const byName = new Map<string, string>();
    for (const [key, page] of Object.entries(pages)) {
        results[key] = { values: {}, errors: new Set() };
        if (!byName.has(page.name.toLowerCase())) byName.set(page.name.toLowerCase(), key);
    }
    const done = new Set<string>();
    const visiting = new Set<string>();

    const inputOf = (key: string, address: string): string => {
        const input = pages[key]?.cells[address]?.input;
        return typeof input === 'string' ? input : typeof input === 'number' ? String(input) : '';
    };

    let depth = 0;
    /** A cell's value and whether it is an error: only a formula's result is, never a text that reads like one */
    const read = (key: string, address: string): { value: CellValue; error: boolean } => {
        const result = results[key] as Computed;
        const id = `${key}!${address}`;
        if (done.has(id)) return { value: result.values[address] ?? null, error: result.errors.has(address) };
        if (visiting.has(id)) return { value: '#CYCLE', error: true };
        const input = inputOf(key, address);
        let value: CellValue;
        let error = false;
        if (!isFormula(input)) {
            value = literalOf(input);
        } else if (depth >= MAX_DEPTH) {
            return { value: '#ERROR', error: true };
        } else {
            visiting.add(id);
            depth += 1;
            const computed = formulaValue(key, input.slice(1));
            depth -= 1;
            visiting.delete(id);
            value = computed.value;
            error = computed.error;
        }
        done.add(id);
        if (value !== null) result.values[address] = value;
        if (error) result.errors.add(address);
        return { value, error };
    };

    const formulaValue = (key: string, formula: string): { value: CellValue; error: boolean } => {
        const failed = (value: SheetError): { value: CellValue; error: boolean } => ({ value, error: true });
        const keyOf = (sheet: string | undefined): string | undefined => (sheet === undefined ? key : byName.get(sheet.toLowerCase()));
        const translated = translateFormula(formula, SHEET_FUNCTION_NAMES, (sheet) => {
            const page = pages[keyOf(sheet) ?? ''];
            return page === undefined ? undefined : { columns: page.columns, rows: page.rows };
        });
        if (translated === undefined) return failed('#REF');
        const context: Record<string, unknown> = { ...FUNCTIONS };
        // the references that are or hold an error; a formula reading one outside a trap's first argument gives it
        const errorsIn = new Map<string, SheetError>();
        for (const reference of translated.references) {
            const { area } = reference;
            const page = keyOf(reference.sheet) as string;
            if (reference.single) {
                const { value, error } = read(page, addressOf({ column: area.left, row: area.top }));
                if (error) errorsIn.set(reference.name, value as SheetError);
                context[reference.name] = error ? null : value;
                continue;
            }
            const list: CellValue[] = [];
            for (let row = area.top; row <= area.bottom; row++) {
                for (let column = area.left; column <= area.right; column++) {
                    const { value, error } = read(page, addressOf({ column, row }));
                    if (error && !errorsIn.has(reference.name)) errorsIn.set(reference.name, value as SheetError);
                    list.push(error ? null : value);
                }
            }
            widths.set(list, area.right - area.left + 1);
            context[reference.name] = list;
        }
        const run = (text: string): unknown => {
            let expression: CompiledExpression;
            try {
                expression = compile(text);
            } catch {
                return new TrappedError('#ERROR');
            }
            for (const name of expression.variables) {
                const code = errorsIn.get(name);
                if (code !== undefined) return new TrappedError(code);
            }
            try {
                const value: unknown = expression.execute(context, { quiet: true });
                if (Array.isArray(value) || value instanceof TrappedError) return value;
                const result = resultOf(value);
                return result.error ? new TrappedError(result.value as SheetError) : result.value;
            } catch (error) {
                return new TrappedError(error instanceof SheetFailure ? error.code : '#ERROR');
            }
        };
        // each trap's first argument, the innermost first, runs alone and is passed on as a name holding its value or error
        let text = translated.text;
        for (let trapped = 0; ; trapped++) {
            const span = lastTrap(text);
            if (span === undefined) break;
            const name = `$$t${trapped}`;
            context[name] = run(text.slice(span.start, span.end));
            text = text.slice(0, span.start) + name + text.slice(span.end);
        }
        const value = run(text);
        return value instanceof TrappedError ? failed(value.code) : resultOf(value);
    };

    // Sheet by sheet and row by row, so a running total down a column reads cells already done and stays shallow
    for (const [key, page] of Object.entries(pages)) {
        const inside = Object.keys(page.cells)
            .map((address) => ({ address, cell: parseAddress(address) }))
            .filter((entry): entry is { address: string; cell: Cell } => entry.cell !== undefined && entry.cell.column < page.columns && entry.cell.row < page.rows)
            .sort((a, b) => a.cell.row - b.cell.row || a.cell.column - b.cell.column);
        for (const { address } of inside) read(key, address);
    }
    // the formulas of conditional formats, read like a cell's on their sheet and true when they give a true value
    for (const [key, formulas] of Object.entries(checks)) {
        const result = results[key];
        if (result === undefined) continue;
        result.checks = formulas.map((formula) => {
            if (!isFormula(formula)) return false;
            const { value, error } = formulaValue(key, formula.slice(1));
            return !error && truthy(value);
        });
    }
    return results;
}

/** Every cell's value on one sheet of `columns` by `rows`, a workbook of that sheet alone */
export function computeSheet(cells: Readonly<Record<string, SheetCell>>, columns: number, rows: number): Computed {
    return computeWorkbook({ only: { name: 'Sheet1', cells, columns, rows } })['only'] as Computed;
}
