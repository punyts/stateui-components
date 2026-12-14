import { folioOf } from './folio.js';
import type { TreeNode } from './outline.js';

describe('folioOf', () => {
    it("should write a sheet on a page as a table of its shown sheet's values, from A1 to the last filled cell", async () => {
        // Arrange
        const sheet = {
            component: 'sheet',
            shownSheet: 's2',
            sheets: {
                s1: { name: 'Costs', cells: { A1: { input: 'ignored' } } },
                s2: { name: 'Summary', cells: { A1: { input: 'Item' }, B1: { input: 'Cost' }, A2: { input: 'Rent' }, B2: { input: '=Costs!B2' }, C3: { input: "'=text" } } }
            },
            values: { A1: 'Item', B1: 'Cost', A2: 'Rent', B2: 1200, C3: '=text' }
        };
        const node = { component: 'document', children: { one: { component: 'page', children: { sheet } } } } as unknown as TreeNode;

        // Act
        const folio = await folioOf({ node, path: '$.app', title: 'T', fonts: { body: '', heading: '' }, colors: { text: '#000000', accent: '#000000', muted: '#000000' }, picture: () => Promise.resolve(undefined) });

        // Assert
        expect(folio.blocks).toEqual([{ kind: 'table', header: ['Item', 'Cost', ''], rows: [['Rent', '1200', ''], ['', '', '=text']] }]);
    });
});
