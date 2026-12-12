import { outlineOf } from './outline.js';

const page = (children: Record<string, unknown>, extra: Record<string, unknown> = {}): Record<string, unknown> => ({ component: 'page', children, ...extra });
const heading = (level: number, text: string, numbered = true): Record<string, unknown> => ({ component: 'heading', level, _text: text, numbered });

describe('outlineOf', () => {
    it('should number pages, headings across pages and figures and tables apart, and name each page by its section', () => {
        // Arrange
        const children = {
            cover: page({ title: { component: 'text', _text: 'Primer' } }, { header: { component: 'panel', children: { h: heading(1, 'Not counted') } } }),
            one: page({
                h: heading(1, 'Basics'),
                s1: heading(2, 'States'),
                f: { component: 'figure', label: 'figure', _caption: 'A pair', content: { component: 'image' } },
                s2: heading(2, 'Spin')
            }),
            two: page({
                t: { component: 'figure', label: 'table', _caption: 'Bounds' },
                box: { component: 'panel', children: { deep: heading(3, 'Detail'), f2: { component: 'figure', _caption: '' } } }
            }),
            three: page({ h: heading(1, 'Uses'), plain: heading(2, 'Aside', false) }, { _section: 'Applications' })
        };

        // Act
        const outline = outlineOf(children, '$.app.children');

        // Assert
        expect(outline.pages).toEqual([
            { path: '$.app.children.cover', position: 1, section: '' },
            { path: '$.app.children.one', position: 2, section: '1  Basics' },
            { path: '$.app.children.two', position: 3, section: '1  Basics' },
            { path: '$.app.children.three', position: 4, section: 'Applications' }
        ]);
        expect(outline.numbers.map((entry) => entry.number)).toEqual(['1', '1.1', '1', '1.2', '1', '1.2.1', '2', '2', '']);
        expect(Object.keys(outline.entries)).toEqual(['e1', 'e2', 'e3', 'e4', 'e5', 'e6', 'e7', 'e8', 'e9']);
        expect(Object.values(outline.entries).map((entry) => [entry.kind, entry.label, entry.page])).toEqual([
            ['heading', '1  Basics', 2],
            ['heading', '1.1  States', 2],
            ['figure', 'Figure 1. A pair', 2],
            ['heading', '1.2  Spin', 2],
            ['table', 'Table 1. Bounds', 3],
            ['heading', '1.2.1  Detail', 3],
            ['figure', 'Figure 2', 3],
            ['heading', '2  Uses', 4],
            ['heading', 'Aside', 4]
        ]);
    });

    it('should give nothing for children that are not an object', () => {
        // Arrange and Act
        const outline = outlineOf(undefined, '$.app.children');

        // Assert
        expect(outline).toEqual({ pages: [], numbers: [], entries: {} });
    });
});
