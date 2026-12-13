/** The delimiters a CSV file may use, in the order a tie is settled */
const DELIMITERS = [',', ';', '\t'] as const;

/** The delimiter of a text: the one its first line holds most often outside quotes, a comma when it holds none */
function delimiterOf(text: string): string {
    const counts = new Map<string, number>(DELIMITERS.map((item) => [item, 0]));
    let quoted = false;
    for (const char of text) {
        if (char === '"') quoted = !quoted;
        else if (!quoted && (char === '\n' || char === '\r')) break;
        else if (!quoted && counts.has(char)) counts.set(char, (counts.get(char) as number) + 1);
    }
    let best: string = ',';
    for (const item of DELIMITERS) if ((counts.get(item) as number) > (counts.get(best) as number)) best = item;
    return best;
}

/**
 * The rows of a CSV (or tab-separated) text as RFC 4180 reads them: a field in double quotes may hold the delimiter,
 * line breaks and `""` for a quote. The delimiter is found from the first line; a byte order mark is dropped
 */
export function parseCsv(text: string): string[][] {
    const source = text.startsWith('﻿') ? text.slice(1) : text;
    const delimiter = delimiterOf(source);
    const rows: string[][] = [];
    let row: string[] = [];
    let field = '';
    let quoted = false;
    for (let index = 0; index < source.length; index++) {
        const char = source[index] as string;
        if (quoted) {
            if (char !== '"') field += char;
            else if (source[index + 1] === '"') {
                field += '"';
                index++;
            } else quoted = false;
        } else if (char === '"' && field === '') quoted = true;
        else if (char === delimiter) {
            row.push(field);
            field = '';
        } else if (char === '\n' || char === '\r') {
            if (char === '\r' && source[index + 1] === '\n') index++;
            row.push(field);
            rows.push(row);
            row = [];
            field = '';
        } else field += char;
    }
    if (field !== '' || row.length > 0) {
        row.push(field);
        rows.push(row);
    }
    return rows;
}

/** The characters a spreadsheet program reads as the start of a formula when a file is opened in it */
const FORMULA_START = /^[=+\-@\t\r]/;
/** A shown number with a sign, such as -3, -1,200.50, +4% or -$12.00: read as a number, never run */
const SIGNED_NUMBER = /^[-+][\p{Sc}\s]*\d[\d.,\s]*%?$/u;

/**
 * A CSV text of `rows`, lines ending in CRLF. A field holding a comma, quote or line break is quoted. A text field that
 * a spreadsheet program would run as a formula is written with a leading `'`, so opening the file runs nothing; a
 * signed number shown as text is not
 */
export function writeCsv(rows: readonly (readonly (string | number | boolean | null)[])[]): string {
    const field = (value: string | number | boolean | null): string => {
        if (value === null) return '';
        if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
        if (typeof value === 'number') return String(value);
        const text = FORMULA_START.test(value) && !SIGNED_NUMBER.test(value) ? `'${value}` : value;
        return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    };
    return rows.map((row) => row.map(field).join(',')).join('\r\n') + (rows.length > 0 ? '\r\n' : '');
}
