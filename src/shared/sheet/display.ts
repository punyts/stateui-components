import type { CellValue } from './calc.js';
import { defaultDecimals } from './style.js';
import type { SheetStyle } from './style.js';

const DAY_MS = 86_400_000;
/** The furthest time a Date holds, in milliseconds either side of 1970 */
const MAX_TIME = 8.64e15;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}(?:T[\d:.]+(?:Z|[+-]\d{2}:\d{2})?)?$/;
const CURRENCY = /^[A-Z]{3}$/;

const formats = new Map<string, Intl.NumberFormat>();

function numberFormat(locale: string, options: Intl.NumberFormatOptions): Intl.NumberFormat {
    const key = `${locale}|${JSON.stringify(options)}`;
    let format = formats.get(key);
    if (format === undefined) {
        try {
            format = new Intl.NumberFormat(locale, options);
        } catch {
            format = new Intl.NumberFormat('en', { ...options, currency: options.currency === undefined ? undefined : 'USD' });
        }
        formats.set(key, format);
    }
    return format;
}

/** A date (an ISO date text, or a number of days since 1970-01-01) in the locale's medium form; undefined when it is none */
function dateText(value: CellValue, locale: string): string | undefined {
    let time: number | undefined;
    if (typeof value === 'number') time = value * DAY_MS;
    else if (typeof value === 'string' && ISO_DATE.test(value)) time = Date.parse(value.length === 10 ? `${value}T00:00:00Z` : value);
    if (time === undefined || !Number.isFinite(time) || Math.abs(time) > MAX_TIME) return undefined;
    let format: Intl.DateTimeFormat;
    try {
        format = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' });
    } catch {
        format = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' });
    }
    return format.format(new Date(time));
}

/**
 * What a cell shows for its value under its style's `format` and `decimals`, in `locale`, with `currency` (an ISO
 * code) for the currency format. `general` shows a number as it is, to ten significant digits
 */
export function displayOf(value: CellValue, style: SheetStyle, locale: string, currency: string): string {
    if (value === null) return '';
    if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
    const format = style.format ?? 'general';
    if (format === 'text') return String(value);
    if (format === 'date') return dateText(value, locale) ?? String(value);
    if (typeof value !== 'number') return value;
    const decimals = style.decimals ?? defaultDecimals(format);
    if (format === 'number') return numberFormat(locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(value);
    if (format === 'percent') return numberFormat(locale, { style: 'percent', minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(value);
    if (format === 'currency') {
        const code = CURRENCY.test(currency) ? currency : 'USD';
        return numberFormat(locale, { style: 'currency', currency: code, minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(value);
    }
    if (style.decimals !== undefined) return numberFormat(locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: false }).format(value);
    return numberFormat(locale, { maximumSignificantDigits: 10, useGrouping: false }).format(value);
}
