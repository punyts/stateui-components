import { blocksShown, blocksStep, rankLibrary } from './blocksView.js';
import type { BlocksHeld } from './blocksView.js';

const WORDS = {
    saving: 'Saving', saved: 'Saved', cancelled: 'Cancelled.', all: 'All', pick: 'Drag a component', hint: 'Press a block', placeInto: 'Pick a component to add to {part}',
    placeIntoHint: 'Press a component to add it to {part}', placeComponent: 'Click where the {component} goes.', placeData: 'Click the table for {title}.', placeDataApp: 'Click the board for {title}.',
    placeScreen: 'Click the gap for {title}.', placeTheme: 'Click the board for the {title} theme.', undoPlace: 'Place {part}', askScreen: 'Add the screen "{title}" ({from}).', screenAfter: 'Put it after {screen}.',
    screenFirst: 'Put it first.', linked: '{part} now shows {title}.', themed: 'Now uses {title}.', layoutName: '{type} layout', layout_row: 'Side by side', cat_forms: 'Forms', changedElsewhere: 'Changed elsewhere'
};
const DOCUMENT = { screens: { home: { root: { component: 'panel', children: { button: { component: 'button' }, list: { component: 'table' } } } } } };
const CATALOG = { components: [{ name: 'button', category: 'forms', summary: 'A button: presses', icon: 'click' }, { name: 'text', category: 'content' }], categories: ['forms', 'content'], layouts: { row: {}, column: {} }, icons: { click: { d: 'M0' } } };

/** Runs the step over the sources given, each laid over the last ones */
function run(held: BlocksHeld | null, sources: Record<string, unknown>): { held: BlocksHeld; shown: Record<string, unknown> } {
    const { next } = blocksStep(held, { app: 'shop', tool: 'select', live: { document: DOCUMENT }, screen: 'home', ...sources }, WORDS);
    return { held: next, shown: blocksShown(next, 'shop', WORDS) };
}

const listed = (): BlocksHeld => run(null, { catalog: CATALOG, catalogStatus: { state: 'ready' } }).held;

describe('blocksView', () => {
    it('should list the layouts first, then the components, with their groups and icons', () => {
        // Arrange
        const held = listed();

        // Act
        const shown = blocksShown(held, 'shop', WORDS);

        // Assert
        const rows = Object.values(shown['rows'] as Record<string, Record<string, unknown>>);
        expect(rows.map((row) => row['name'])).toEqual(['row layout', 'column layout', 'button', 'text']);
        expect(rows[2]).toMatchObject({ summary: 'A button', icon: 'click' });
        expect(shown['icons']).toEqual({ click: { d: 'M0' } });
        expect(shown['groups']).toEqual({ all: { _label: 'All' }, forms: { _label: 'Forms' }, content: { _label: 'content' } });
    });

    it('should rank a name typed before names that start with it and summaries that have it', () => {
        // Arrange
        const library = [{ name: 'textField', category: 'forms' }, { name: 'list', category: 'data', summary: 'shows text rows' }, { name: 'text', category: 'content' }];

        // Act
        const ranked = rankLibrary(library, 'text', 'all', 10);

        // Assert
        expect(ranked.map((entry) => entry.name)).toEqual(['text', 'textField', 'list']);
    });

    it('should place a component pressed where a drop zone says, named, undoable and selected', () => {
        // Arrange
        const pressed = run(listed(), { ask: { kind: 'press', name: 'button', at: 1 } });

        // Act
        const placed = run(pressed.held, { tool: 'place', ask: { kind: 'press', name: 'button', at: 1 }, relay: { kind: 'dropZone', value: { target: '$.screens.home', flow: 'column', after: 'list' }, at: 2 } });

        // Assert
        expect(pressed.shown).toMatchObject({ dropping: { kind: 'part' }, placingHint: 'Click where the button goes.', notPlacing: false, busy: true, open: { value: false } });
        expect(pressed.shown['tool']).toMatchObject({ value: 'place' });
        expect(placed.shown['nodes']).toMatchObject({
            app: 'shop',
            operations: [{ op: 'add', path: '$.screens.home', value: { component: 'button' }, key: 'button2', after: 'list' }],
            undo: { what: 'Place button', back: [{ effect: 'nodesWrite', request: { app: 'shop', operations: [{ op: 'remove', path: '$.screens.home.children.button2' }] } }] }
        });
        expect(placed.shown).toMatchObject({ dropping: null, notPlacing: true, select: { path: '$.screens.home.children.button2' }, tool: { value: 'select' } });
    });

    it('should add a component pressed at the end of the container a + aimed at, the library its components only', () => {
        // Arrange
        const aimed = run(listed(), { relay: { kind: 'xrayAdd', value: { path: '$.screens.home', key: 'home', layout: 'row', accepts: ['text'] }, at: 1 } });

        // Act
        const added = run(aimed.held, { open: true, relay: { kind: 'xrayAdd', value: { path: '$.screens.home', key: 'home', layout: 'row', accepts: ['text'] }, at: 1 }, ask: { kind: 'press', name: 'text', at: 2 } });

        // Assert
        expect(aimed.shown).toMatchObject({ aimed: true, open: { value: true }, hint: 'Press a component to add it to home', placingHint: 'Pick a component to add to home' });
        expect(Object.values(aimed.shown['rows'] as Record<string, Record<string, unknown>>).map((row) => row['name'])).toEqual(['text']);
        expect(added.shown['nodes']).toMatchObject({ operations: [{ op: 'add', path: '$.screens.home', value: { component: 'text' }, key: 'text' }] });
        expect(added.shown).toMatchObject({ aimed: false, open: { value: false } });
    });

    it('should cancel what is placed with Escape and keep a drag let go off a zone for the drop that ends it', () => {
        // Arrange
        const grabbed = run(listed(), { ask: { kind: 'grab', name: 'button', at: 1 } });
        const let_go = run(grabbed.held, { tool: 'place', ask: { kind: 'dragEnd', at: 2 } });

        // Act
        const dropped = run(let_go.held, { tool: 'place', ask: { kind: 'dragEnd', at: 2 }, relay: { kind: 'dropZone', value: { target: '$.screens.home', flow: 'column' }, at: 3 } });
        const escaped = run(run(listed(), { ask: { kind: 'press', name: 'button', at: 1 } }).held, { tool: 'place', ask: { kind: 'press', name: 'button', at: 1 }, heard: { key: 'escape', at: 4 } });

        // Assert
        expect(let_go.shown).toMatchObject({ notPlacing: true, said: { text: 'Cancelled.' } });
        expect(dropped.shown['nodes']).toMatchObject({ operations: [{ op: 'add', path: '$.screens.home', key: 'button2' }] });
        expect(escaped.shown).toMatchObject({ notPlacing: true, busy: false, said: { text: 'Cancelled.' }, tool: { value: 'select' } });
    });

    it('should bind a dataset dropped on a part that shows records and link the part to it', () => {
        // Arrange
        const shown = run(listed(), { layer: 'data' });
        const read = run(shown.held, { layer: 'data', layerValue: { blocks: [{ name: 'business.orders', title: 'Orders', group: 'business', icon: 'database' }] }, layerStatus: { state: 'ready' } });
        const library = { catalog: { components: [{ name: 'table', shape: { records: { property: 'rows' } } }, { name: 'panel' }, { name: 'button' }] } };
        const placing = run(read.held, { layer: 'data', layerStatus: { state: 'ready' }, library, ask: { kind: 'press', name: 'business.orders', at: 5 } });
        const part = { node: '$.screens.home.children.list', key: 'list', component: 'table', property: 'rows', literal: false, bare: true };

        // Act
        const sent = run(placing.held, { layer: 'data', layerStatus: { state: 'ready' }, tool: 'place', ask: { kind: 'press', name: 'business.orders', at: 5 }, relay: { kind: 'dropZone', value: { target: part.node, flow: 'records', part }, at: 6 } });
        const linked = run(sent.held, { layer: 'data', layerStatus: { state: 'ready' }, tool: 'select', ask: { kind: 'press', name: 'business.orders', at: 5 }, relay: { kind: 'dropZone', value: { target: part.node, flow: 'records', part }, at: 6 }, blocksStatus: { state: 'ready' }, blocksValue: { path: '$.data.orders', fill: { columns: { id: {} } } } });

        // Assert
        expect(shown.shown['layerRead']).toMatchObject({ app: 'shop', layer: 'data' });
        expect(placing.shown['placingHint']).toMatch(/^Click the (table|board) for Orders\.$/);
        expect(sent.shown['blocks']).toMatchObject({ app: 'shop', layer: 'data', name: 'business.orders', component: 'table' });
        expect(linked.shown['nodes']).toMatchObject({ operations: [{ op: 'set', path: '$.screens.home.children.list.<-rows', value: '$.data.orders' }, { op: 'set', path: '$.screens.home.children.list.columns', value: { id: {} } }] });
    });

    it('should ask the agent for a library screen dropped in a gap of the board', () => {
        // Arrange
        const read = run(run(listed(), { layer: 'screens' }).held, { layer: 'screens', layerValue: { blocks: [{ name: 'shop.cart', title: 'Cart', group: 'business', from: 'lib/cart@1' }] }, layerStatus: { state: 'ready' } });
        const placing = run(read.held, { layer: 'screens', layerStatus: { state: 'ready' }, ask: { kind: 'press', name: 'shop.cart', at: 2 } });

        // Act
        const asked = run(placing.held, { layer: 'screens', layerStatus: { state: 'ready' }, tool: 'place', ask: { kind: 'press', name: 'shop.cart', at: 2 }, relay: { kind: 'blockZone', value: { after: 'home' }, at: 3 } });

        // Assert
        expect(placing.shown).toMatchObject({ zones: 'gaps', dropping: null, placingHint: 'Click the gap for Cart.' });
        expect(asked.shown['chat']).toMatchObject({ text: 'Add the screen "Cart" (lib/cart@1). Put it after home.' });
        expect(asked.shown).toMatchObject({ zones: '', tool: { value: 'select' } });
    });

    it('should say a placing write that changed elsewhere', () => {
        // Arrange
        const pressed = run(listed(), { ask: { kind: 'press', name: 'button', at: 1 } });
        const sent = run(pressed.held, { tool: 'place', ask: { kind: 'press', name: 'button', at: 1 }, relay: { kind: 'dropZone', value: { target: '$.screens.home', flow: 'column' }, at: 2 } });

        // Act
        const refused = run(sent.held, { tool: 'select', ask: { kind: 'press', name: 'button', at: 1 }, relay: { kind: 'dropZone', value: { target: '$.screens.home', flow: 'column' }, at: 2 }, nodesStatus: { state: 'error' }, nodesError: { status: 409 } });

        // Assert
        expect(refused.shown).toMatchObject({ nodes: null, said: { text: 'Changed elsewhere', refused: true } });
    });
});
