import { describe, expect, it } from 'vitest';
import { logicNew, logicSaid, logicView, logicWrite } from './logicView.js';

/** The page's English words, as its hidden texts say them */
const EN: Record<string, string> = {
    machine: 'Machine', rule: 'Rule', table: 'Table', compute: 'Compute', effect: 'Effect', guard: 'Guard', reads: 'reads', writes: 'writes', was: 'was', after: 'after', when: 'when',
    runsWhenPressed: 'Runs when {part} is pressed', unitFailed: 'Failed when it last ran: {reason}', fromModule: 'From the logic module {module}: change it there.',
    mustServer: 'This one stays on the server: it guards data, calls out or uses $.server.', unitNameNeeded: 'Give it a name first.',
    unitTaken: 'There is already a unit named {name}. Choose another name.', deleteConfirm: 'Delete {name}?', saving: 'Saving…', saved: 'Saved', refused: 'The change was refused.',
    changedElsewhere: 'This changed somewhere else. It was read again; try once more.'
};

/** A logic read of three units: a rule of the app's on a press, an effect of the app's, and a table from a module, in the browser */
const READ = {
    revision: 4,
    units: [
        { group: 'rules', kind: 'rule', name: 'total', runs: 'server', reads: ['$.data.cart.items'], writes: ['$.data.cart.total'], value: { when: { path: '#pay.pressed' }, do: [{ command: 'set', target: '$.data.cart.total', value: 0 }] }, own: true },
        { group: 'effects', kind: 'effect', name: 'send', runs: 'server', reads: [], writes: [], value: { request: '$.data.cart.request', run: [] }, own: true, failed: 'no answer' },
        { group: 'tables', kind: 'table', name: 'rates', runs: 'browser', reads: [], writes: [], value: { inputs: { zone: {} }, outputs: { rate: {} }, runs: 'browser' }, own: false, module: 'pricing' }
    ],
    handlers: [{ screen: 'cart', node: '$.screens.cart.root.children.pay', event: 'press', commands: [{ command: 'navigate' }] }]
};

describe('logicView', () => {
    it('should draw a card per unit in its lane, with what it does, its paths, its failure and where it may move', () => {
        // Act
        const view = logicView(READ, 'rules.total', 0, EN);

        // Assert
        expect(view['units']).toEqual([
            { id: 'rules.total', runs: 'server', order: 1, kind: 'Rule', title: 'total', does: 'Runs when pay is pressed → set $.data.cart.total', paths: 'reads $.data.cart.items  writes $.data.cart.total', chosen: true, fixed: false, noServer: true, noBrowser: false, failure: '', noFailure: true },
            { id: 'effects.send', runs: 'server', order: 2, kind: 'Effect', title: 'send', does: '$.data.cart.request → —', paths: '', chosen: false, fixed: false, noServer: true, noBrowser: true, failure: 'Failed when it last ran: no answer', noFailure: false },
            { id: 'tables.rates', runs: 'browser', order: 3, kind: 'Table', title: 'rates', does: 'zone → rate', paths: '', chosen: false, fixed: true, noServer: true, noBrowser: true, failure: '', noFailure: true }
        ]);
        expect(view['handlers']).toEqual([{ id: 'h0', screen: 'cart', does: '.children.pay · press → navigate' }]);
        expect(view).toMatchObject({ hasUnits: true, noHandlers: false });
    });

    it('should draw nothing before the read', () => {
        // Act
        const view = logicView(undefined, '', 0, EN);

        // Assert
        expect(view).toEqual({ units: [], handlers: [], hasUnits: false, noHandlers: true });
    });
});

describe('logicWrite', () => {
    const cards = (lanes: Record<string, string>) => READ.units.map((unit) => ({ id: `${unit.group}.${unit.name}`, runs: lanes[`${unit.group}.${unit.name}`] ?? unit.runs }));

    it('should move a card dragged to the browser lane, with the Undo step that sets it back', () => {
        // Act
        const write = logicWrite('a1', READ, cards({ 'rules.total': 'browser' }), '', '', EN);

        // Assert
        const held = READ.units[0]?.value;
        expect(write).toEqual({
            request: { app: 'a1', what: 'logic', unit: 'rules.total', value: { ...held, runs: 'browser' }, sent: 4, undo: { what: 'rules.total', back: [{ effect: 'viewsWrite', request: { app: 'a1', what: 'logic', units: [{ unit: 'rules.total', value: held }] } }] } },
            refusal: '',
            question: ''
        });
    });

    it("should refuse to move an effect to the browser and a module's unit at all, and ask nothing while the cards are where the read has them", () => {
        // Act
        const effect = logicWrite('a1', READ, cards({ 'effects.send': 'browser' }), '', '', EN);
        const module = logicWrite('a1', READ, cards({ 'tables.rates': 'server' }), '', '', EN);
        const none = logicWrite('a1', READ, cards({}), '', '', EN);

        // Assert
        expect(effect).toMatchObject({ request: null, refusal: EN['mustServer'] });
        expect(module).toMatchObject({ request: null, refusal: 'From the logic module pricing: change it there.' });
        expect(none).toEqual({ request: null, refusal: '', question: '' });
    });

    it('should ask to confirm a delete, and remove the unit once it is confirmed, with the Undo step that makes it again', () => {
        // Act
        const asked = logicWrite('a1', READ, cards({}), 'rules.total', '', EN);
        const confirmed = logicWrite('a1', READ, cards({}), 'rules.total', 'delete', EN);

        // Assert
        expect(asked).toEqual({ request: null, refusal: '', question: 'Delete total?' });
        expect(confirmed['request']).toMatchObject({ app: 'a1', what: 'logic', unit: 'rules.total', remove: true, undo: { back: [{ request: { units: [{ unit: 'rules.total', value: READ.units[0]?.value }] } }] } });
    });
});

describe('logicNew', () => {
    it('should name a new unit as typed, trimmed, and refuse no name or a name its group has', () => {
        // Act
        const made = logicNew(READ, 'machines', ' checkout ', EN);
        const unnamed = logicNew(READ, 'rules', '  ', EN);
        const taken = logicNew(READ, 'rules', 'total', EN);
        const otherGroup = logicNew(READ, 'computes', 'total', EN);

        // Assert
        expect(made).toEqual({ group: 'machines', name: 'checkout', refusal: '' });
        expect(unnamed).toEqual({ group: 'rules', name: '', refusal: 'Give it a name first.' });
        expect(taken).toEqual({ group: 'rules', name: '', refusal: 'There is already a unit named total. Choose another name.' });
        expect(otherGroup).toEqual({ group: 'computes', name: 'total', refusal: '' });
    });
});

describe('logicSaid', () => {
    it('should say the last thing that happened: a write under way, answered or refused, a refusal of its own, or what the editor said', () => {
        // Act
        const saving = logicSaid({ state: 'loading', at: 5 }, null, '', 0, {}, EN);
        const saved = logicSaid({ state: 'ready', at: 5 }, null, 'Give it a name first.', 3, {}, EN);
        const own = logicSaid({ state: 'ready', at: 5 }, null, 'Give it a name first.', 7, {}, EN);
        const conflict = logicSaid({ state: 'error', at: 5 }, { status: 409 }, '', 0, {}, EN);
        const outside = logicSaid({ state: 'ready', at: 5 }, null, '', 0, { status: '', refusal: 'Not valid', at: 9 }, EN);
        const nothing = logicSaid(undefined, undefined, '', 0, undefined, EN);

        // Assert
        expect(saving).toEqual({ status: 'Saving…', refusal: '', noRefusal: true, refusalOpen: false });
        expect(saved).toMatchObject({ status: 'Saved', refusal: '' });
        expect(own).toMatchObject({ status: '', refusal: 'Give it a name first.', noRefusal: false, refusalOpen: true });
        expect(conflict).toMatchObject({ refusal: EN['changedElsewhere'] });
        expect(outside).toMatchObject({ refusal: 'Not valid' });
        expect(nothing).toEqual({ status: '', refusal: '', noRefusal: true, refusalOpen: false });
    });
});
