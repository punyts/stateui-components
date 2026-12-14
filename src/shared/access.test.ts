import { accessPatterns, mayWrite, patternCovers } from './access.js';

describe('runtime access', () => {
    it('should cover a pattern\'s matches and everything below them', () => {
        // Arrange
        const record = '$.data.workbooks.{key}';
        const field = '$.data.orders.*.amount';

        // Act
        const covered = [patternCovers(record, '$.data.workbooks.budget.sheets.s1'), patternCovers(field, '$.data.orders.o1.amount')];
        const missed = [patternCovers(field, '$.data.orders.o1.name'), patternCovers(record, '$.data.workbooks'), patternCovers('$.data.orders', '$.data.ordersOld.o1')];

        // Assert
        expect(covered).toEqual([true, true]);
        expect(missed).toEqual([false, false, false]);
    });

    it('should let everything be written without access and only covered data paths with it', () => {
        // Arrange
        const access = { write: ['$.data.orders.*.amount', 7] };

        // Act
        const none = mayWrite(undefined, '$.data.orders.o1.name');
        const own = mayWrite({ write: [] }, '$.screens.home.children.grid.sheets');
        const field = [mayWrite(access, '$.data.orders.o1.amount'), mayWrite(access, '$.data.orders.o1.name')];

        // Assert
        expect(none).toBe(true);
        expect(own).toBe(true);
        expect(field).toEqual([true, false]);
        expect(accessPatterns(access)).toEqual(['$.data.orders.*.amount']);
        expect(accessPatterns({ write: 'x' })).toBeUndefined();
    });

    it('should decide only under the bound datasets when the host names them', () => {
        // Arrange
        const access = { write: ['$.data.orders.*.amount'], bound: ['$.data.orders'] };

        // Act
        const own = mayWrite(access, '$.data.draft.title');
        const bound = [mayWrite(access, '$.data.orders.o1.amount'), mayWrite(access, '$.data.orders.o1.name')];

        // Assert
        expect(own).toBe(true);
        expect(bound).toEqual([true, false]);
    });
});
