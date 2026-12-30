import { cellInputOf, sheetPagesOf, sheetStyleOf } from './workbook.js';

describe('workbook import', () => {
    it('should take a read cell as the input the sheet types', () => {
        // Arrange
        const cells = [
            { column: 0, row: 0, value: 42 },
            { column: 0, row: 1, value: true },
            { column: 0, row: 2, value: '=not a formula' },
            { column: 0, row: 3, value: 45658, style: { numberFormat: 'yyyy-mm-dd' } },
            { column: 0, row: 4, value: null, error: '#N/A' },
            { column: 0, row: 5, value: 7, formula: 'A1/6' }
        ];

        // Act
        const inputs = cells.map((cell) => cellInputOf(cell));

        // Assert
        expect(inputs).toEqual(['42', 'TRUE', "'=not a formula", '2025-01-01', '#N/A', '7']);
    });

    it('should map a read style to the sheet\'s closed lists without colours', () => {
        // Arrange
        const style = { bold: true, size: 14, color: 'FF0000', numberFormat: '0.00%', borderBottom: 'thin' as const };

        // Act
        const sheetStyle = sheetStyleOf(style);

        // Assert
        expect(sheetStyle).toEqual({ bold: true, size: 'lg', format: 'percent', decimals: 2, borderBottom: 'thin' });
    });

    it('should make pages keyed s1, s2 with cells by address, cut to the limits', () => {
        // Arrange
        const workbook = {
            sheets: [
                { name: 'Costs', cells: [{ column: 0, row: 0, value: 'Item' }, { column: 60, row: 0, value: 'far' }], widths: { 0: 120 }, frozen: { rows: 1, columns: 0 } },
                { name: 'Notes', cells: [] }
            ]
        };

        // Act
        const pages = sheetPagesOf(workbook);

        // Assert
        expect(Object.keys(pages)).toEqual(['s1', 's2']);
        expect(pages['s1']).toEqual({ name: 'Costs', cells: { A1: { input: 'Item' } }, columns: { A: { width: 120 } }, rowCount: 50, columnCount: 12, frozenRows: 1 });
        expect(pages['s2']?.cells).toEqual({});
    });
});
