import Expression from '@punyts/expression';
import type { CompiledExpression } from '@punyts/expression';
import { BASIC_FUNCTIONS } from '@punyts/stateui-app/core';
import { addressOf, parseAddress } from './address.js';
import type { Cell } from './address.js';
import { isFormula, translateFormula } from './formula.js';

/** A cell's computed value; an error is one of `SHEET_ERRORS` */
export type CellValue = number | string | boolean | null;

/** The errors a cell can show */
export const SHEET_ERRORS = ['#ERROR', '#REF', '#CYCLE', '#NUM', '#VALUE'] as const;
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
}

/** Every number in the arguments, one level of lists flattened, so `sum(A1, B1:B3)` adds all four */
function numbersOf(args: readonly unknown[]): number[] {
    return args.flatMap((item) => (Array.isArray(item) ? item : [item])).filter((item): item is number => typeof item === 'number' && Number.isFinite(item));
}
const flat = (args: readonly unknown[]): unknown[] => args.flatMap((item) => (Array.isArray(item) ? item : [item]));
const truthy = (value: unknown): boolean => (Array.isArray(value) ? value.some(Boolean) : Boolean(value));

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
    power: (value, exponent) => Number(value) ** Number(exponent)
};

const FUNCTIONS: Readonly<Record<string, (...args: unknown[]) => unknown>> = { ...BASIC_FUNCTIONS, ...SHEET_FUNCTIONS };

/** The names a formula may call, in their own case */
export const SHEET_FUNCTION_NAMES: ReadonlySet<string> = new Set(Object.keys(FUNCTIONS));

const NUMBER = /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?$/i;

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
    if (typeof value === 'number') return Number.isFinite(value) ? { value, error: false } : { value: '#NUM', error: true };
    if (typeof value === 'string' || typeof value === 'boolean') return { value, error: false };
    return { value: '#VALUE', error: true };
}

/**
 * Every cell's value on a sheet of `columns` by `rows`. Each formula is evaluated once, by `@punyts/expression`,
 * after the cells it reads; a formula reading an error gives that error, one that reads itself `#CYCLE`
 */
export function computeSheet(cells: Readonly<Record<string, SheetCell>>, columns: number, rows: number): Computed {
    const values: Record<string, CellValue> = {};
    const errors = new Set<string>();
    const done = new Set<string>();
    const visiting = new Set<string>();

    const inputOf = (address: string): string => {
        const input = cells[address]?.input;
        return typeof input === 'string' ? input : typeof input === 'number' ? String(input) : '';
    };

    let depth = 0;
    /** A cell's value and whether it is an error: only a formula's result is, never a text that reads like one */
    const read = (address: string): { value: CellValue; error: boolean } => {
        if (done.has(address)) return { value: values[address] ?? null, error: errors.has(address) };
        if (visiting.has(address)) return { value: '#CYCLE', error: true };
        const input = inputOf(address);
        let value: CellValue;
        let error = false;
        if (!isFormula(input)) {
            value = literalOf(input);
        } else if (depth >= MAX_DEPTH) {
            return { value: '#ERROR', error: true };
        } else {
            visiting.add(address);
            depth += 1;
            const result = formulaValue(input.slice(1));
            depth -= 1;
            visiting.delete(address);
            value = result.value;
            error = result.error;
        }
        done.add(address);
        if (value !== null) values[address] = value;
        if (error) errors.add(address);
        return { value, error };
    };

    const formulaValue = (formula: string): { value: CellValue; error: boolean } => {
        const failed = (value: SheetError): { value: CellValue; error: boolean } => ({ value, error: true });
        const translated = translateFormula(formula, SHEET_FUNCTION_NAMES, columns, rows);
        if (translated === undefined) return failed('#REF');
        const context: Record<string, unknown> = { ...FUNCTIONS };
        for (const reference of translated.references) {
            const { area } = reference;
            if (reference.single) {
                const { value, error } = read(addressOf({ column: area.left, row: area.top }));
                if (error) return { value, error };
                context[reference.name] = value;
                continue;
            }
            const list: CellValue[] = [];
            for (let row = area.top; row <= area.bottom; row++) {
                for (let column = area.left; column <= area.right; column++) {
                    const { value, error } = read(addressOf({ column, row }));
                    if (error) return { value, error };
                    list.push(value);
                }
            }
            context[reference.name] = list;
        }
        try {
            return resultOf(compile(translated.text).execute(context, { quiet: true }));
        } catch {
            return failed('#ERROR');
        }
    };

    // Row by row, so a running total down a column reads cells already done and stays shallow
    const inside = Object.keys(cells)
        .map((address) => ({ address, cell: parseAddress(address) }))
        .filter((entry): entry is { address: string; cell: Cell } => entry.cell !== undefined && entry.cell.column < columns && entry.cell.row < rows)
        .sort((a, b) => a.cell.row - b.cell.row || a.cell.column - b.cell.column);
    for (const { address } of inside) read(address);
    return { values, errors };
}
