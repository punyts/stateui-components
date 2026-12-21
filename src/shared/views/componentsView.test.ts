import { componentCards, componentDrill, componentPreviewAsk, componentTrial, componentWrite, nodeCount } from './componentsView.js';

const WORDS = { title_content: 'Content', title_layout: 'Layout', title_none: 'Other', mark_builtin: 'Built in', mark_library: 'Library', mark_universal: 'Universal', mark_org: 'Org', mark_personal: 'Personal', mark_app: 'This app', mark_otherApp: 'App {app}', byName: 'Found by name only', size: '{parts} parts · {exposed} exposed', usedBy: 'Used by', unused: 'Not used yet' };
const READ = {
    app: 'shop',
    owner: 'org',
    universal: [{ name: 'universal.bpmn.task', category: 'graphics', summary: 'A task' }, { name: 'universal.panel-frame', category: 'layout', summary: 'A frame' }],
    components: [
        {
            name: 'price-card',
            revision: 3,
            tree: { component: 'panel', children: { title: { component: 'text', _text: 'Price' }, buy: { component: 'button', _title: 'Buy' } } },
            exposes: [{ path: 'children.title._text', description: 'title text' }],
            summary: 'A price with a buy button',
            category: 'content',
            purposes: ['show a price', 'buy a product'],
            app: 'shop',
            usedBy: ['shop'],
            usedIn: []
        },
        { name: 'note-box', revision: 1, tree: { component: 'panel', children: {} }, exposes: [], usedBy: [], usedIn: [] },
        { name: 'other-box', revision: 1, category: 'content', app: 'blog', tree: { component: 'panel' }, exposes: [], usedBy: [], usedIn: [] }
    ]
};
const LIBRARY = { components: [{ name: 'panel', category: 'layout', summary: 'A box', icon: 'layout', tier: 'root' }, { name: 'tabs-card', category: 'content', summary: 'Tabs', tier: 'composed' }] };

describe('componentsView', () => {
    it('should put every component in its category, marked with where it comes from, three lanes to a row', () => {
        // Arrange
        // Act
        const content = componentCards(READ, LIBRARY, 'content', {}, WORDS);
        const layout = componentCards(READ, LIBRARY, 'layout', {}, WORDS);
        const none = componentCards(READ, LIBRARY, 'none', {}, WORDS);
        const drawn = componentCards(READ, LIBRARY, 'layout', {}, WORDS, false, 3, { previews: { panel: { component: 'panel' } } });

        // Assert
        const cards = content['cards'] as Record<string, Record<string, unknown>>;
        expect(cards['c_price_card']).toMatchObject({ name: 'price-card', mark: 'app', markLabel: 'This app', note: 'A price with a buy button', size: '3 parts · 1 exposed', used: 'Used by shop', noOwn: false });
        expect(cards['c_other_box']).toMatchObject({ mark: 'otherApp', markLabel: 'App blog' });
        expect(cards['c_tabs_card']).toMatchObject({ mark: 'library', noOwn: true, size: '' });
        expect(Object.values(cards).map((card) => [card['column'], card['row']])).toEqual([['l0', 0], ['l1', 0], ['l2', 0]]);
        expect(Object.keys(layout['cards'] as object)).toEqual(['c_universal_panel_frame', 'c_panel']);
        expect((layout['cards'] as Record<string, Record<string, unknown>>)['c_panel']!['mark']).toBe('builtin');
        expect((layout['cards'] as Record<string, Record<string, unknown>>)['c_universal_panel_frame']).toMatchObject({ mark: 'universal', short: 'panel-frame' });
        expect((none['cards'] as Record<string, Record<string, unknown>>)['c_note_box']).toMatchObject({ mark: 'org', note: 'Found by name only' });
        expect(content['titles']).toMatchObject({ content: 'Content · 3', layout: 'Layout · 2', none: 'Other · 1' });
        expect(content['theme']).toMatchObject({ board: { height: '324px' } });
        expect((drawn['cards'] as Record<string, Record<string, unknown>>)['c_panel']).toMatchObject({ preview: { component: 'panel' }, noPreview: false });
        expect((drawn['cards'] as Record<string, Record<string, unknown>>)['c_universal_panel_frame']).toMatchObject({ preview: null, noPreview: true });
        expect(nodeCount(READ.components[0]!.tree)).toBe(3);
    });

    it('should lay the cards in as many lanes as asked, from one to eight, else three', () => {
        // Act
        const two = componentCards(READ, LIBRARY, 'content', {}, WORDS, false, 2);
        const wild = componentCards(READ, LIBRARY, 'content', {}, WORDS, true, 12);

        // Assert
        expect(Object.values(two['cards'] as Record<string, Record<string, unknown>>).map((card) => [card['column'], card['row']])).toEqual([['l0', 0], ['l1', 0], ['l0', 1]]);
        expect(two['columns']).toEqual({ l0: { _title: '' }, l1: { _title: '' } });
        expect(Object.keys(wild['columns'] as object)).toEqual(['l0', 'l1', 'l2']);
        expect(Object.values(wild['cards'] as Record<string, Record<string, unknown>>)[0]).toMatchObject({ brief: true, full: false });
    });

    it('should show only the ticked groups of marks and a text', () => {
        // Arrange
        // Act
        const yours = componentCards(READ, LIBRARY, 'content', { show: { builtin: false, library: false, universal: false, yours: false } }, WORDS);
        const typed = componentCards(READ, LIBRARY, 'content', { text: 'TABS' }, WORDS);
        const empty = componentCards(READ, LIBRARY, 'content', { show: { builtin: false, library: false, yours: false, app: false } }, WORDS);

        // Assert
        expect(Object.keys(yours['cards'] as object)).toEqual(['c_other_box', 'c_price_card']);
        expect(Object.keys(typed['cards'] as object)).toEqual(['c_tabs_card']);
        expect(empty).toMatchObject({ empty: true, cards: {} });
        expect(empty['titles']).toMatchObject({ graphics: ' · 1' });
    });

    it('should open a component with its tree as JSON, its purposes one per line, and no Delete while it is used', () => {
        // Arrange
        // Act
        const used = componentDrill(READ, 'price-card', WORDS);
        const free = componentDrill(READ, 'note-box', WORDS);
        const none = componentDrill(READ, 'gone', WORDS);
        const builtIn = componentDrill(READ, 'panel', WORDS, LIBRARY);

        // Assert
        expect(used).toMatchObject({ found: true, title: 'price-card', note: 'This app · A price with a buy button', scope: 'app', summary: 'A price with a buy button', category: 'content', purposes: 'show a price\nbuy a product', used: 'Used by shop', noDelete: true });
        expect(JSON.parse(used['tree'] as string)).toEqual(READ.components[0]!.tree);
        expect(used['exposes']).toEqual({ x1: { path: 'children.title._text', description: 'title text' } });
        expect(free['noDelete']).toBe(false);
        expect(none).toMatchObject({ found: false, noDelete: true });
        expect(used).toMatchObject({ own: true, notOwn: false });
        expect(builtIn).toMatchObject({ found: true, own: false, notOwn: true, title: 'panel', note: 'Built in · A box', noDelete: true });
    });

    it('should make each write at the revision read, and none while nothing is asked or the tree is not JSON', () => {
        // Arrange
        const form = { name: ' card-two ', summary: ' Shows a price ', category: 'content', purposes: 'show a price\n\n buy it ', tree: '{"component":"panel"}' };

        // Act
        const create = componentWrite('a1', READ, '', 'create', form);
        const details = componentWrite('a1', READ, 'price-card', 'details', form);
        const tree = componentWrite('a1', READ, 'price-card', 'tree', form);
        const bad = componentWrite('a1', READ, 'price-card', 'tree', { tree: '{"component":' });
        const remove = componentWrite('a1', READ, 'note-box', 'delete', form);

        // Assert
        expect(create).toEqual({ app: 'a1', action: 'create', name: 'card-two', scope: 'app' });
        expect(componentWrite('a1', READ, '', 'create', { name: 'x', scope: 'owner' }, 'forms')).toEqual({ app: 'a1', action: 'create', name: 'x', scope: 'owner', category: 'forms' });
        expect(details).toEqual({ app: 'a1', name: 'price-card', revision: 3, action: 'details', summary: 'Shows a price', category: 'content', purposes: ['show a price', 'buy it'] });
        expect(tree).toEqual({ app: 'a1', name: 'price-card', revision: 3, action: 'tree', tree: { component: 'panel' } });
        expect(bad).toBeNull();
        expect(remove).toEqual({ app: 'a1', name: 'note-box', revision: 1, action: 'delete' });
        expect(componentWrite('a1', READ, 'price-card', '', form)).toBeNull();
        expect(componentWrite('', READ, 'price-card', 'delete', form)).toBeNull();
    });

    it('should ask for the previews of the cards on screen alone, and none zoomed out to names', () => {
        // Arrange
        const cards = { c_a: { name: 'a', column: 'l0', row: 0 }, c_b: { name: 'b', column: 'l1', row: 0 }, c_far: { name: 'far', column: 'l0', row: 40 } };

        // Act
        const near = componentPreviewAsk('shop', cards, { x: 0, y: 0, zoom: 1 }, false);
        const named = componentPreviewAsk('shop', cards, { x: 0, y: 0, zoom: 1 }, true);
        const away = componentPreviewAsk('shop', cards, { x: 0, y: -100000, zoom: 1 }, false);

        // Assert
        expect(near).toEqual({ app: 'shop', names: JSON.stringify(['a', 'b']) });
        expect(named).toBeNull();
        expect(away).toBeNull();
    });

    it('should draw the opened component with each setting at its path', () => {
        // Arrange
        const focus = { name: 'card', preview: { component: 'card', bordered: true, children: { title: { component: 'text', _text: 'Hi' } } } };
        const settings = { s0: { path: 'bordered', kind: 'boolean', value: false }, s1: { path: 'children.title._text', kind: 'text', value: 'Hello' }, s2: { path: 'width', kind: 'number', value: '120' } };

        // Act
        const trial = componentTrial(focus, settings);
        const none = componentTrial({ name: 'x', preview: null }, {});

        // Assert
        expect(trial).toEqual({ node: { component: 'card', bordered: false, width: 120, children: { title: { component: 'text', _text: 'Hello' } } }, none: false, noSettings: false });
        expect(focus.preview.bordered).toBe(true);
        expect(none).toEqual({ node: null, none: true, noSettings: true });
    });
});
