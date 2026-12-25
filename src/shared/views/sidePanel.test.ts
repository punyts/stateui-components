import { SIDE_RECORDS, sideAct, sideMade, sideReads, sideSaid, sideShow } from './sidePanel.js';

const WORDS: Record<string, string> = {
    views_create: 'Create',
    views_name: 'Name',
    views_model: 'Model',
    views_firstRecord: 'First record',
    views_addTo: 'Add to {path}',
    views_ofModel: 'Of {model}',
    views_removeRecord: 'Remove',
    views_removeRecordAsk: 'Remove {key}?',
    views_newRecord: 'New record',
    views_add: 'Add',
    views_recordEmpty: 'Fill in a field',
    views_notJson: 'Not JSON',
    views_saving: 'Saving',
    views_saved: 'Saved',
    views_changedElsewhere: 'Changed elsewhere',
    views_themeTaken: '{name} is taken',
    views_unreachable: 'Unreachable',
    views_refused: 'Refused',
    views_new_dataset: 'New dataset',
    views_fieldName: 'Field',
    views_fieldType: 'Type',
    views_addField: 'Add field',
    views_removeField: 'Remove',
    kind_dataset: 'Dataset'
};

/** A graph read: the app, a model of two fields, a dataset of it the app binds, and the data branch to add to */
function graph() {
    return {
        nodes: [
            { id: '$', parent: null, kind: 'owner', label: '$', used: true },
            { id: '$.apps', parent: '$', kind: 'branch', label: 'apps', used: true, add: 'app' },
            { id: '$.apps.shop', parent: '$.apps', kind: 'app', label: 'Shop', used: true, current: true },
            { id: '$.apps.shop.screens.home', parent: '$.apps.shop', kind: 'screen', label: 'home', used: true },
            { id: '$.models', parent: '$', kind: 'branch', label: 'models', used: true, add: 'model' },
            { id: '$.models.order', parent: '$.models', kind: 'model', label: 'order', used: true, add: 'field' },
            { id: '$.models.order.title', parent: '$.models.order', kind: 'field', label: 'title', note: 'string', used: true },
            { id: '$.models.order.total', parent: '$.models.order', kind: 'field', label: 'total', note: 'number', used: true },
            { id: '$.data', parent: '$', kind: 'branch', label: 'data', used: true, add: 'dataset' },
            { id: '$.data.orders', parent: '$.data', kind: 'dataset', label: 'orders', note: 'order', used: true, add: 'record' }
        ]
    };
}

/** The dataset read of orders: one record */
const ORDERS = { kind: 'data', name: 'orders', revision: 3, model: 'order', fields: { title: { type: 'string' }, total: { type: 'number' } }, records: { r1: { title: 'Lamp', total: 12 } }, count: 1 };

describe('sideReads', () => {
    it('should read the dataset of a dataset opened, again at a later stamp', () => {
        // Arrange
        const open = { from: 'net', go: 'open', id: '$.data.orders', at: 5 };

        // Act
        const reads = sideReads('shop', open, graph(), 9);

        // Assert
        expect(reads).toEqual({ part: { app: 'shop', kind: 'data', name: 'orders', at: 9 }, state: null, go: null });
    });

    it('should go to a screen opened instead of reading anything', () => {
        // Arrange
        const open = { from: 'net', go: 'open', id: '$.apps.shop.screens.home', at: 5 };

        // Act
        const reads = sideReads('shop', open, graph(), 0);

        // Assert
        expect(reads).toEqual({ part: null, state: null, go: { to: 'screen', name: 'home', at: 5 } });
    });

    it('should read nothing for a logic unit or before the app is known', () => {
        // Arrange
        const logic = { from: 'logic', go: 'open', id: 'rules.save', at: 1 };
        const net = { from: 'net', go: 'open', id: '$.data.orders', at: 1 };

        // Act
        const ofLogic = sideReads('shop', logic, graph(), 0);
        const noApp = sideReads('', net, graph(), 0);

        // Assert
        expect(ofLogic).toEqual({ part: null, state: null, go: null });
        expect(noApp).toEqual({ part: null, state: null, go: null });
    });
});

describe('sideShow', () => {
    it('should show a dataset opened as a row per field of each record, with the new record form below', () => {
        // Arrange
        const open = { from: 'net', go: 'open', id: '$.data.orders', at: 5 };

        // Act
        const shown = sideShow(open, graph(), ORDERS, null, null, null, null, WORDS);

        // Assert
        expect(shown['part']?.['title']).toBe('orders');
        expect(shown['part']?.['note']).toBe('Of order');
        expect(shown['dataset']?.['records']).toEqual([
            { id: 'r1/title', key: 'r1', keyShown: 'Lamp', field: 'title', value: 'Lamp', label: 'Lamp title', noRemove: false, removeText: 'Remove Lamp' },
            { id: 'r1/total', key: 'r1', keyShown: '', field: 'total', value: '12', label: 'Lamp total', noRemove: true, removeText: 'Remove Lamp' }
        ]);
        expect(shown['form']?.['noForm']).toBe(false);
        expect(shown['form']?.['noRecord']).toBe(false);
    });

    it('should show only the title before the read of the node opened arrives', () => {
        // Arrange
        const open = { from: 'net', go: 'open', id: '$.data.orders', at: 5 };
        const otherRead = { ...ORDERS, name: 'invoices' };

        // Act
        const shown = sideShow(open, graph(), otherRead, null, null, null, null, WORDS);

        // Assert
        expect(shown['part']?.['title']).toBe('orders');
        expect(shown['dataset']).toEqual(SIDE_RECORDS['dataset']);
        expect(shown['part']?.['noNotes']).toBe(true);
    });

    it("should keep a new field's name typed once its type is chosen in a model open in the side", () => {
        // Arrange
        const open = { from: 'net', go: 'open', id: '$.models.order', at: 5 };
        const model = { kind: 'models', name: 'order', revision: 2, fields: { title: { type: 'string' } } };
        const chose = { form: { name: '', choice: 'number', second: 'weight' }, at: 6 };

        // Act
        const shown = sideShow(open, graph(), model, null, null, chose, null, WORDS);

        // Assert
        const form = shown['form']?.['form'] as Record<string, unknown>;
        expect(form['second']).toBe('weight');
        expect(form['choice']).toBe('number');
    });

    it("should draw a new dataset's first record from the model chosen since the side opened", () => {
        // Arrange
        const open = { from: 'net', go: 'add', id: '$.data', at: 5 };
        const chose = { form: { name: 'sales', choice: 'order', second: '' }, at: 6 };

        // Act
        const shown = sideShow(open, graph(), null, null, null, chose, null, WORDS);

        // Assert
        const form = shown['form']?.['form'] as Record<string, unknown>;
        expect(shown['part']?.['title']).toBe('New dataset');
        expect(form['name']).toBe('sales');
        expect(form['choice']).toBe('order');
        expect(form['record']).toEqual([
            { id: 'f-title', label: 'title', value: '', type: 'string' },
            { id: 'f-total', label: 'total', value: '', type: 'number' }
        ]);
    });

    it("should show a logic unit open as sideUnit drew it", () => {
        // Arrange
        const open = { from: 'logic', go: 'open', id: 'rules.save', at: 5 };
        const unit = { id: 'rules.save', drawn: { title: 'save', noUnit: false, unitNote: '' } };

        // Act
        const shown = sideShow(open, graph(), null, null, null, null, unit, WORDS);

        // Assert
        expect(shown['part']?.['title']).toBe('save');
        expect(shown['unit']?.['noUnit']).toBe(false);
    });
});

describe('sideAct', () => {
    const act = (name: string, more: Record<string, unknown> = {}) => ({ name, arg: '', at: 7, app: 'shop', open: { from: 'net', go: 'open', id: '$.data.orders', at: 5 }, graph: graph(), part: ORDERS, ...more });

    it('should write a cell changed at the dataset revision read, and read the dataset again after', () => {
        // Arrange
        const records = [{ id: 'r1/total', key: 'r1', field: 'total', value: '15' }];

        // Act
        const asked = sideAct(act('cell', { arg: 'r1/total', records }), 0, WORDS);

        // Assert
        expect(asked.partWrite).toEqual({ app: 'shop', what: 'data', dataset: 'orders', revision: 3, operations: [{ op: 'set', path: 'r1.total', value: 15 }], at: 7 });
        expect(asked.after).toEqual({ go: 'reopen', at: 7 });
    });

    it('should write nothing for a cell drawn with the value read', () => {
        // Arrange
        const records = [{ id: 'r1/total', key: 'r1', field: 'total', value: '12' }];

        // Act
        const asked = sideAct(act('cell', { arg: 'r1/total', records }), 0, WORDS);

        // Assert
        expect(asked.partWrite).toBeNull();
    });

    it('should ask before it removes a record, and remove it once confirmed', () => {
        // Arrange
        const removing = act('removeRecord', { arg: 'r1' });

        // Act
        const first = sideAct(removing, 0, WORDS);
        const confirmed = sideAct(removing, 7, WORDS);

        // Assert
        expect(first.ask).toEqual({ question: 'Remove Lamp?', at: 7 });
        expect(first.partWrite).toBeNull();
        expect(confirmed.partWrite?.['operations']).toEqual([{ op: 'remove', path: 'r1' }]);
    });

    it('should make a new dataset with the app at its revision, typing its first record', () => {
        // Arrange
        const form = { name: 'sales ', choice: 'order', record: [{ label: 'title', value: 'Desk', type: 'string' }, { label: 'total', value: '40', type: 'number' }] };

        // Act
        const asked = sideAct(act('submit', { open: { from: 'net', go: 'add', id: '$.data', at: 5 }, part: null, form }), 0, WORDS);

        // Assert
        expect(asked.appWrite).toEqual({ app: 'shop', what: 'add', part: 'dataset', name: 'sales', model: 'order', record: { title: 'Desk', total: 40 }, at: 7 });
        expect(asked.after).toEqual({ go: 'close', at: 7 });
    });

    it('should note code that is not JSON instead of saving it', () => {
        // Arrange
        const state = { path: '$.data.cart', value: [] };

        // Act
        const asked = sideAct(act('save', { open: { from: 'net', go: 'open', id: '$.data.orders', at: 5 }, state, code: '{' }), 0, WORDS);

        // Assert
        expect(asked.note).toEqual({ text: 'Not JSON', at: 7 });
        expect(asked.partWrite).toBeNull();
    });
});

describe('sideSaid', () => {
    it('should say saving, saved, and a conflict in the person words', () => {
        // Arrange
        const conflict = { state: 'error', error: { status: 409, value: {} }, at: 3 };

        // Act
        const saving = sideSaid({ state: 'loading', at: 1 }, null, WORDS);
        const saved = sideSaid({ state: 'ready', at: 2 }, null, WORDS);
        const refused = sideSaid(conflict, null, WORDS);

        // Assert
        expect(saving.status).toBe('Saving');
        expect(saved.status).toBe('Saved');
        expect(refused).toEqual({ status: '', noStatus: true, refusal: 'Changed elsewhere', noRefusal: false, refusalOpen: true });
    });

    it('should say the later of a note and a write', () => {
        // Arrange
        const note = { text: 'Not JSON', at: 5 };

        // Act
        const noted = sideSaid({ state: 'ready', at: 4 }, note, WORDS);
        const written = sideSaid({ state: 'ready', at: 6 }, note, WORDS);

        // Assert
        expect(noted.refusal).toBe('Not JSON');
        expect(written.status).toBe('Saved');
    });

    it("should say a theme's name is taken", () => {
        // Arrange
        const taken = { state: 'error', error: { status: 400, value: { reason: 'themeTaken', name: 'dark' } }, at: 1 };

        // Act
        const said = sideSaid(taken, null, WORDS);

        // Assert
        expect(said.refusal).toBe('dark is taken');
    });
});

describe('sideMade', () => {
    it('should add the path a write made once', () => {
        // Arrange
        const done = { value: { path: '$.data.sales' } };

        // Act
        const once = sideMade([], done);
        const again = sideMade(once.next, done);

        // Assert
        expect(once.next).toEqual(['$.data.sales']);
        expect(again.next).toEqual(['$.data.sales']);
    });
});
