import { codePlaceOf, codeShown, codeStep, nodePathOf } from './editorCode.js';
import type { CodeHeld } from './editorCode.js';

const WORDS = {
    code_kind_screen: 'Screen',
    code_kind_app: 'App node',
    code_readonly: 'Read only',
    code_changedElsewhere: 'Changed elsewhere',
    code_notJson: 'Not JSON',
    code_notObject: 'Not an object',
    code_saving: 'Saving',
    code_saved: 'Saved',
    code_unchanged: 'Unchanged',
    code_unreachable: 'Unreachable',
    code_refused: '{count} problems',
    code_refusedOne: 'Refused',
    code_loadFailed: 'Load failed'
};

/** Folds the events in turn, each a new one */
function fold(events: Record<string, unknown>[], from?: CodeHeld): CodeHeld {
    let held: unknown = from;
    events.forEach((event, index) => {
        held = codeStep(held, { ...event, at: index + 1000 * Math.random() }, WORDS).next;
    });
    return held as CodeHeld;
}

const HOME = { revision: 4, body: { root: { component: 'panel' } }, expanded: { root: { component: 'panel', padding: 'md' } } };

/** Entered on the screen home, listed and read */
function opened(): CodeHeld {
    const entered = fold([{ kind: 'enter', view: 'screens', theme: '', selected: '', screen: 'home' }]);
    const listed = fold([{ kind: 'listed', seq: entered.listing, parts: [{ kind: 'app', name: 'app' }, { kind: 'screen', name: 'home' }] }], entered);
    return fold([{ kind: 'read', seq: listed.reading?.seq, answer: HOME }], listed);
}

describe('codeStep', () => {
    it('should list the parts on entering and open the screen worked on, read and laid out', () => {
        // Act
        const held = opened();
        const shown = codeShown(held, 'a1', WORDS);

        // Assert
        expect(shown['parts']).toEqual({ 'app:app': { _label: 'App node' }, 'screen:home': { _label: 'Screen · home' } });
        expect(shown['part']).toBe('screen:home');
        expect(shown['text']).toBe(JSON.stringify(HOME.body, null, 4));
        expect(shown['readonly']).toBe(false);
        expect(shown['revision']).toBe(4);
        expect(shown['read']).toBeNull();
    });

    it('should ask the route for the list and then the part', () => {
        // Act
        const entered = fold([{ kind: 'enter', view: 'screens', theme: '', selected: '', screen: 'home' }]);
        const listed = fold([{ kind: 'listed', seq: entered.listing, parts: [{ kind: 'screen', name: 'home' }] }], entered);

        // Assert
        expect(codeShown(entered, 'a1', WORDS)['list']).toEqual({ app: 'a1', at: entered.listing });
        expect(codeShown(listed, 'a1', WORDS)['read']).toEqual({ app: 'a1', kind: 'screen', name: 'home', at: listed.reading?.seq });
    });

    it('should open the selected node’s part at its path', () => {
        // Act
        const entered = fold([{ kind: 'enter', view: 'screens', theme: '', selected: '$.screens.home.children.title', screen: '' }]);
        const listed = fold([{ kind: 'listed', seq: entered.listing, parts: [{ kind: 'screen', name: 'home' }] }], entered);

        // Assert
        expect(listed.open).toBe('screen:home');
        expect(listed.path).toBe('$.root.children.title');
    });

    it('should keep what is typed as the part’s draft and show it, and show Expanded read only', () => {
        // Act
        const typed = fold([{ kind: 'input', value: '{ "root": {} }' }], opened());
        const expanded = fold([{ kind: 'shown', value: 'expanded' }], typed);

        // Assert
        expect(codeShown(typed, 'a1', WORDS)['text']).toBe('{ "root": {} }');
        expect(codeShown(expanded, 'a1', WORDS)).toEqual(expect.objectContaining({ readonly: true, status: 'Read only', text: JSON.stringify(HOME.expanded, null, 4) }));
        expect(expanded.drafts['screen:home']?.text).toBe('{ "root": {} }');
    });

    it('should refuse to save what is not a JSON object', () => {
        // Act
        const notJson = fold([{ kind: 'input', value: '{ nope' }, { kind: 'save' }], opened());
        const list = fold([{ kind: 'input', value: '[]' }, { kind: 'save' }], opened());

        // Assert
        expect(notJson.status).toBe('Not JSON');
        expect(list.status).toBe('Not an object');
        expect(notJson.writing).toBeNull();
    });

    it('should write the draft with the revision and body it was read from, then read it again and say it is saved', () => {
        // Arrange
        const typed = fold([{ kind: 'input', value: '{ "root": { "component": "text" } }' }, { kind: 'save' }], opened());

        // Act
        const write = codeShown(typed, 'a1', WORDS)['write'];
        const saved = fold([{ kind: 'saved', seq: typed.writing?.seq, answer: { revision: 5, appRevision: 5 } }], typed);
        const read = fold([{ kind: 'read', seq: saved.reading?.seq, answer: { revision: 5, body: { root: { component: 'text' } }, expanded: {} } }], saved);

        // Assert
        expect(write).toEqual({ app: 'a1', kind: 'screen', name: 'home', revision: 4, base: HOME.body, body: { root: { component: 'text' } }, at: typed.writing?.seq });
        expect(saved.revision).toBe(5);
        expect(read.status).toBe('Saved');
        expect(read.drafts['screen:home']?.revision).toBe(5);
    });

    it('should mark the problems of a refusal on their lines, and a conflict as changed elsewhere', () => {
        // Arrange
        const typed = fold([{ kind: 'input', value: '{ "root": {} }' }, { kind: 'save' }], opened());

        // Act
        const refused = fold([{ kind: 'refused', seq: typed.writing?.seq, status: 400, value: { errors: [{ path: '$.root', message: 'No component' }] } }], typed);
        const conflict = fold([{ kind: 'refused', seq: typed.writing?.seq, status: 409, value: {} }], typed);
        const unreachable = fold([{ kind: 'refused', seq: typed.writing?.seq, reason: 'offline' }], typed);

        // Assert
        expect(refused.problems).toEqual({ p1: { path: '$.root', message: 'No component' } });
        expect(refused.status).toBe('1 problems');
        expect(conflict.status).toBe('Changed elsewhere');
        expect(conflict.drafts['screen:home']?.moved).toBe(true);
        expect(unreachable.status).toBe('Unreachable');
    });

    it('should read the open part again when the app’s revision moves, and keep an edited one’s draft', () => {
        // Act
        const moved = fold([{ kind: 'revision', revision: 7 }], opened());
        const typed = fold([{ kind: 'input', value: '{}' }, { kind: 'revision', revision: 7 }], opened());
        const checked = fold([{ kind: 'read', seq: typed.reading?.seq, answer: { revision: 7, body: { root: { component: 'text' } }, expanded: {} } }], typed);

        // Assert
        expect(moved.reading?.key).toBe('screen:home');
        expect(checked.drafts['screen:home']).toEqual(expect.objectContaining({ text: '{}', moved: true }));
        expect(checked.status).toBe('Changed elsewhere');
    });

    it('should fold an event once', () => {
        // Arrange
        const held = opened();
        const event = { kind: 'input', value: '{ "a": 1 }', at: 1 };

        // Act
        const once = codeStep(held, event, WORDS).next;
        const twice = codeStep(once, event, WORDS).next;

        // Assert
        expect(twice).toEqual(once);
    });

    it('should select the node at the cursor on leaving', () => {
        // Act
        const left = fold([{ kind: 'cursor', value: '$.root.children.title.children.icon' }, { kind: 'leave', selected: '' }], opened());

        // Assert
        expect(left.inspect.path).toBe('$.screens.home.children.title.children.icon');
        expect(left.mode).toBe('preview');
    });
});

describe('codePlaceOf and nodePathOf', () => {
    it('should map a state path to a part and back', () => {
        // Act
        const place = codePlaceOf('$.app.children.menu');
        const node = nodePathOf('app:app', '$.children.menu.layout');

        // Assert
        expect(place).toEqual({ key: 'app:app', path: '$.children.menu' });
        expect(node).toBe('$.app.children.menu');
    });
});
