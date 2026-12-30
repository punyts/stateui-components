import type { FolioDocument } from '@punyts/stateui-folio';
import { documentPagesOf } from './fromFolio.js';

describe('documentPagesOf', () => {
    it('should make a page per stretch between breaks, of headings, texts, tables and figures', () => {
        // Arrange
        const folio: FolioDocument = {
            title: 'Report',
            size: 'letter',
            orientation: 'portrait',
            margins: 'normal',
            blocks: [
                { kind: 'heading', level: 1, number: '1', text: 'Scope' },
                { kind: 'paragraph', text: 'Quoted', style: 'quote', align: 'center' },
                { kind: 'pageBreak' },
                { kind: 'pageBreak' },
                { kind: 'table', header: ['Item', 'Cost'], rows: [['Roof', '900']] },
                { kind: 'figure', alt: 'The plot', bytes: new Uint8Array(), type: 'image/png', width: 100, height: 50 } as never
            ]
        };

        // Act
        const pages = documentPagesOf(folio);

        // Assert
        expect(Object.keys(pages)).toEqual(['page1', 'page2']);
        expect(pages['page1']?.['children']).toEqual({
            n1: { component: 'heading', level: 1, _text: 'Scope' },
            n2: { component: 'text', element: 'p', _text: 'Quoted', muted: true, align: 'center' }
        });
        const second = pages['page2']?.['children'] as Record<string, Record<string, unknown>>;
        expect(second['n1']).toEqual({ component: 'table', columns: { c1: { _title: 'Item', field: 'c1' }, c2: { _title: 'Cost', field: 'c2' } }, items: { r1: { c1: 'Roof', c2: '900' } } });
        expect(second['n2']?.['_caption']).toBe('The plot');
    });
});
