import { describe, expect, it } from 'vitest';
import { columnIndex, columnName, parseRange, rangeText } from './address.js';
import { computeSheet, literalOf } from './calc.js';
import { displayOf } from './display.js';
import { shiftFormula } from './formula.js';
import { reshape } from './shape.js';
import { effectiveStyle, patchStyle } from './style.js';

const sheet = (inputs: Record<string, string>) => Object.fromEntries(Object.entries(inputs).map(([address, input]) => [address, { input }]));

describe('sheet addresses', () => {
    it('should name columns A to AZ and read them back', () => {
        // Arrange
        const indexes = [0, 25, 26, 51];

        // Act
        const names = indexes.map(columnName);

        // Assert
        expect(names).toEqual(['A', 'Z', 'AA', 'AZ']);
        expect(names.map(columnIndex)).toEqual(indexes);
    });

    it('should read cell, column and row ranges and write them back', () => {
        // Arrange
        const texts = ['B3', 'A1:C4', 'B:D', '2:5'];

        // Act
        const ranges = texts.map((text) => parseRange(text, 10, 10));

        // Assert
        expect(ranges.map((range) => range?.kind)).toEqual(['cells', 'cells', 'columns', 'rows']);
        expect(
            ranges.map((range) =>
                rangeText(range!.kind, { top: Math.min(range!.from.row, range!.to.row), left: range!.from.column, bottom: range!.to.row, right: range!.to.column })
            )
        ).toEqual(texts);
        expect(parseRange('K1', 10, 10)).toBeUndefined();
    });
});

describe('sheet formulas', () => {
    it('should compute formulas through the expression language with references and ranges', () => {
        // Arrange
        const cells = sheet({ A1: '2', A2: '3', A3: '=A1 * A2', B1: '=SUM(A1:A3)', B2: '=-A1 + 1', B3: "=concat('n', A1)", C1: '=average(A1, A2)' });

        // Act
        const { values, errors } = computeSheet(cells, 5, 5);

        // Assert
        expect(values).toMatchObject({ A1: 2, A2: 3, A3: 6, B1: 11, B2: -1, B3: 'n2', C1: 2.5 });
        expect(errors.size).toBe(0);
    });

    it('should use the logic library and the sheet functions in any case', () => {
        // Arrange
        const cells = sheet({ A1: '1.256', A2: '=ROUND(A1, 1)', A3: "=If(A1 > 1, 'big', 'small')", A4: '=size(A1:A3)', A5: '=power(2, 3) + mod(7, 3)' });

        // Act
        const { values } = computeSheet(cells, 2, 5);

        // Assert
        expect(values).toMatchObject({ A2: 1.3, A3: 'big', A4: 3, A5: 9 });
    });

    it('should report cycles, bad references, division by zero and errors that spread', () => {
        // Arrange
        const cells = sheet({ A1: '=B1', B1: '=A1', A2: '=Z9', A3: '=1 / 0', A4: '=A3 + 1', A5: '=1 +' });

        // Act
        const { values, errors } = computeSheet(cells, 3, 5);

        // Assert
        expect(values).toMatchObject({ A1: '#CYCLE', B1: '#CYCLE', A2: '#REF', A3: '#NUM', A4: '#NUM', A5: '#ERROR' });
        expect([...errors].sort()).toEqual(['A1', 'A2', 'A3', 'A4', 'A5', 'B1']);
    });

    it('should leave references inside quoted texts and names like atan2 alone', () => {
        // Arrange
        const cells = sheet({ A1: '3', A2: "='A1' + atan2(0, 1)" });

        // Act
        const { values } = computeSheet(cells, 2, 2);

        // Assert
        expect(values['A2']).toBe('A10');
    });

    it('should read numbers, booleans and quoted text from plain inputs', () => {
        // Act / Assert
        expect([literalOf('12.5'), literalOf('TRUE'), literalOf("'12"), literalOf('hello'), literalOf('')]).toEqual([12.5, true, '12', 'hello', null]);
    });
});

describe('sheet reshaping', () => {
    it('should move references when rows are inserted and mark deleted ones', () => {
        // Act / Assert
        expect(shiftFormula('=A1 + A3 + sum(A2:A4)', 'rows', 1, 2)).toBe('=A1 + A5 + sum(A4:A6)');
        expect(shiftFormula('=A1 + A2 + sum(A1:A4)', 'rows', 1, -2)).toBe('=A1 + #REF! + sum(A1:A2)');
        expect(shiftFormula('=B1 + C1', 'columns', 1, -1)).toBe('=#REF! + B1');
    });

    it('should move cells, rows and columns and their formulas together', () => {
        // Arrange
        const content = { cells: { A1: { input: '1' }, A2: { input: '=A1 * 2' } }, columns: {}, rows: { r2: { height: 40 } } };

        // Act
        const moved = reshape(content, 'rows', 0, 1, 500);

        // Assert
        expect(moved.cells).toEqual({ A2: { input: '1' }, A3: { input: '=A2 * 2' } });
        expect(moved.rows).toEqual({ r3: { height: 40 } });
    });
});

describe('sheet styles', () => {
    it('should lay a cell style over its row and column and drop values off the lists', () => {
        // Act
        const style = effectiveStyle({ fill: 'data2', bold: true }, { bold: false, color: 'nope' }, { align: 'center' });

        // Assert
        expect(style).toEqual({ fill: 'data2', bold: false, align: 'center' });
    });

    it('should toggle flags, step decimals and remove keys', () => {
        // Arrange
        const current = { bold: true, format: 'currency' };

        // Act
        const style = patchStyle({ bold: true, italic: true }, { bold: 'toggle', decimals: 'more', italic: null }, current);

        // Assert
        expect(style).toEqual({ bold: false, decimals: 3 });
    });

    it('should show numbers in each format', () => {
        // Act / Assert
        expect(displayOf(1234.5, { format: 'number' }, 'en-US', 'USD')).toBe('1,234.50');
        expect(displayOf(1234.5, { format: 'currency' }, 'en-US', 'EUR')).toBe('€1,234.50');
        expect(displayOf(0.256, { format: 'percent', decimals: 1 }, 'en-US', 'USD')).toBe('25.6%');
        expect(displayOf('2026-12-12', { format: 'date' }, 'en-US', 'USD')).toBe('Dec 12, 2026');
        expect(displayOf(0.1 + 0.2, {}, 'en-US', 'USD')).toBe('0.3');
    });
});

describe('sheet formulas as spreadsheets write them', () => {
    it('should read comparisons without spaces, = and <> as equality, and count only numbers', () => {
        // Arrange
        const cells = sheet({ A1: '5', A2: 'x', A3: '7', B1: '=IF(A1>0,1,2)', B2: '=IF(A1=5,"yes","no")', B3: '=A1<>A3', B4: '=COUNT(A1:A3)', B5: '=IF(A2="x",1,0)' });

        // Act
        const { values } = computeSheet(cells, 4, 6);

        // Assert
        expect(values['B1']).toBe(1);
        expect(values['B2']).toBe('yes');
        expect(values['B3']).toBe(true);
        expect(values['B4']).toBe(2);
        expect(values['B5']).toBe(1);
    });

    it('should treat a text that reads like an error as text, and #REF! inside quotes as text', () => {
        // Arrange
        const cells = sheet({ A1: '#REF', B1: '=CONCAT(A1, "!")', B2: '=CONCAT("#REF!", 1)' });

        // Act
        const { values, errors } = computeSheet(cells, 4, 4);

        // Assert
        expect(values['B1']).toBe('#REF!');
        expect(values['B2']).toBe('#REF!1');
        expect(errors.size).toBe(0);
    });

    it('should compute a long chain without overflowing the stack', () => {
        // Arrange
        const inputs: Record<string, string> = { A1: '1' };
        for (let row = 2; row <= 500; row++) inputs[`A${row}`] = `=A${row - 1} + 1`;
        const reversed = Object.fromEntries(Object.entries(sheet(inputs)).reverse());

        // Act
        const { values } = computeSheet(reversed, 1, 500);

        // Assert
        expect(values['A500']).toBe(500);
    });

    it('should show a number too large for a date as a number, and survive a malformed locale', () => {
        // Arrange
        const huge = 1e12;

        // Act
        const shown = displayOf(huge, { format: 'date' }, 'en-US', 'USD');
        const malformed = displayOf(0, { format: 'date' }, 'en_US', 'USD');

        // Assert
        expect(shown).toBe(String(huge));
        expect(malformed).toBe('Jan 1, 1970');
    });
});
