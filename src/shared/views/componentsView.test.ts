import { componentDrill, componentLayers, componentWrite, nodeCount } from './componentsView.js';

const WORDS = { title_mine: 'Yours', title_layout: 'Layout', byName: 'Found by name only', size: '{parts} parts · {exposed} exposed', usedBy: 'Used by', unused: 'Not used yet' };
const READ = {
    components: [
        {
            name: 'price-card',
            revision: 3,
            tree: { component: 'panel', children: { title: { component: 'text', _text: 'Price' }, buy: { component: 'button', _title: 'Buy' } } },
            exposes: [{ path: 'children.title._text', description: 'title text' }],
            summary: 'A price with a buy button',
            category: 'content',
            purposes: ['show a price', 'buy a product'],
            usedBy: ['shop'],
            usedIn: []
        },
        { name: 'note-box', revision: 1, tree: { component: 'panel', children: {} }, exposes: [], usedBy: [], usedIn: [] }
    ]
};
const LIBRARY = { components: [{ name: 'panel', category: 'layout', summary: 'A box', icon: 'layout' }, { name: 'button', category: 'forms', summary: 'A press' }] };

describe('componentsView', () => {
    it('should make a card for each component of the owner and of each library category, with each layer counted', () => {
        // Arrange
        // Act
        const layers = componentLayers(READ, LIBRARY, WORDS) as Record<string, Record<string, Record<string, unknown>>>;

        // Assert
        expect(layers['mine']!['c_price_card']).toEqual({ id: 'c_price_card', name: 'price-card', label: 'price-card', note: 'A price with a buy button', size: '3 parts · 1 exposed', used: 'Used by shop' });
        expect(layers['mine']!['c_note_box']).toMatchObject({ note: 'Found by name only', size: '1 parts · 0 exposed', used: 'Not used yet' });
        expect(layers['layout']).toEqual({ c_panel: { id: 'c_panel', name: 'panel', label: 'panel', note: 'A box', icon: 'layout' } });
        expect(layers['forms']!['c_button']!['icon']).toBe('box');
        expect(layers['titles']).toMatchObject({ mine: 'Yours · 2', layout: 'Layout · 1' });
        expect(nodeCount(READ.components[0]!.tree)).toBe(3);
    });

    it('should open a component with its tree as JSON, its purposes one per line, and no Delete while it is used', () => {
        // Arrange
        // Act
        const used = componentDrill(READ, 'price-card', WORDS);
        const free = componentDrill(READ, 'note-box', WORDS);
        const none = componentDrill(READ, 'gone', WORDS);

        // Assert
        expect(used).toMatchObject({ found: true, title: 'price-card', summary: 'A price with a buy button', category: 'content', purposes: 'show a price\nbuy a product', used: 'Used by shop', noDelete: true });
        expect(JSON.parse(used['tree'] as string)).toEqual(READ.components[0]!.tree);
        expect(used['exposes']).toEqual({ x1: { path: 'children.title._text', description: 'title text' } });
        expect(free['noDelete']).toBe(false);
        expect(none).toMatchObject({ found: false, noDelete: true });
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
        expect(create).toEqual({ app: 'a1', action: 'create', name: 'card-two' });
        expect(details).toEqual({ app: 'a1', name: 'price-card', revision: 3, action: 'details', summary: 'Shows a price', category: 'content', purposes: ['show a price', 'buy it'] });
        expect(tree).toEqual({ app: 'a1', name: 'price-card', revision: 3, action: 'tree', tree: { component: 'panel' } });
        expect(bad).toBeNull();
        expect(remove).toEqual({ app: 'a1', name: 'note-box', revision: 1, action: 'delete' });
        expect(componentWrite('a1', READ, 'price-card', '', form)).toBeNull();
        expect(componentWrite('', READ, 'price-card', 'delete', form)).toBeNull();
    });
});
