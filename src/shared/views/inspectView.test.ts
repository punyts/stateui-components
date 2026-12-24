import { editorLibrary } from '@punyts/stateui-app/document';
import { crumbsOf, inspectCrumb, inspectRead } from './inspectView.js';

const WORDS = { app: 'App', row: 'Row', empty: 'Empty', cell: 'Cell of {column}', pressS: 'Press S to select' };

const library = editorLibrary(
    { components: [{ name: 'panel', locales: [], shape: { layout: true, takesChildren: true, properties: {} } }, { name: 'button', locales: [], shape: { properties: {} } }] },
    (name) => (name === 'button' ? { summary: 'A button', properties: {}, events: {}, tokens: ['color.accent'] } : { summary: '', properties: {}, events: {} }),
    () => ({})
);

const live = {
    document: { screens: { home: { root: { component: 'panel', layout: { type: 'column' }, children: { save: { component: 'button', _label: 'Save', theme: { radius: 'pill' } } } } } }, start: 'home' },
    part: 9
};

const source = { revision: 8, body: {}, parts: { uses: {}, datasets: {}, models: {} } };

describe('the inspector read', () => {
    it('should read the part asked for with its breadcrumb, heading, tokens, theme and mark, at the document\'s part revision', () => {
        // Act
        const shown = inspectRead('$.screens.home.children.save', live, source, library, 0, WORDS);

        // Assert
        expect(shown).toMatchObject({
            selected: '$.screens.home.children.save',
            info: { path: '$.screens.home.children.save', revision: 9, parentLayout: 'column' },
            crumbs: { c0: { _label: 'home screen', path: '$.screens.home' } },
            noCrumbs: false,
            hasSelection: true,
            heading: 'button. A button',
            styleTokens: ['color.accent'],
            styleTheme: { radius: 'pill' },
            styleNoteHidden: true,
            mark: { path: '$.screens.home.children.save', tag: 'button · save' }
        });
        expect(shown.scope).not.toBeNull();
    });

    it('should select nothing for a part the document does not hold, or before the source and library are read', () => {
        // Act
        const missing = inspectRead('$.screens.home.children.gone', live, source, library, 0, WORDS);
        const early = inspectRead('$.screens.home.children.save', live, undefined, library, 0, WORDS);

        // Assert
        expect(missing).toMatchObject({ selected: '', info: null, noSelection: true, heading: 'Press S to select', mark: null });
        expect(early.selected).toBe('');
    });

    it('should read the part again as a new value when asked again after a refusal', () => {
        // Act
        const first = inspectRead('$.screens.home.children.save', live, source, library, 0, WORDS);
        const again = inspectRead('$.screens.home.children.save', live, source, library, 5, WORDS);

        // Assert
        expect(first.info).not.toHaveProperty('again');
        expect(again.info).toMatchObject({ again: 5 });
    });

    it('should name the slots of a table in the breadcrumb and turn a crumb pressed into its part', () => {
        // Act
        const crumbs = crumbsOf('$.screens.home.children.list.columns.title.cell', WORDS);
        const ask = inspectCrumb('c0', { c0: { _label: 'home screen', path: '$.screens.home' } }, 4);

        // Assert
        expect(crumbs.map((crumb) => crumb.label)).toEqual(['home screen', 'list', 'Cell of title']);
        expect(ask).toEqual({ path: '$.screens.home', at: 4 });
        expect(inspectCrumb('', {}, 4)).toBeNull();
    });
});
