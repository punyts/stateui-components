import { inspectShown, inspectStep, refusalText } from './inspectWrites.js';

const WORDS = {
    saving: 'Saving…',
    saved: 'Saved',
    changedElsewhere: 'Changed elsewhere',
    changeRefused: 'Refused',
    nameTaken: '{name} is taken',
    refusedElsewhere: 'Broken at {path}',
    refusedRule: 'A rule names it',
    refusedPath: 'No text at {path}',
    nameShape: 'Bad name {name}',
    lang: 'en'
};

const PANEL = '$.screens.home';
const document = {
    screens: { home: { root: { component: 'panel', children: { a: { component: 'text' }, b: { component: 'button' }, c: { component: 'text' } } } } }
};
const info = (path: string, settings: Record<string, unknown> = {}) => ({ path, settings, component: { properties: { label: { default: 'Go' } } } });
const sources = (extra: Record<string, unknown>) => ({ app: 'shop', selected: `${PANEL}.children.b`, info: info(`${PANEL}.children.b`), live: { document }, tab: 'properties', ...extra });

describe('inspectStep', () => {
    it('should send a property set as a nodes write and say it is saving', () => {
        // Arrange
        const ask = { kind: 'property', name: 'label', value: 'Buy', at: 1 };

        // Act
        const { next } = inspectStep(null, sources({ ask }), WORDS);
        const shown = inspectShown(next, 'shop');

        // Assert
        expect(shown['nodes']).toMatchObject({ app: 'shop', operations: [{ op: 'set', path: `${PANEL}.children.b.label`, value: 'Buy' }] });
        expect(shown['views']).toBeNull();
        expect(shown['said']).toMatchObject({ text: 'Saving…', refused: false });
    });

    it('should not write a property that holds its default already', () => {
        // Arrange
        const ask = { kind: 'property', name: 'label', value: 'Go', at: 1 };

        // Act
        const { next } = inspectStep(null, sources({ ask }), WORDS);

        // Assert
        expect(inspectShown(next, 'shop')['nodes']).toBeNull();
    });

    it('should move the selected part after its next sibling in the live document', () => {
        // Arrange
        const ask = { kind: 'move', step: 1, at: 1 };

        // Act
        const { next } = inspectStep(null, sources({ ask }), WORDS);

        // Assert
        expect(inspectShown(next, 'shop')['nodes']).toMatchObject({ operations: [{ op: 'move', path: `${PANEL}.children.b`, after: 'c' }] });
    });

    it("should send a section's nodes and then its units, one at a time, with the Undo step on the first", () => {
        // Arrange
        const write = { what: 'edit', operations: [{ op: 'set', path: 'x', value: 1 }], back: [{ op: 'remove', path: 'x' }], units: [{ unit: 'rules.r', value: {} }], undo: [{ operations: [{ op: 'remove', path: 'x' }] }, { units: [{ unit: 'rules.r', value: null }] }], held: { open: true } };
        const first = inspectStep(null, sources({ ask: { kind: 'section', section: 'events', write, at: 1 } }), WORDS).next;

        // Act
        const second = inspectStep(first, sources({ ask: { kind: 'section', section: 'events', write, at: 1 }, nodesStatus: { state: 'ready' } }), WORDS).next;
        const shown = inspectShown(second, 'shop');

        // Assert
        expect(inspectShown(first, 'shop')['nodes']).toMatchObject({ undo: { what: 'edit', back: [{ effect: 'nodesWrite' }, { effect: 'viewsWrite', request: { what: 'logic' } }] } });
        expect(shown['nodes']).toBeNull();
        expect(shown['views']).toMatchObject({ what: 'logic', units: [{ unit: 'rules.r' }] });
        expect(shown['keep']).toBeNull();
    });

    it("should keep what the section holds once the last write of its change is made", () => {
        // Arrange
        const write = { what: 'edit', operations: [{ op: 'set', path: 'x', value: 1 }], back: [], held: { open: true } };
        const first = inspectStep(null, sources({ ask: { kind: 'section', section: 'layout', write, at: 1 } }), WORDS).next;

        // Act
        const shown = inspectShown(inspectStep(first, sources({ ask: { kind: 'section', section: 'layout', write, at: 1 }, nodesStatus: { state: 'ready' } }), WORDS).next, 'shop');

        // Assert
        expect(shown['keep']).toMatchObject({ section: 'layout', held: { open: true } });
        expect(shown['said']).toMatchObject({ text: 'Saved' });
    });

    it('should say a refusal by its code, drop the rest of its change and read the part again', () => {
        // Arrange
        const write = { what: 'edit', operations: [{ op: 'set', path: 'x', value: 1 }], back: [], units: [{ unit: 'rules.r', value: {} }] };
        const first = inspectStep(null, sources({ ask: { kind: 'section', section: 'events', write, at: 1 } }), WORDS).next;
        const error = { reason: 'status', status: 400, value: { errors: [{ code: 'SUI-ROUTE-SCREEN', statePath: 'screens.other.root.on.press', severity: 'error' }] } };

        // Act
        const shown = inspectShown(inspectStep(first, sources({ ask: { kind: 'section', section: 'events', write, at: 1 }, nodesStatus: { state: 'error' }, nodesError: error }), WORDS).next, 'shop');

        // Assert
        expect(shown['said']).toMatchObject({ text: 'Broken at screens.other.root.on.press', refused: true });
        expect(shown['views']).toBeNull();
        expect(shown['again']).toBe(1);
    });

    it("should say a section's problem without writing", () => {
        // Arrange
        const ask = { kind: 'section', section: 'name', write: { problem: 'nameShape', values: { name: '1x' } }, at: 1 };

        // Act
        const shown = inspectShown(inspectStep(null, sources({ ask }), WORDS).next, 'shop');

        // Assert
        expect(shown['said']).toMatchObject({ text: 'Bad name 1x', refused: true });
        expect(shown['nodes']).toBeNull();
    });

    it('should let go of the selection when the part removed held it', () => {
        // Arrange
        const ask = { kind: 'remove', at: 1 };
        const first = inspectStep(null, sources({ ask }), WORDS).next;

        // Act
        const shown = inspectShown(inspectStep(first, sources({ ask, nodesStatus: { state: 'ready' } }), WORDS).next, 'shop');

        // Assert
        expect(inspectShown(first, 'shop')['nodes']).toMatchObject({ operations: [{ op: 'remove', path: `${PANEL}.children.b` }] });
        expect(shown['select']).toMatchObject({ path: '' });
    });
});

describe('refusalText', () => {
    it('should name the part a taken name was given', () => {
        // Act
        const said = refusalText({ code: 'SUI-NODE-ID-TWICE' }, [{ op: 'set', path: 'a.@id', value: 'total' }], WORDS);

        // Assert
        expect(said).toBe('total is taken');
    });

    it("should word a refused link to what is no longer there, and leave another refusal's message as it is", () => {
        // Arrange
        const missing = { code: 'SUI-LINK-MISSING', message: 'Link target x is missing' };
        const words = { ...WORDS, refusedLink: 'What this links to is no longer there' };

        // Act
        const worded = refusalText(missing, [{ op: 'set', path: '$.screens.home.children.name.<-value', value: '#gone.value' }], words);
        const elsewhere = refusalText(missing, [{ op: 'set', path: '$.screens.home.children.name.value', value: 'x' }], words);

        // Assert
        expect(worded).toBe('What this links to is no longer there');
        expect(elsewhere).toBe('Link target x is missing');
    });
});
