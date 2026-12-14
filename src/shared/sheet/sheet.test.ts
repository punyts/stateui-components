import { describe, expect, it } from 'vitest';
import { borderWrites } from './border.js';
import { columnIndex, columnName, parseRange, rangeText } from './address.js';
import { computeSheet, computeWorkbook, literalOf } from './calc.js';
import { formulaChecks, highlightsOf, shiftFormats, shiftRange } from './conditional.js';
import { parseCsv, writeCsv } from './csv.js';
import { freeRecordKey, keyChanges, shiftSourceColumns, shownKeys, sourceOf, sourcedInputs, sourcedPlace, valueOfInput } from './source.js';
import { displayOf } from './display.js';
import { fillLine } from './fill.js';
import { isSheetName, moveFormula, renameSheetReferences, sheetPrefix, shiftFormula } from './formula.js';
import { hexOfColor, officeConditionalFormats, officeFormula, officeNumberFormat } from './office.js';
import { reshape } from './shape.js';
import { effectiveStyle, patchStyle } from './style.js';
import { currentRegion, sortOrder } from './table.js';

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

describe('sheet copies and fills', () => {
    it('should move relative references and keep fixed ones when a formula is copied', () => {
        // Arrange
        const formula = "=SUM(B2:D2) / $E$8 + A$1 + $A1 + 'B2'";

        // Act
        const down = moveFormula(formula, 0, 2);
        const across = moveFormula(formula, 1, 0);
        const off = moveFormula('=A1 + B2', 0, -1);

        // Assert
        expect(down).toBe("=SUM(B4:D4) / $E$8 + A$1 + $A3 + 'B2'");
        expect(across).toBe("=SUM(C2:E2) / $E$8 + B$1 + $A1 + 'B2'");
        expect(off).toBe('=#REF! + B1');
    });

    it('should repeat inputs, move formulas and continue a run of numbers as a series', () => {
        // Arrange
        const move = (input: string, distance: number) => moveFormula(input, 0, distance);

        // Act
        const repeated = fillLine(['a', '=A5'], [2, 3, -1], move);
        const series = fillLine(['1', '3'], [2, 3, -1], move);
        const single = fillLine(['5'], [1, 2], move);
        const tenths = fillLine(['0.1', '0.2'], [2, 3], move);

        // Assert
        expect(repeated).toEqual(['a', '=A7', '=A3']);
        expect(series).toEqual(['5', '7', '-1']);
        expect(single).toEqual(['5', '5']);
        expect(tenths).toEqual(['0.3', '0.4']);
    });
});

describe('sheet conditional, lookup and date functions', () => {
    const table = sheet({
        A1: 'Rent', B1: '1800', C1: 'home',
        A2: 'Groceries', B2: '620', C2: 'food',
        A3: 'Dining', B3: '300', C3: 'food',
        A4: 'Gym', B4: '45', C4: 'health'
    });

    it('should sum, count and average where a criterion holds', () => {
        // Arrange
        const cells = {
            ...table,
            ...sheet({
                E1: "=SUMIF(C1:C4, 'food', B1:B4)",
                E2: "=countif(B1:B4, '>300')",
                E3: "=countif(A1:A4, 'g*')",
                E4: "=averageif(C1:C4, '<>food', B1:B4)",
                E5: "=sumifs(B1:B4, C1:C4, 'food', B1:B4, '>=300')",
                E6: '=countifs(B1:B4, 300)',
                E7: "=countif(C1:C3, 'f?od')"
            })
        };

        // Act
        const { values, errors } = computeSheet(cells, 6, 8);

        // Assert
        expect(values).toMatchObject({ E1: 920, E2: 2, E3: 2, E4: 922.5, E5: 920, E6: 1, E7: 2 });
        expect(errors.size).toBe(0);
    });

    it('should look values up in a table, exactly or in sorted order, and give #N/A when nothing matches', () => {
        // Arrange
        const cells = {
            ...table,
            ...sheet({
                G1: '0', H1: 'low', G2: '100', H2: 'mid', G3: '1000', H3: 'high',
                E1: "=VLOOKUP('dining', A1:C4, 2, false)",
                E2: '=vlookup(450, G1:H3, 2)',
                E3: "=xlookup('Gym', A1:A4, C1:C4)",
                E4: "=xlookup('Pets', A1:A4, B1:B4, 0)",
                E5: "=xlookup('Pets', A1:A4, B1:B4)",
                E6: "=match('Dining', A1:A4, 0)",
                E7: '=index(A1:C4, 2, 3)',
                E8: '=index(B1:B4, 4)'
            })
        };

        // Act
        const { values, errors } = computeSheet(cells, 8, 8);

        // Assert
        expect(values).toMatchObject({ E1: 300, E2: 'mid', E3: 'health', E4: 0, E5: '#N/A', E6: 3, E7: 'food', E8: 45 });
        expect([...errors]).toEqual(['E5']);
    });

    it('should work with dates as days since 1970 and ISO date texts', () => {
        // Arrange
        const cells = sheet({
            A1: '=date(2026, 1, 31)',
            A2: "=days('2026-03-01', '2026-02-01')",
            A3: '=year(A1) * 100 + month(A1)',
            A4: '=day(edate(A1, 1))',
            A5: '=day(eomonth(A1, 1))',
            A6: "=weekday('2026-12-13')",
            A7: '=today() > A1',
            A8: "=year('soon')"
        });

        // Act
        const { values, errors } = computeSheet(cells, 2, 8);

        // Assert
        expect(values).toMatchObject({ A1: 20484, A2: 28, A3: 202601, A4: 28, A5: 28, A6: 1, A7: true, A8: '#VALUE' });
        expect([...errors]).toEqual(['A8']);
        expect(displayOf(20484, { format: 'date' }, 'en', 'USD')).toBe('Jan 31, 2026');
    });
});

describe('sheet sort, CSV and workbook export', () => {
    it('should sort numbers, then texts, then booleans, keeping ties in order and empties last', () => {
        // Arrange
        const values = ['pear', 10, null, 'Apple', 2, true, 'apple', '', 2];

        // Act
        const ascending = sortOrder(values, false, 'en');
        const descending = sortOrder(values, true, 'en');

        // Assert
        expect(ascending.map((index) => values[index])).toEqual([2, 2, 10, 'Apple', 'apple', 'pear', true, null, '']);
        expect(ascending.slice(0, 2)).toEqual([4, 8]);
        expect(descending.map((index) => values[index])).toEqual([true, 'pear', 'Apple', 'apple', 10, 2, 2, null, '']);
    });

    it('should find the block of filled cells around a cell', () => {
        // Arrange
        const filled = new Set(['1,1', '2,1', '1,2', '3,2', '3,3', '6,6']);

        // Act
        const region = currentRegion((cell) => filled.has(`${cell.column},${cell.row}`), { column: 1, row: 1 }, 10, 10);

        // Assert
        expect(region).toEqual({ top: 1, left: 1, bottom: 3, right: 3 });
    });

    it('should read and write CSV with quotes, line breaks and other delimiters', () => {
        // Arrange
        const text = '\uFEFFname,note,amount\r\n"Smith, J","said ""hi""\nthen left",12.5\r\nLee,,3\n';
        const semicolons = 'a;b;c\n1;2,5;3';

        // Act
        const rows = parseCsv(text);
        const written = writeCsv([['Smith, J', 'said "hi"', 12.5, true, null], ['=SUM(A1)', '-3', '+x', '@me']]);

        // Assert
        expect(rows).toEqual([['name', 'note', 'amount'], ['Smith, J', 'said "hi"\nthen left', '12.5'], ['Lee', '', '3']]);
        expect(parseCsv(semicolons)).toEqual([['a', 'b', 'c'], ['1', '2,5', '3']]);
        expect(written).toBe('"Smith, J","said ""hi""",12.5,TRUE,\r\n\'=SUM(A1),-3,\'+x,\'@me\r\n');
    });

    it('should write formulas and number formats as a workbook reads them, and refuse what it would read otherwise', () => {
        // Arrange
        const formulas = ["=SUM(b2:b7) / $E$8", "=IF(a1 == 'yes', 1, 0)", '=A1 ** 2 != 4', "=COUNTIF(B2:D7, '>600')", '=a1 ? 1 : 2', '=FOO(A1)', '=A1.name', '42'];

        // Act
        const written = formulas.map((input) => officeFormula(input));

        // Assert
        expect(written).toEqual(['SUM(B2:B7) / $E$8', 'IF(A1 = "yes", 1, 0)', 'A1 ^ 2 <> 4', 'COUNTIF(B2:D7, ">600")', undefined, undefined, undefined, undefined]);
        expect(officeNumberFormat({ format: 'currency' }, '$')).toBe('"$"#,##0.00');
        expect(officeNumberFormat({ format: 'percent', decimals: 1 }, '$')).toBe('0.0%');
        expect(officeNumberFormat({ format: 'date' }, '$')).toBe('yyyy-mm-dd');
        expect(officeNumberFormat({}, '$')).toBeUndefined();
        expect(hexOfColor('rgb(255, 0, 128)')).toBe('#ff0080');
        expect(hexOfColor('color(srgb 1 0.5 0)')).toBe('#ff8000');
        expect(hexOfColor('rgba(0, 0, 0, 0.5)', '#ffffff')).toBe('#808080');
        expect(hexOfColor('oklch(0.5 0.1 200)')).toBeUndefined();
    });
});

describe('sheet borders', () => {
    const size = { columns: 10, rows: 20 };
    const plain = (map: Map<string | number, unknown>) => Object.fromEntries(map);

    it('should draw one outline around a range and clear the facing sides outside it', () => {
        // Arrange
        const box = { left: 1, right: 2, top: 1, bottom: 2 };

        // Act
        const writes = borderWrites('outline', 'cells', box, size);

        // Assert
        expect(plain(writes.cells)).toEqual({
            '1,1': { borderTop: 'thin', borderLeft: 'thin' },
            '2,1': { borderTop: 'thin', borderRight: 'thin' },
            '1,2': { borderBottom: 'thin', borderLeft: 'thin' },
            '2,2': { borderBottom: 'thin', borderRight: 'thin' },
            '1,0': { borderBottom: null },
            '2,0': { borderBottom: null },
            '1,3': { borderTop: null },
            '2,3': { borderTop: null },
            '0,1': { borderRight: null },
            '0,2': { borderRight: null },
            '3,1': { borderLeft: null },
            '3,2': { borderLeft: null }
        });
    });

    it('should draw each inside line once, by the lower or later cell', () => {
        // Arrange
        const box = { left: 0, right: 1, top: 0, bottom: 1 };

        // Act
        const writes = borderWrites('inside', 'cells', box, size);

        // Assert
        expect(plain(writes.cells)).toEqual({
            '0,0': { borderBottom: null, borderRight: null },
            '1,0': { borderBottom: null, borderLeft: 'thin' },
            '0,1': { borderTop: 'thin', borderRight: null },
            '1,1': { borderTop: 'thin', borderLeft: 'thin' }
        });
    });

    it('should give whole rows their lines as row styles and only the outline across them to the edge cells', () => {
        // Arrange
        const box = { left: 0, right: 9, top: 2, bottom: 3 };

        // Act
        const writes = borderWrites('thickOutline', 'rows', box, size);
        const all = borderWrites('all', 'rows', box, size);

        // Assert
        expect(plain(writes.rows)).toEqual({ 2: { borderTop: 'thick' }, 1: { borderBottom: null }, 3: { borderBottom: 'thick' }, 4: { borderTop: null } });
        expect(writes.cells.get('0,2')).toEqual({ borderLeft: 'thick' });
        expect(writes.cells.get('9,3')).toEqual({ borderRight: 'thick' });
        expect(all.rows.get(3)).toEqual({ borderTop: 'thin', borderBottom: 'thin', borderLeft: 'thin', borderRight: null });
        expect(all.columns.size).toBe(0);
    });

    it('should give whole columns their vertical lines as column styles and remove every line with none', () => {
        // Arrange
        const box = { left: 1, right: 1, top: 0, bottom: 19 };

        // Act
        const writes = borderWrites('none', 'columns', box, size);

        // Assert
        expect(plain(writes.columns)).toEqual({ 1: { borderLeft: null, borderRight: null, borderTop: null, borderBottom: null }, 0: { borderRight: null }, 2: { borderLeft: null } });
        expect(writes.cells.get('1,0')).toEqual({ borderTop: null });
        expect(writes.rows.size).toBe(0);
    });
});

describe('sheet references to other sheets', () => {
    const page = (name: string, inputs: Record<string, string>) => ({ name, cells: sheet(inputs), columns: 12, rows: 50 });

    it('should read cells and ranges of other sheets by name, case-blind and quoted, and give #REF for a sheet that is not there', () => {
        // Arrange
        const pages = {
            s1: page('Costs', { B2: '100', B3: '250' }),
            s2: page('Q1 plan', { A1: '7' }),
            s3: page('Summary', { A1: '=SUM(Costs!B2:B3)', A2: "='Q1 plan'!A1 * 2", A3: '=costs!B2 + 1', A4: '=Missing!A1', A5: '=A1 + Costs!B2' })
        };

        // Act
        const computed = computeWorkbook(pages);

        // Assert
        expect(computed['s3']?.values).toMatchObject({ A1: 350, A2: 14, A3: 101, A4: '#REF', A5: 450 });
    });

    it('should find a cycle that runs across sheets', () => {
        // Arrange
        const pages = { s1: page('One', { A1: '=Two!A1' }), s2: page('Two', { A1: '=One!A1' }) };

        // Act
        const computed = computeWorkbook(pages);

        // Assert
        expect(computed['s1']?.values['A1']).toBe('#CYCLE');
        expect(computed['s2']?.values['A1']).toBe('#CYCLE');
    });

    it('should rewrite references when a sheet is renamed or deleted, quoting a name that needs it, and leave texts alone', () => {
        // Arrange
        const formula = '=SUM(Costs!B2:B3) + costs!A1 + Other!A1 & "Costs!A1"';

        // Act
        const renamed = renameSheetReferences(formula, 'Costs', 'Q2 costs');
        const deleted = renameSheetReferences(formula, 'Costs', undefined);

        // Assert
        expect(renamed).toBe('=SUM(\'Q2 costs\'!B2:B3) + \'Q2 costs\'!A1 + Other!A1 & "Costs!A1"');
        expect(deleted).toBe('=SUM(#REF!) + #REF! + Other!A1 & "Costs!A1"');
        expect([sheetPrefix('Costs'), sheetPrefix('AB12'), sheetPrefix('Q1 plan')]).toEqual(['Costs!', "'AB12'!", "'Q1 plan'!"]);
        expect([isSheetName('Costs'), isSheetName(''), isSheetName('a'.repeat(32)), isSheetName("it's"), isSheetName('a!b')]).toEqual([true, false, false, false, false]);
    });

    it('should move references to a sheet when rows are inserted on it, from that sheet and from others', () => {
        // Arrange
        const own = { cells: sheet({ A5: '=A1 + Costs!A1 + Other!A1' }), columns: {}, rows: {} };
        const elsewhere = '=Costs!A3 + A3';

        // Act
        const reshaped = reshape(own, 'rows', 1, 2, 50, 'Costs');
        const shifted = shiftFormula(elsewhere, 'rows', 1, 2, (name) => name !== undefined && name.toLowerCase() === 'costs');

        // Assert
        expect(reshaped.cells['A7']).toEqual({ input: '=A1 + Costs!A1 + Other!A1' });
        expect(shifted).toBe('=Costs!A5 + A3');
    });

    it('should write references to other sheets as a spreadsheet program does', () => {
        // Arrange
        const formula = "=SUM(costs!b2:B3) + 'Q1 plan'!a1";

        // Act
        const written = officeFormula(formula);

        // Assert
        expect(written).toBe("SUM(costs!B2:B3) + 'Q1 plan'!A1");
    });
});

describe('sheet error, text and math functions', () => {
    it('should catch an error with IFERROR and IFNA, nested or from a referenced cell, and pass other errors on', () => {
        // Arrange
        const cells = sheet({
            A1: '=VLOOKUP("pear", D1:E2, 2, FALSE)',
            A2: '=IFERROR(A1, "none")',
            A3: '=IFERROR(VLOOKUP("kiwi", D1:E2, 2, FALSE), IFERROR(1 / 0, "nested"))',
            A4: '=IFNA(A1, 0) + 1',
            A5: '=IFNA(B1, 0)',
            A6: '=ISERROR(B1)',
            A7: '=ISNA(A1)',
            A8: '=IFERROR(SUM(A1:A2), 5)',
            A9: '=A1 + 1',
            B1: '=1 +',
            D1: 'apple',
            E1: '3',
            D2: 'plum',
            E2: '4'
        });

        // Act
        const { values, errors } = computeSheet(cells, 6, 10);

        // Assert
        expect(values['A1']).toBe('#N/A');
        expect(values['A2']).toBe('none');
        expect(values['A3']).toBe('nested');
        expect(values['A4']).toBe(1);
        expect(values['A5']).toBe('#ERROR');
        expect(errors.has('A5')).toBe(true);
        expect(values['A6']).toBe(true);
        expect(values['A7']).toBe(true);
        expect(values['A8']).toBe(5);
        expect(values['A9']).toBe('#N/A');
    });

    it('should cut, find, change and join texts as a spreadsheet does', () => {
        // Arrange
        const cells = sheet({
            A1: 'Hello World',
            B1: '=LEFT(A1, 5)',
            B2: '=RIGHT(A1, 5)',
            B3: '=MID(A1, 7, 3)',
            B4: '=LEN(A1)',
            B5: '=FIND("o", A1, 6)',
            B6: '=SEARCH("w*d", A1)',
            B7: '=SUBSTITUTE("a-b-c", "-", "+", 2)',
            B8: '=PROPER("the quick-brown fox")',
            B9: '=TEXTJOIN(", ", TRUE, A1, "", "end")',
            B10: '=TEXT(1234.5, "$#,##0.00")',
            B11: '=TEXT(0.256, "0.0%")',
            B12: '=TEXT(DATE(2026, 3, 7), "dd/mm/yyyy")',
            B13: '=VALUE("1,250.5") + VALUE("10%")',
            B14: '=REPLACE("abcdef", 2, 3, "X")',
            B15: '=FIND("z", A1)',
            B16: '=EXACT("a", "A")'
        });

        // Act
        const { values } = computeSheet(cells, 2, 20);

        // Assert
        expect([values['B1'], values['B2'], values['B3'], values['B4'], values['B5'], values['B6']]).toEqual(['Hello', 'World', 'Wor', 11, 8, 7]);
        expect([values['B7'], values['B8'], values['B9']]).toEqual(['a-b+c', 'The Quick-Brown Fox', 'Hello World, end']);
        expect([values['B10'], values['B11'], values['B12'], values['B13']]).toEqual(['$1,234.50', '25.6%', '07/03/2026', 1250.6]);
        expect([values['B14'], values['B15'], values['B16']]).toEqual(['aXef', '#VALUE', false]);
    });

    it('should round, rank, count blanks, multiply ranges, look across and count workdays', () => {
        // Arrange
        const cells = sheet({
            A1: '3', A2: '1', A3: '4', A4: '',
            B1: '2', B2: '5', B3: '1',
            C1: '=SUMPRODUCT(A1:A3, B1:B3)',
            C2: '=ROUNDUP(2.341, 2)',
            C3: '=ROUNDDOWN(-2.349, 1)',
            C4: '=INT(-2.5)',
            C5: '=RANK(3, A1:A3)',
            C6: '=RANK(3, A1:A3, 1)',
            C7: '=COUNTBLANK(A1:A4)',
            C8: '=HLOOKUP("b", E1:G2, 2, FALSE)',
            C9: '=NETWORKDAYS(DATE(2026, 12, 14), DATE(2026, 12, 25), DATE(2026, 12, 24))',
            C10: '=HOUR(TIME(13, 45, 0)) * 100 + MINUTE(TIME(13, 45, 0))',
            C11: '=ISBLANK(A4) + ISNUMBER(A1) + ISTEXT(E1)',
            E1: 'a', F1: 'b', G1: 'c', E2: '10', F2: '20', G2: '30'
        });

        // Act
        const { values } = computeSheet(cells, 7, 12);

        // Assert
        expect([values['C1'], values['C2'], values['C3'], values['C4']]).toEqual([15, 2.35, -2.3, -3]);
        expect([values['C5'], values['C6'], values['C7'], values['C8']]).toEqual([2, 2, 1, 20]);
        expect([values['C9'], values['C10'], values['C11']]).toEqual([9, 1345, 3]);
    });
});

describe('sheet conditional formats', () => {
    const numbers = sheet({ A1: '5', A2: '20', A3: '12', A4: 'late', A5: '20', A6: '=1 / 0', B1: '1', B2: '30', B3: '2' });
    const computedNumbers = computeSheet(numbers, 3, 8);

    it('should style the cells that pass a test, the first format winning each key', () => {
        // Arrange
        const formats = {
            f1: { range: 'A1:A6', kind: 'compare', test: 'greater', value: 10, style: { bold: true, fill: 'success' } },
            f2: { range: 'A1:A6', kind: 'compare', test: 'top', value: 1, style: { fill: 'warning', italic: true } },
            f3: { range: 'A1:A6', kind: 'compare', test: 'duplicate' },
            f4: { range: 'A1:A6', kind: 'compare', test: 'contains', value: 'LAT', style: { color: 'info' } },
            f5: { range: 'A1:A6', kind: 'compare', test: 'error', style: { strike: true } }
        };

        // Act
        const highlights = highlightsOf(formats, computedNumbers, 3, 8, () => false);

        // Assert
        expect(highlights.get('A1')).toBeUndefined();
        expect(highlights.get('A2')?.style).toEqual({ bold: true, fill: 'success', italic: true, color: 'danger' });
        expect(highlights.get('A3')?.style).toEqual({ bold: true, fill: 'success' });
        expect(highlights.get('A4')?.style).toEqual({ color: 'info' });
        expect(highlights.get('A6')?.style).toEqual({ strike: true });
    });

    it('should check a formula format moved to each cell, and tint scales and bars by each number', () => {
        // Arrange
        const formats = {
            f1: { range: 'A1:A3', kind: 'formula', formula: '=A1 > B1 * 5', style: { bold: true } },
            f2: { range: 'B1:B3', kind: 'scale', colors: ['success', 'warning', 'danger'] },
            f3: { range: 'B1:B3', kind: 'bar', color: 'accent' }
        };
        const checks = formulaChecks(formats, 3, 8);
        const computed = computeWorkbook({ s1: { name: 'Sheet1', cells: numbers, columns: 3, rows: 8 } }, { s1: checks.map((check) => check.formula) })['s1']!;
        const held = new Set(checks.filter((_check, index) => computed.checks?.[index]).map((check) => check.address));

        // Act
        const highlights = highlightsOf(formats, computed, 3, 8, (_key, address) => held.has(address));

        // Assert
        expect(checks.map((check) => check.formula)).toEqual(['=A1 > B1 * 5', '=A2 > B2 * 5', '=A3 > B3 * 5']);
        expect([highlights.get('A1')?.style, highlights.get('A2')?.style, highlights.get('A3')?.style]).toEqual([undefined, undefined, { bold: true }]);
        expect(highlights.get('B1')?.scale).toEqual({ from: 'success', to: 'warning', at: 0 });
        expect(highlights.get('B2')?.scale).toEqual({ from: 'warning', to: 'danger', at: 100 });
        expect(highlights.get('B3')?.scale).toEqual({ from: 'success', to: 'warning', at: 7 });
        expect([highlights.get('B1')?.bar, highlights.get('B2')?.bar]).toEqual([{ tone: 'accent', at: 3 }, { tone: 'accent', at: 100 }]);
    });

    it('should move, shrink and drop format ranges as rows are inserted and deleted, and write them for a workbook', () => {
        // Arrange
        const formats = {
            f1: { range: 'B2:B9', kind: 'compare', test: 'greater', value: 'x' },
            f2: { range: 'A4:A5', kind: 'formula', formula: '=A4>$B$1' },
            f3: { range: 'C1:C3', kind: 'bar', color: 'accent' }
        };

        // Act
        const inserted = shiftFormats(formats, 'rows', 2, 2, 10, 20);
        const deleted = shiftFormats(formats, 'rows', 3, -2, 10, 20);
        const written = officeConditionalFormats({ ...formats, f4: { range: 'D:D', kind: 'compare', test: 'bottom', value: 2 } }, 10, 20, (key, tone) => `#${key === 'fill' ? 'f' : 'c'}${tone.slice(0, 5).padEnd(5, '0')}`.replace(/[^#0-9a-f]/gi, '0'));

        // Assert
        expect(inserted).toEqual({
            f1: { range: 'B2:B11', kind: 'compare', test: 'greater', value: 'x' },
            f2: { range: 'A6:A7', kind: 'formula', formula: '=A6>$B$1' },
            f3: { range: 'C1:C5', kind: 'bar', color: 'accent' }
        });
        expect(deleted).toEqual({ f1: { range: 'B2:B7', kind: 'compare', test: 'greater', value: 'x' }, f3: { range: 'C1:C3', kind: 'bar', color: 'accent' } });
        expect(written.map((format) => [format.range, format.rule, format.operator, format.formulas])).toEqual([
            ['B2:B9', 'cellIs', 'greaterThan', ['"x"']],
            ['A4:A5', 'expression', undefined, ['A4>$B$1']],
            ['C1:C3', 'dataBar', undefined, undefined],
            ['D1:D20', 'top10', undefined, undefined]
        ]);
        expect(written[3]).toMatchObject({ rank: 2, bottom: true });
    });
});

describe('sheet pages over a dataset', () => {
    const source = sourceOf({ records: 'orders', columns: { A: 'customer', B: 'amount', '1': 'bad' }, labels: { B: 'Amount' } })!;

    it('should show each record in its row under the labels, keeping the rows the page kept and adding new records below', () => {
        // Arrange
        const records = { o2: { customer: 'Bo', amount: 20 }, o1: { customer: '=x', amount: '12' }, o3: { customer: 'Cy' } };

        // Act
        const keys = shownKeys(['o1', 'gone', 'o2'], records);
        const inputs = sourcedInputs(source, records, keys);

        // Assert
        expect(source.columns).toEqual({ A: 'customer', B: 'amount' });
        expect(keys).toEqual(['o1', 'o2', 'o3']);
        expect(inputs).toEqual({ A1: 'customer', B1: 'Amount', A2: "'=x", B2: "'12", A3: 'Bo', B3: '20', A4: 'Cy', B4: '' });
        expect(keyChanges(['o1', 'gone', 'o2', 'old'], records)).toEqual({ removed: [3, 1], added: 1 });
    });

    it('should read inputs as field values, place cells on fields, and move the columns on a column insert', () => {
        // Arrange
        const keys = ['o1', 'o2'];

        // Act
        const values = ['', '=A1', "'7", 'TRUE', '7.5', 'seven'].map(valueOfInput);
        const places = [[0, 0], [1, 2], [0, 3], [0, 4], [2, 1]].map(([column, row]) => sourcedPlace(source, keys, column as number, row as number));

        // Assert
        expect(values).toEqual([{ value: null }, undefined, { value: '7' }, { value: true }, { value: 7.5 }, { value: 'seven' }]);
        expect(places).toEqual([{ kind: 'header' }, { kind: 'field', key: 'o2', field: 'amount' }, { kind: 'new', field: 'customer' }, undefined, undefined]);
        expect(freeRecordKey({ r1: {}, r3: {} })).toBe('r2');
        expect(shiftSourceColumns(source, 1, 2, columnName)).toEqual({ A: 'customer', D: 'amount' });
        expect(shiftSourceColumns(source, 0, -1, columnName)).toEqual({ A: 'amount' });
    });

    it('should grow a range that ends just above rows inserted with grow, and only then', () => {
        // Arrange
        const formula = '=SUM(B2:B3) + B3 + B4';

        // Act
        const grown = shiftFormula(formula, 'rows', 3, 1, undefined, true);
        const plainInsert = shiftFormula(formula, 'rows', 3, 1);

        // Assert
        expect(grown).toBe('=SUM(B2:B4) + B3 + B5');
        expect(plainInsert).toBe('=SUM(B2:B3) + B3 + B5');
    });
});

describe('sheet ranges moved by lines', () => {
    it('should move, grow, shrink and drop a range as lines are inserted and deleted', () => {
        // Arrange
        const shift = (text: string, axis: 'rows' | 'columns', at: number, count: number) => shiftRange(text, axis, at, count, 26, 100);

        // Act
        const moved = [shift('B3:C5', 'rows', 0, 2), shift('B3:C5', 'rows', 3, 1), shift('B3:C5', 'columns', 2, -1), shift('B3:C5', 'rows', 2, -3), shift('2:4', 'rows', 0, -1), shift('x', 'rows', 0, 1)];

        // Assert
        expect(moved).toEqual(['B5:C7', 'B3:C6', 'B3:B5', null, '1:3', undefined]);
    });
});
