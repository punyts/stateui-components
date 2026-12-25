import { sideUnit } from './sideUnit.js';

const WORDS: Record<string, string> = {
    views_logic_choose: 'Choose',
    views_logic_fitsNot: 'The form does not show {part}',
    views_logic_refusedAt: '{label}: {message}',
    views_logic_unitChanged: 'Changed elsewhere',
    views_notJson: 'Not JSON',
    views_unit_rule: 'Rule',
    views_runs_server: 'On the server'
};

/** A logic read: a rule of the app's that sets a field when a status is done */
function logic(value: unknown = { when: { path: '$.data.orders.status', is: 'done' }, do: [{ command: 'set', target: '$.data.orders.closed', value: true }] }) {
    return { units: [{ group: 'rules', name: 'close', kind: 'rule', runs: 'server', own: true, value }], functions: [] };
}
const START = { go: 'start', at: 1, open: { go: 'open', unit: 'rules.close' }, logic: logic(), scope: {} };

describe('sideUnit', () => {
    it('should open an own rule as a form of lines', () => {
        // Arrange
        const edit = START;

        // Act
        const { unit, request } = sideUnit(null, edit, WORDS);

        // Assert
        expect(unit.id).toBe('rules.close');
        expect(unit.mode).toBe('form');
        expect(unit.drawn['noUnit']).toBe(false);
        expect((unit.drawn['unitLines'] as unknown[]).length).toBeGreaterThan(0);
        expect(request).toBeNull();
    });

    it('should open a module unit as JSON that is not saved here', () => {
        // Arrange
        const read = { units: [{ group: 'tables', name: 'prices', kind: 'table', runs: 'browser', own: false, module: 'shop', value: { rows: [] } }] };

        // Act
        const { unit } = sideUnit(null, { go: 'start', at: 1, open: { go: 'open', unit: 'tables.prices' }, logic: read, scope: {} }, WORDS);

        // Assert
        expect(unit.mode).toBe('module');
        expect(unit.drawn['noSave']).toBe(true);
    });

    it('should hold a form whose objects have no key with a dot, which a state path would split', () => {
        // Arrange
        const { unit } = sideUnit(null, START, WORDS);
        const asJson = sideUnit(unit, { go: 'json', at: 2, rows: [] }, WORDS).unit;

        // Act
        const back = sideUnit(asJson, { go: 'form', at: 3, code: asJson.code }, WORDS).unit;

        // Assert
        const dotted: string[] = [];
        const walk = (value: unknown): void => {
            if (Array.isArray(value)) value.forEach(walk);
            else if (typeof value === 'object' && value !== null) for (const [key, each] of Object.entries(value)) { if (key.includes('.')) dotted.push(key); walk(each); }
        };
        walk(back.form);
        expect(back.mode).toBe('form');
        expect(dotted).toEqual([]);
        expect(Array.isArray(back.form?.held)).toBe(true);
    });

    it('should apply no edit older than the state', () => {
        // Arrange
        const { unit } = sideUnit(null, { ...START, at: 5 }, WORDS);

        // Act
        const after = sideUnit(unit, { go: 'json', at: 4 }, WORDS);

        // Assert
        expect(after.unit.mode).toBe('form');
        expect(after.unit.at).toBe(5);
    });

    it('should switch to JSON and back to the form', () => {
        // Arrange
        const { unit } = sideUnit(null, START, WORDS);

        // Act
        const asJson = sideUnit(unit, { go: 'json', at: 2, rows: [] }, WORDS).unit;
        const back = sideUnit(asJson, { go: 'form', at: 3, code: asJson.code }, WORDS).unit;

        // Assert
        expect(asJson.mode).toBe('json');
        expect(JSON.parse(asJson.code)).toEqual(logic().units[0]?.value);
        expect(back.mode).toBe('form');
    });

    it('should save the unit with the Undo step back to what the app held', () => {
        // Arrange
        const { unit } = sideUnit(null, START, WORDS);
        const asJson = sideUnit(unit, { go: 'json', at: 2, rows: [] }, WORDS).unit;
        const changed = { when: { path: '$.data.orders.status', is: 'paid' }, do: [] };

        // Act
        const { request, unit: saving } = sideUnit(asJson, { go: 'save', at: 3, app: 'shop', code: JSON.stringify(changed), logic: logic() }, WORDS);

        // Assert
        expect(request).toEqual({
            app: 'shop',
            what: 'logic',
            unit: 'rules.close',
            value: changed,
            sent: 3,
            undo: { what: 'rules.close', back: [{ effect: 'viewsWrite', request: { app: 'shop', what: 'logic', units: [{ unit: 'rules.close', value: logic().units[0]?.value }] } }] }
        });
        expect(saving.saving).toBe(3);
    });

    it('should hold what the logic read after a save holds, so the next read again is not a change elsewhere', () => {
        // Arrange
        const { unit } = sideUnit(null, START, WORDS);
        const asJson = sideUnit(unit, { go: 'json', at: 2, rows: [] }, WORDS).unit;
        const changed = { when: { path: '$.data.orders.status', is: 'paid' }, do: [] };
        const saving = sideUnit(asJson, { go: 'save', at: 3, app: 'shop', code: JSON.stringify(changed), logic: logic() }, WORDS).unit;

        // Act
        const saved = sideUnit(saving, { go: 'saved', at: 4, logic: logic(changed) }, WORDS).unit;
        const again = sideUnit(saved, { go: 'reread', at: 5, logic: logic(changed) }, WORDS).unit;

        // Assert
        expect(saved).toMatchObject({ saving: 0, held: changed, note: '' });
        expect(again.note).toBe('');
    });

    it('should note JSON typed that does not parse', () => {
        // Arrange
        const { unit } = sideUnit(null, START, WORDS);
        const asJson = sideUnit(unit, { go: 'json', at: 2, rows: [] }, WORDS).unit;

        // Act
        const { request, unit: noted } = sideUnit(asJson, { go: 'save', at: 3, app: 'shop', code: '{', logic: logic() }, WORDS);

        // Assert
        expect(request).toBeNull();
        expect(noted.note).toBe('Not JSON');
    });

    it('should say the unit changed elsewhere when a read again differs from what it held', () => {
        // Arrange
        const { unit } = sideUnit(null, START, WORDS);

        // Act
        const same = sideUnit(unit, { go: 'reread', at: 2, logic: logic() }, WORDS).unit;
        const changed = sideUnit(unit, { go: 'reread', at: 2, logic: logic({ when: { path: '$.data.x', is: 1 }, do: [] }) }, WORDS).unit;

        // Assert
        expect(same.note).toBe('');
        expect(changed.note).toBe('Changed elsewhere');
    });
});
