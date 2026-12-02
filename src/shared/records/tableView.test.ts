import { createStore } from '@punyts/state';
import { describe, expect, it, vi } from 'vitest';
import { groupKey } from './placeholder.js';
import { createRecordIndex } from './recordIndex.js';
import { arrangeView, fillGroupText, foldText, hiddenColumns, passesFilters, passesWhere, readFilters, readViewColumns, readWhere, recordLookup, whereArrangement } from './tableView.js';
import type { ViewSettings } from './tableView.js';

const records = [
    { id: 'a', name: 'Café Ada', state: 'open', units: 4, price: 2 },
    { id: 'b', name: 'Grace', state: 'done', units: 6, price: 3 },
    { id: 'c', name: 'Hopper', state: 'open', units: 10, price: 5 },
    { id: 'd', name: 'Lovelace', units: 1, price: 7 }
];
const lookup = recordLookup(records, 'id');
const columns = readViewColumns({
    name: { _title: 'Name', field: 'name', filter: 'text' },
    state: { _title: 'State', field: 'state', filter: 'select', options: { open: { _label: 'Open' }, done: { _label: 'Done' } } },
    units: { _title: 'Units', field: 'units', total: 'sum' },
    price: { _title: 'Price', field: 'price', total: 'average' },
    actions: { _title: 'Actions' }
});
const settings = (overrides: Partial<ViewSettings> = {}): ViewSettings => ({
    columns,
    quick: '',
    filters: {},
    groupBy: '',
    groupDirection: 'asc',
    collapsed: new Set(),
    emptyLabel: 'No value',
    groupText: (label, count) => fillGroupText('{label} ({count})', label, count),
    ...overrides
});
const keys = ['a', 'b', 'c', 'd'];

describe('readViewColumns and readFilters', () => {
    it('should read the columns with a field, their filter, total and option labels', () => {
        // Assert
        expect(columns.map((column) => column.key)).toEqual(['name', 'state', 'units', 'price']);
        expect(columns[1]).toEqual({ key: 'state', field: 'state', filter: 'select', total: 'none', options: { open: 'Open', done: 'Done' } });
        expect(columns[2]?.filter).toBe('none');
    });

    it('should keep only filters that hold text', () => {
        // Assert
        expect(readFilters({ name: 'ad', state: '', units: 3, price: '  ' })).toEqual({ name: 'ad' });
        expect(readFilters('x')).toEqual({});
    });
});

describe('passesFilters', () => {
    it('should match the quick filter in any column, ignoring case and accents, and a select option by its label', () => {
        // Assert
        expect(passesFilters(records[0], columns, foldText('cafe'), {})).toBe(true);
        expect(passesFilters(records[1], columns, foldText('DONE'), {})).toBe(true);
        expect(passesFilters(records[1], columns, foldText('zzz'), {})).toBe(false);
    });

    it('should match a text filter as contained text and a select filter as the option key', () => {
        // Assert
        expect(passesFilters(records[2], columns, '', { name: 'opp' })).toBe(true);
        expect(passesFilters(records[2], columns, '', { name: 'ada' })).toBe(false);
        expect(passesFilters(records[2], columns, '', { state: 'open' })).toBe(true);
        expect(passesFilters(records[1], columns, '', { state: 'open' })).toBe(false);
        expect(passesFilters(records[1], columns, '', { units: 'x', missing: 'y' })).toBe(true);
    });
});

describe('arrangeView', () => {
    it('should keep the sorted keys that pass the filters, with no groups', () => {
        // Act
        const view = arrangeView(['d', 'c', 'b', 'a'], (key) => lookup.get(key), settings({ quick: ' R ' }));

        // Assert
        expect(view).toEqual({ order: ['c', 'b'], groups: {} });
    });

    it('should put each group after a group row with its label, count and totals, empty values last', () => {
        // Act
        const view = arrangeView(keys, (key) => lookup.get(key), settings({ groupBy: 'state' }));

        // Assert
        expect(view.order).toEqual([groupKey('g0'), 'b', groupKey('g1'), 'a', 'c', groupKey('g2'), 'd']);
        expect(view.groups['g0']).toEqual({ 'group-row': { value: 'done', label: 'Done', count: 1, collapsed: false, column: 'state', text: 'Done (1)' }, units: 6, price: 3 });
        expect(view.groups['g1']).toEqual({ 'group-row': { value: 'open', label: 'Open', count: 2, collapsed: false, column: 'state', text: 'Open (2)' }, units: 14, price: 3.5 });
        expect(view.groups['g2']?.['group-row'].label).toBe('No value');
    });

    it('should order groups descending, leave out the records of a collapsed group and total only the filtered records', () => {
        // Act
        const view = arrangeView(keys, (key) => lookup.get(key), settings({ groupBy: 'state', groupDirection: 'desc', collapsed: new Set(['done']), filters: { name: 'r' } }));

        // Assert
        expect(view.order).toEqual([groupKey('g0'), 'c', groupKey('g1')]);
        expect(view.groups['g0']?.['units']).toBe(10);
        expect(view.groups['g1']?.['group-row']).toMatchObject({ value: 'done', collapsed: true, count: 1 });
    });

    it('should show the label in the first column when the grouped field has no column', () => {
        // Act
        const view = arrangeView(keys, (key) => lookup.get(key), settings({ groupBy: 'id' }));

        // Assert
        expect(view.groups['g0']?.['group-row']).toMatchObject({ value: 'a', label: 'a', column: 'name' });
    });
});

describe('createRecordIndex with group rows', () => {
    it('should place group keys of the order at the records of groups and leave them out of the loaded keys', () => {
        // Arrange
        const store = createStore<Record<string, unknown>>({
            data: { records: records.slice(0, 2), order: [groupKey('g0'), 'a', groupKey('gx'), 'b'], groups: { g0: { 'group-row': { value: 'v' } } } },
            runtime: { empty: {} }
        });
        const index = createRecordIndex({ store, recordsPath: '$.data.records', orderPath: '$.data.order', groupsPath: '$.data.groups', key: 'id', onChange: vi.fn() });

        // Act
        const shown = Array.from({ length: index.size() }, (_v, i) => index.keyAt(i));

        // Assert
        expect(shown).toEqual([groupKey('g0'), 'a', groupKey('gx'), 'b']);
        expect(index.pathOf(groupKey('g0'))).toBe('$.data.groups.g0');
        expect(index.pathOf(groupKey('gx'))).toBeUndefined();
        expect(index.loadedKeys()).toEqual(['a', 'b']);
    });
});

describe('hiddenColumns', () => {
    it('should hide a column while the table is narrower than its hideBelow breakpoint', () => {
        // Arrange
        const columns = { name: { field: 'name' }, email: { field: 'email', hideBelow: 'md' }, notes: { field: 'notes', hideBelow: 'lg' } };

        // Act
        const phone = hiddenColumns(columns, 375);
        const tablet = hiddenColumns(columns, 800);
        const desktop = hiddenColumns(columns, 1240);

        // Assert
        expect([...phone]).toEqual(['email', 'notes']);
        expect([...tablet]).toEqual(['notes']);
        expect([...desktop]).toEqual([]);
    });

    it('should hide nothing before the table is measured or for an unknown breakpoint', () => {
        // Arrange
        const columns = { email: { field: 'email', hideBelow: 'md' }, notes: { field: 'notes', hideBelow: 'huge' } };

        // Act
        const unmeasured = hiddenColumns(columns, 0);
        const unknown = hiddenColumns(columns, 375);

        // Assert
        expect(unmeasured.size).toBe(0);
        expect([...unknown]).toEqual(['email']);
    });
});

describe('where filters', () => {
    it('should keep the records whose fields hold every value, a number matching its text', () => {
        // Arrange
        const where = readWhere({ floor: '2', kind: 'room', ignored: { nested: true } });
        const records: Record<string, unknown> = {
            a: { floor: 2, kind: 'room' },
            b: { floor: '2', kind: 'hall' },
            c: { floor: 3, kind: 'room' },
            d: { kind: 'room' }
        };

        // Act
        const kept = whereArrangement(where, () => (key) => records[key])?.arrange(['a', 'b', 'c', 'd']);

        // Assert
        expect(where).toEqual({ floor: '2', kind: 'room' });
        expect(kept).toEqual(['a']);
    });

    it('should match a boolean and a number written as values, not only as text', () => {
        // Arrange
        const where = readWhere({ done: true, floor: 2 });

        // Act
        const kept = [passesWhere({ done: true, floor: 2 }, where), passesWhere({ done: false, floor: 2 }, where), passesWhere({ done: true, floor: '02' }, where)];

        // Assert
        expect(where).toEqual({ done: 'true', floor: '2' });
        expect(kept).toEqual([true, false, false]);
    });

    it('should match a boolean field by its text and arrange nothing for an empty filter', () => {
        // Arrange
        const where = readWhere({ active: 'true' });

        // Act
        const active = passesWhere({ active: true }, where);
        const inactive = passesWhere({ active: false }, where);
        const none = whereArrangement(readWhere({}), () => () => undefined);

        // Assert
        expect(active).toBe(true);
        expect(inactive).toBe(false);
        expect(none).toBeUndefined();
    });

    it('should compare by the field type and skip values that are not scalars', () => {
        // Arrange
        const where = readWhere({ floor: '2', rate: '-1.5', list: [1], none: null });

        // Act
        const matched = [passesWhere({ floor: 2, rate: -1.5 }, where), passesWhere({ floor: '2', rate: '-1.5' }, where)];
        const loose = [passesWhere({ floor: 2, rate: -1.5 }, readWhere({ floor: '02' })), passesWhere({ floor: 2 }, readWhere({ floor: '2.0' })), passesWhere({ flag: 1 }, readWhere({ flag: 'true' }))];

        // Assert
        expect(where).toEqual({ floor: '2', rate: '-1.5' });
        expect(matched).toEqual([true, true]);
        expect(loose).toEqual([false, false, false]);
    });
});
