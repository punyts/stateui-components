import { STATENET_WORDS, statenetPick, statenetSaid, statenetView } from './statenetView.js';

const WORDS: Record<string, string> = {
    ...Object.fromEntries(STATENET_WORDS.map((word) => [word, word])),
    kind_app: 'App',
    kind_dataset: 'Dataset',
    note_unused: 'Unused',
    note_authority: 'The authority',
    note_ofModel: 'Of {model}',
    note_more: '{count} more',
    note_revision: 'Revision {revision}',
    addTo: 'Add to {path}',
    showFewer: 'Show fewer',
    refused: 'Refused'
};

/** A graph read: the owner, the data branch with the app's dataset and eight it does not use, and the apps branch */
function graph() {
    const unused = Array.from({ length: 8 }, (_, index) => ({ id: `$.data.d${index}`, parent: '$.data', kind: 'dataset', label: `d${index}`, note: 'item', used: false }));
    return {
        nodes: [
            { id: '$', parent: null, kind: 'owner', label: '$', used: true },
            { id: '$.apps', parent: '$', kind: 'branch', label: 'apps', used: true, add: 'app' },
            { id: '$.apps.shop', parent: '$.apps', kind: 'app', label: 'Shop', used: true, current: true, revision: 4 },
            { id: '$.data', parent: '$', kind: 'branch', label: 'data', used: true, add: 'dataset' },
            { id: '$.data.orders', parent: '$.data', kind: 'dataset', label: 'orders', note: 'order', used: true },
            ...unused
        ],
        edges: [{ from: '$.apps.shop', to: '$.data.orders', kind: 'binding', label: 'binds' }, { from: '$.apps.shop', to: '$.data.d7', kind: 'binding' }]
    };
}

describe('statenetView', () => {
    it('should draw the parts used and six unused per branch, with a pill for the rest and the links between cards shown', () => {
        // Arrange
        const read = graph();

        // Act
        const { nodes, links } = statenetView(read, '', [], WORDS);

        // Assert
        const ids = nodes.map((node) => node['id']);
        expect(ids).toEqual(['$', '$.apps', '$.apps.shop', '$.data', '$.data.orders', '$.data.d0', '$.data.d1', '$.data.d2', '$.data.d3', '$.data.d4', '$.data.d5', '$.data#more']);
        expect(nodes.find((node) => node['id'] === '$.data#more')).toMatchObject({ label: '2 more', parent: '$.data', corners: 'pill', noAdd: true });
        expect(nodes.find((node) => node['id'] === '$.apps.shop')).toMatchObject({ kind: 'App', note: 'The authority · Revision 4', elevation: 'raised', current: true });
        expect(nodes.find((node) => node['id'] === '$.data.d0')).toMatchObject({ kind: 'Dataset', note: 'Of item · Unused', elevation: 'flat', muted: true });
        expect(nodes.find((node) => node['id'] === '$.data')).toMatchObject({ noAdd: false, addLabel: 'Add to $.data', noKind: true });
        expect(links).toEqual([{ from: '$.apps.shop', to: '$.data.orders', kind: 'binding', label: 'binds' }]);
    });

    it('should draw every part of the branch opened, and a part made this visit though the app does not use it', () => {
        // Arrange
        const read = graph();

        // Act
        const opened = statenetView(read, '$.data', [], WORDS).nodes.map((node) => node['id']);
        const made = statenetView(read, '', ['$.data.d7'], WORDS).nodes.map((node) => node['id']);

        // Assert
        expect(opened).toContain('$.data.d7');
        expect(opened.at(-1)).toBe('$.data#more');
        expect(statenetView(read, '$.data', [], WORDS).nodes.at(-1)).toMatchObject({ label: 'Show fewer' });
        expect(made).toContain('$.data.d7');
    });

    it('should draw nothing before the read', () => {
        // Act
        const view = statenetView(undefined, '', [], WORDS);

        // Assert
        expect(view).toEqual({ nodes: [], links: [] });
    });
});

describe('statenetPick', () => {
    it('should open a card at the side, close it when none is chosen, and open or close a branch from its pill', () => {
        // Act
        const card = statenetPick('$.apps.shop', '');
        const none = statenetPick('', '');
        const more = statenetPick('$.data#more', '');
        const fewer = statenetPick('$.data#more', '$.data');

        // Assert
        expect(card).toEqual({ open: '$.apps.shop', toggle: null });
        expect(none).toEqual({ open: '', toggle: null });
        expect(more).toEqual({ open: null, toggle: '$.data' });
        expect(fewer).toEqual({ open: null, toggle: '' });
    });
});

describe('statenetSaid', () => {
    it('should say what the editor said, and why the tree could not be read over it', () => {
        // Act
        const saved = statenetSaid({ status: 'Saved', refusal: '' }, { state: 'ready' }, undefined, WORDS);
        const refused = statenetSaid({ status: '', refusal: 'No such field' }, { state: 'ready' }, undefined, WORDS);
        const failed = statenetSaid({ status: 'Saved' }, { state: 'error' }, { reason: 'http', value: { message: 'Not found' } }, WORDS);

        // Assert
        expect(saved).toEqual({ status: 'Saved', noStatus: false, refusal: '', noRefusal: true, refusalOpen: false });
        expect(refused).toMatchObject({ status: '', noStatus: true, refusal: 'No such field', noRefusal: false, refusalOpen: true });
        expect(failed).toMatchObject({ status: '', refusal: 'Not found' });
    });
});
