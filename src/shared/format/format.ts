/** The formats a component shows a value in: four for a number, and `date` and `dateTime` for an ISO 8601 date or date-time text */
export const VALUE_FORMATS = ['number', 'percent', 'currency', 'duration', 'date', 'dateTime'] as const;

export type ValueFormat = (typeof VALUE_FORMATS)[number];

export interface FormatOptions {
    /** How the value is shown; `number` when it is not one of `VALUE_FORMATS` */
    format?: string;
    /** A BCP 47 language tag, normally `$.locale`; an unusable tag falls back to `en` */
    locale?: string;
    /** An ISO 4217 code, used by `currency`; without one a `currency` value is shown as a plain number */
    currency?: string;
    /** Writes a `+` before a positive value (a `-` is always written), as a change from one value to another is shown */
    signed?: boolean;
    /** Fixes the digits after the decimal separator (0 to 20) for `number`, `percent` and `currency`; without it a number keeps the locale's own, a percent up to one and a currency its own (usually two). Ignored by `duration` */
    fractionDigits?: number;
}

const FALLBACK_LOCALE = 'en';
const MAX_FRACTION_DIGITS = 20;
const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;

/** The number a value stands for: a finite number, or text that is one; anything else (empty, null, NaN) is `undefined` */
export function toNumber(value: unknown): number | undefined {
    if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
    if (typeof value !== 'string' || value.trim() === '') return undefined;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
}

/** A formatter for `locale` with `options`; an unusable locale or option set is retried with the fallback locale, then gives `undefined` */
function createFormatter(locale: string, options: Intl.NumberFormatOptions): Intl.NumberFormat | undefined {
    for (const candidate of [locale, FALLBACK_LOCALE]) {
        try {
            return new Intl.NumberFormat(candidate, options);
        } catch {
            continue;
        }
    }
    return undefined;
}

/** The `Intl` options that fix the fraction digits, or `undefined` when `value` is not an integer from 0 to 20 */
function fixedDigits(value: number | undefined): { minimumFractionDigits: number; maximumFractionDigits: number } | undefined {
    if (value === undefined || !Number.isInteger(value) || value < 0 || value > MAX_FRACTION_DIGITS) return undefined;
    return { minimumFractionDigits: value, maximumFractionDigits: value };
}

function formatDuration(seconds: number, locale: string, signed: boolean): string {
    const whole = Math.round(Math.abs(seconds));
    const hours = Math.floor(whole / SECONDS_PER_HOUR);
    const minutes = Math.floor((whole % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE);
    const rest = whole % SECONDS_PER_MINUTE;
    const plain = createFormatter(locale, { useGrouping: false });
    const pair = createFormatter(locale, { useGrouping: false, minimumIntegerDigits: 2 });
    const text = (formatter: Intl.NumberFormat | undefined, part: number): string => formatter?.format(part) ?? String(part);
    const clock =
        hours > 0
            ? `${text(plain, hours)}:${text(pair, minutes)}:${text(pair, rest)}`
            : `${text(plain, minutes)}:${text(pair, rest)}`;
    if (seconds < 0 && whole > 0) return `-${clock}`;
    return signed && whole > 0 ? `+${clock}` : clock;
}

/** An ISO 8601 date (`2026-11-29`) or date-time (`2026-11-29T18:15`; seconds, a fraction and an offset or `Z` optional) */
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|[+-]\d{2}(?::?\d{2})?)?)?$/;

/**
 * The wall-clock parts an ISO date or date-time was written with, as a UTC instant: a date-time keeps the clock time
 * of its own offset (`09:00+01:00` is 09:00), so a value shows as written wherever it is viewed. Undefined for any
 * other value or an impossible date
 */
export function writtenTime(value: unknown): { at: Date; hasTime: boolean } | undefined {
    if (typeof value !== 'string') return undefined;
    const found = ISO_DATE.exec(value.trim());
    if (!found) return undefined;
    const [year, month, day, hour, minute, second] = found.slice(1, 7).map((part) => (part === undefined ? 0 : Number(part))) as number[];
    const at = new Date(Date.UTC(year as number, (month as number) - 1, day, hour, minute, second));
    if (at.getUTCMonth() !== (month as number) - 1 || at.getUTCDate() !== day) return undefined;
    return { at, hasTime: found[4] !== undefined };
}

function formatDate(value: unknown, format: 'date' | 'dateTime', locale: string): string {
    const written = writtenTime(value);
    if (written === undefined) return typeof value === 'string' ? value : '';
    const options: Intl.DateTimeFormatOptions = format === 'dateTime' && written.hasTime ? { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' } : { dateStyle: 'medium', timeZone: 'UTC' };
    for (const candidate of [locale, FALLBACK_LOCALE]) {
        try {
            return new Intl.DateTimeFormat(candidate, options).format(written.at);
        } catch {
            continue;
        }
    }
    return value as string;
}

/**
 * Formats a value for display with `Intl` in the given locale: `number` as the locale writes numbers, `percent` from a
 * 0 to 1 value (up to one decimal), `currency` with the ISO 4217 `currency` code, and `duration` from seconds as
 * `m:ss`, or `h:mm:ss` from one hour. `date` and `dateTime` show an ISO date or date-time text as the locale
 * writes it, at the clock time it was written with (`writtenTime`); a text that is not one is shown as it is. Otherwise returns an empty string when the value is not a number, so the
 * caller decides what an empty value looks like
 */
export function formatValue(value: unknown, options: FormatOptions = {}): string {
    if (options.format === 'date' || options.format === 'dateTime') return formatDate(value, options.format, options.locale || FALLBACK_LOCALE);
    const amount = toNumber(value);
    if (amount === undefined) return '';
    const locale = options.locale || FALLBACK_LOCALE;
    const signDisplay = options.signed === true ? 'exceptZero' : 'auto';
    const digits = fixedDigits(options.fractionDigits);
    if (options.format === 'duration') return formatDuration(amount, locale, options.signed === true);
    const formatter =
        options.format === 'percent'
            ? createFormatter(locale, { style: 'percent', ...(digits ?? { maximumFractionDigits: 1 }), signDisplay })
            : options.format === 'currency' && options.currency
              ? createFormatter(locale, { style: 'currency', currency: options.currency, ...digits, signDisplay })
              : undefined;
    return (formatter ?? createFormatter(locale, { ...digits, signDisplay }))?.format(amount) ?? String(amount);
}
