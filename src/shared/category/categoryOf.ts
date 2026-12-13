/** The theme's categorical colours, `1` to `8` */
export const CATEGORIES: readonly string[] = ['1', '2', '3', '4', '5', '6', '7', '8'];

/** The value a record holds in a field, as text: empty for a missing field or one that is not a string, number or boolean */
export function valueOf(record: unknown, field: string): string {
    if (field === '' || typeof record !== 'object' || record === null) return '';
    const value = (record as Record<string, unknown>)[field];
    return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? String(value) : '';
}

/**
 * Gives each value of a field its category, `1` to `8`, or the empty string for neutral. A value's category is its entry
 * in `categories` when that is a keyed map of values to categories; its place when `categories` is a list, the field's
 * closed list of values in order (so colours do not move as records come and go); otherwise, for every other value, the
 * next category neither the map nor the list uses, in order of first appearance among `values`. The empty value, and
 * values that find no category left, are neutral
 */
export function categoryOf(values: Iterable<string>, categories?: unknown): (value: string) => string {
    const fixed = new Map<string, string>();
    if (Array.isArray(categories)) {
        categories.slice(0, CATEGORIES.length).forEach((value, index) => {
            const text = valueOf({ value }, 'value');
            if (text !== '' && !fixed.has(text)) fixed.set(text, CATEGORIES[index] as string);
        });
    } else if (typeof categories === 'object' && categories !== null) {
        for (const [value, category] of Object.entries(categories)) {
            const text = String(category);
            if (value !== '' && CATEGORIES.includes(text)) fixed.set(value, text);
        }
    }
    const used = new Set(fixed.values());
    const free = CATEGORIES.filter((category) => !used.has(category));
    const seen = new Map<string, string>();
    for (const value of values) {
        if (value === '' || fixed.has(value) || seen.has(value)) continue;
        seen.set(value, free.shift() ?? '');
    }
    return (value: string): string => fixed.get(value) ?? seen.get(value) ?? '';
}

/**
 * The category of each record by its key, for a view that colours records by `field`; empty when `field` is empty. A
 * keyed map is keyed by its own keys and by each record's `keyField` (a map of pages is keyed by position); an array
 * by each record's `keyField`, or by index without one
 */
export function recordCategories(records: unknown, field: unknown, categories?: unknown, keyField?: string): Map<string, string> {
    const result = new Map<string, string>();
    if (typeof field !== 'string' || field === '' || typeof records !== 'object' || records === null) return result;
    const entries = Array.isArray(records)
        ? records.map((record, index): [string, unknown] => [keyField === undefined ? String(index) : valueOf(record, keyField), record])
        : Object.entries(records);
    const pick = categoryOf(
        entries.map(([, record]) => valueOf(record, field)),
        categories
    );
    for (const [key, record] of entries) {
        const category = pick(valueOf(record, field));
        result.set(key, category);
        // A keyed map of pages (keyed by position) is also found by the record's own key
        const own = Array.isArray(records) || keyField === undefined ? '' : valueOf(record, keyField);
        if (own !== '') result.set(own, category);
    }
    return result;
}
