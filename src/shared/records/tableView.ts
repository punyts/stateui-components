import { BREAKPOINTS, FILTER_KINDS, FIELD_PATTERN, compareSortValues, fieldValue, foldText, optionLabels, passesFilters } from '@punyts/stateui-app/core';
import type { FilterColumn, SortDirection } from '@punyts/stateui-app/core';
import { groupKey } from './placeholder.js';

type Entry = Record<string, unknown>;

export { FILTER_KINDS, foldText, optionLabels, passesFilters, readFilters } from '@punyts/stateui-app/core';
export type { FilterKind } from '@punyts/stateui-app/core';

/** The totals a table column can show on a group row */
export const TOTAL_KINDS = ['none', 'sum', 'average', 'min', 'max', 'count'] as const;

export type TotalKind = (typeof TOTAL_KINDS)[number];

/** The field of a group row that marks it and holds what the row shows; a hyphen keeps it apart from every column field */
export const GROUP_FIELD = 'group-row';

const isEntry = (value: unknown): value is Entry => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const pick = <T extends string>(value: unknown, kinds: readonly T[]): T => ((kinds as readonly unknown[]).includes(value) ? (value as T) : kinds[0]);

/** A column as filtering, grouping and totals see it; a select column's `options` label its keys in filters and group rows */
export interface ViewColumn extends FilterColumn {
    total: TotalKind;
}

/** The columns that name a valid `field`, in key order */
export function readViewColumns(columns: unknown): ViewColumn[] {
    if (!isEntry(columns)) return [];
    const read: ViewColumn[] = [];
    for (const [key, column] of Object.entries(columns)) {
        if (!isEntry(column) || !FIELD_PATTERN.test(text(column['field']))) continue;
        read.push({ key, field: text(column['field']), filter: pick(column['filter'], FILTER_KINDS), total: pick(column['total'], TOTAL_KINDS), options: optionLabels(column['options']) });
    }
    return read;
}

/** What a group row shows: the group's value and label, its count, whether it is collapsed and the column that shows the label */
export interface GroupInfo {
    value: string;
    label: string;
    count: number;
    collapsed: boolean;
    column: string;
    text: string;
}

/** A group row's record: its `group-row` field and the total of each totalled column at that column's field */
export type GroupRow = Entry & { [GROUP_FIELD]: GroupInfo };

/** How the keys of a table are filtered and grouped */
export interface ViewSettings {
    columns: readonly ViewColumn[];
    /** The quick filter as typed; it is folded and trimmed here */
    quick: string;
    filters: Readonly<Record<string, string>>;
    /** The field to group by, `''` for no groups */
    groupBy: string;
    /** The order of the groups by their value */
    groupDirection: SortDirection;
    /** The values of the collapsed groups, as text */
    collapsed: ReadonlySet<string>;
    /** The label of the group of records with no value in the group field */
    emptyLabel: string;
    /** The text of a group row's label cell from the label and the count */
    groupText: (label: string, count: number) => string;
}

const setField = (target: Entry, field: string, value: unknown): void => {
    const segments = field.split('.');
    let at = target;
    for (const segment of segments.slice(0, -1)) {
        if (!isEntry(at[segment])) at[segment] = {};
        at = at[segment] as Entry;
    }
    at[segments[segments.length - 1] as string] = value;
};

const totalOf = (kind: TotalKind, values: readonly unknown[]): number | undefined => {
    if (kind === 'count') return values.length;
    const numbers = values.filter((value): value is number => typeof value === 'number' && Number.isFinite(value));
    if (numbers.length === 0) return undefined;
    if (kind === 'min') return Math.min(...numbers);
    if (kind === 'max') return Math.max(...numbers);
    const sum = numbers.reduce((total, value) => total + value, 0);
    return kind === 'average' ? sum / numbers.length : sum;
};

/**
 * Filters the keys of a table (already in sort order) and, with `groupBy`, puts each group's records after a group row.
 * Groups are ordered by their value (empty values last) and keep the sort order inside; a group row's key is
 * `groupKey('g<n>')` and its record, at `groups.g<n>`, holds the totals of the totalled columns at their fields. The
 * records of a collapsed group are left out of `order`; its group row stays
 */
export function arrangeView(keys: readonly string[], recordOf: (key: string) => unknown, settings: ViewSettings): { order: string[]; groups: Record<string, GroupRow> } {
    const quick = foldText(settings.quick.trim());
    const kept = quick === '' && Object.keys(settings.filters).length === 0 ? [...keys] : keys.filter((key) => passesFilters(recordOf(key), settings.columns, quick, settings.filters));
    if (settings.groupBy === '') return { order: kept, groups: {} };
    const byValue = new Map<string, { raw: unknown; keys: string[] }>();
    for (const key of kept) {
        const raw = fieldValue(recordOf(key), settings.groupBy);
        const value = raw === undefined || raw === null ? '' : String(raw);
        let group = byValue.get(value);
        if (!group) byValue.set(value, (group = { raw: value === '' ? undefined : raw, keys: [] }));
        group.keys.push(key);
    }
    const sign = settings.groupDirection === 'desc' ? -1 : 1;
    const ordered = [...byValue.entries()].sort(([a, left], [b, right]) => {
        if ((a === '') !== (b === '')) return a === '' ? 1 : -1;
        return compareSortValues(left.raw, right.raw) * sign;
    });
    const grouped = settings.columns.find((column) => column.field === settings.groupBy);
    const labelColumn = grouped?.key ?? settings.columns[0]?.key ?? '';
    const order: string[] = [];
    const groups: Record<string, GroupRow> = {};
    ordered.forEach(([value, group], index) => {
        const id = `g${index}`;
        const label = value === '' ? settings.emptyLabel : (grouped?.options[value] ?? value);
        const collapsed = settings.collapsed.has(value);
        const row: GroupRow = { [GROUP_FIELD]: { value, label, count: group.keys.length, collapsed, column: labelColumn, text: settings.groupText(label, group.keys.length) } };
        for (const column of settings.columns) {
            if (column.total === 'none' || column.key === labelColumn) continue;
            const total = totalOf(column.total, group.keys.map((key) => fieldValue(recordOf(key), column.field)));
            if (total !== undefined) setField(row, column.field, total);
        }
        groups[id] = row;
        order.push(groupKey(id));
        if (!collapsed) order.push(...group.keys);
    });
    return { order, groups };
}

/** The records of a view by key: an array's by its key field (a record without a key is left out), a keyed map's by its own keys */
export function recordLookup(records: unknown, key: string): Map<string, unknown> {
    const lookup = new Map<string, unknown>();
    if (Array.isArray(records)) {
        for (const record of records) {
            const value = isEntry(record) ? record[key] : undefined;
            if (typeof value === 'string' && value !== '') lookup.set(value, record);
            else if (typeof value === 'number' && Number.isFinite(value)) lookup.set(String(value), record);
        }
    } else if (isEntry(records)) {
        for (const [recordKey, record] of Object.entries(records)) lookup.set(recordKey, record);
    }
    return lookup;
}

/** A text with `{label}` and `{count}` filled */
export const fillGroupText = (template: string, label: string, count: number): string => template.split('{label}').join(label).split('{count}').join(String(count));

/** The container widths below which a column with `hideBelow` is hidden, in px: the layout breakpoints */
export const HIDE_BELOW = ['none', 'sm', 'md', 'lg', 'xl'] as const;

export type HideBelow = (typeof HIDE_BELOW)[number];

/**
 * The keys of the columns hidden at a table width: a column with `hideBelow` set to a breakpoint is hidden while the
 * table is narrower than it (`sm` 480, `md` 768, `lg` 1024, `xl` 1280 px). A width of 0 (not measured yet) hides nothing
 */
export function hiddenColumns(columns: unknown, width: number): Set<string> {
    const hidden = new Set<string>();
    if (!isEntry(columns) || !(width > 0)) return hidden;
    for (const [key, column] of Object.entries(columns)) {
        if (!isEntry(column)) continue;
        const below = pick(column['hideBelow'], HIDE_BELOW);
        if (below !== 'none' && width < BREAKPOINTS[below]) hidden.add(key);
    }
    return hidden;
}

/** A fixed filter of a record view: the value each named field must hold, as text */
export type WhereFilter = Readonly<Record<string, string>>;

/**
 * The entries of a `where` map (a map of scalars, as the state schema declares it) whose key is a field name, each as
 * text: a boolean as `'true'` or `'false'`, a finite number as it is written
 */
export function readWhere(value: unknown): WhereFilter {
    if (!isEntry(value)) return {};
    const where: Record<string, string> = {};
    for (const [field, wanted] of Object.entries(value)) {
        if (!FIELD_PATTERN.test(field)) continue;
        if (typeof wanted === 'string') where[field] = wanted;
        else if (typeof wanted === 'boolean' || (typeof wanted === 'number' && Number.isFinite(wanted))) where[field] = String(wanted);
    }
    return where;
}

/** A number written plainly: an optional minus, digits with no leading zero and an optional fraction with no trailing zero */
const PLAIN_NUMBER = /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]*[1-9])?$/;

/**
 * Whether a field value is the wanted one, compared by the field's type: a string is the same text, a number is the
 * number the wanted text writes plainly (`'2'`, `'-1.5'`), a boolean is `'true'` or `'false'`. A field's value is
 * never turned into text, so `'02'` or `'2.0'` match no number and a string field `'2'` no number 2
 */
function sameTyped(value: unknown, wanted: string): boolean {
    if (typeof value === 'string') return value === wanted;
    if (typeof value === 'number') return PLAIN_NUMBER.test(wanted) && Number(wanted) === value;
    if (typeof value === 'boolean') return wanted === (value ? 'true' : 'false');
    return false;
}

/** Whether a record holds every value of `where`, each compared by the field's type (`sameTyped`) */
export function passesWhere(record: unknown, where: WhereFilter): boolean {
    for (const [field, wanted] of Object.entries(where)) {
        if (!sameTyped(fieldValue(record, field), wanted)) return false;
    }
    return true;
}

/**
 * The arrange step of a record view with only a `where` filter: the fields it reads and the keys whose records pass, or
 * `undefined` when the filter is empty
 */
export function whereArrangement(where: WhereFilter, recordOf: () => (key: string) => unknown): { fields: string[]; arrange: (keys: string[]) => string[] } | undefined {
    const fields = Object.keys(where);
    if (fields.length === 0) return undefined;
    return {
        fields,
        arrange: (keys) => {
            const lookup = recordOf();
            return keys.filter((key) => passesWhere(lookup(key), where));
        }
    };
}
