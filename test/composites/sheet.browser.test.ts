import { afterEach, describe, expect, it } from 'vitest';
import { mountComponent } from '../harness/mountComponent.js';

type Commands = Record<string, (value?: unknown) => void>;

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const commandsOf = (element: Element): Commands => (element as Element & { commands: Commands }).commands;
const grid = (element: Element): HTMLElement => element.shadowRoot?.querySelector<HTMLElement>('.sheet') as HTMLElement;
const cellAt = (element: Element, column: number, row: number): HTMLElement =>
    element.shadowRoot?.querySelector<HTMLElement>(`[data-cell="${column},${row}"]`) as HTMLElement;
const press = (target: Element, init: PointerEventInit = {}): void => {
    target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true, button: 0, buttons: 1, ...init }));
    window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
};
const key = (target: Element, key: string, init: KeyboardEventInit = {}): void => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, composed: true, cancelable: true, ...init }));
};
const clipboard = (element: Element, type: 'copy' | 'cut' | 'paste', text?: string): DataTransfer => {
    const data = new DataTransfer();
    if (text !== undefined) data.setData('text/plain', text);
    grid(element).dispatchEvent(new ClipboardEvent(type, { clipboardData: data, bubbles: true, composed: true, cancelable: true }));
    return data;
};
const PAGE = ['cells', 'columns', 'rows', 'columnCount', 'rowCount', 'frozenRows', 'frozenColumns', 'filter'];
/** A sheet's properties with its page ones moved into the workbook's first sheet, s1 */
const book = (properties: Record<string, unknown>): Record<string, unknown> => {
    const page: Record<string, unknown> = { name: 'Sheet1' };
    const rest: Record<string, unknown> = {};
    for (const [name, value] of Object.entries(properties)) (PAGE.includes(name) ? page : rest)[name] = value;
    return { ...rest, sheets: { s1: page } };
};
const json = (value: unknown): unknown => JSON.parse(JSON.stringify(value ?? null));

const budget = {
    columnCount: 4,
    rowCount: 6,
    cells: {
        A1: { input: 'Rent' },
        B1: { input: '1200', style: { format: 'currency' } },
        A2: { input: 'Food' },
        B2: { input: '450.5', style: { format: 'currency' } },
        A3: { input: 'Total', style: { bold: true } },
        B3: { input: '=SUM(B1:B2)', style: { format: 'currency', bold: true } },
        C3: { input: '=B3 / 0' }
    }
};

describe('sheet in Chromium', () => {
    afterEach(() => {
        mountComponent.unmountAll();
    });

    it('should compute its formulas and show each value in its format', async () => {
        // Arrange
        const mounted = mountComponent('sheet', book(budget));

        // Act
        await settle();

        // Assert
        expect(cellAt(mounted.element, 1, 2).textContent).toBe('$1,650.50');
        expect(cellAt(mounted.element, 1, 2).hasAttribute('data-bold')).toBe(true);
        expect(cellAt(mounted.element, 1, 2).dataset['align']).toBe('end');
        expect(cellAt(mounted.element, 2, 2).textContent).toBe('#NUM');
        expect(cellAt(mounted.element, 2, 2).hasAttribute('data-error')).toBe(true);
        expect(json(mounted.store.get('$.app.values'))).toMatchObject({ B3: 1650.5, C3: '#NUM' });
    });

    it('should select a cell, then a range with shift, and expose the active input and style', async () => {
        // Arrange
        const mounted = mountComponent('sheet', book(budget));
        await settle();

        // Act
        press(cellAt(mounted.element, 1, 2));
        const input = mounted.store.get('$.app.input');
        const bold = mounted.store.get('$.app.style.bold');
        press(cellAt(mounted.element, 0, 0), { shiftKey: true });
        await settle();

        // Assert
        expect(input).toBe('=SUM(B1:B2)');
        expect(bold).toBe(true);
        expect(mounted.store.get('$.app.active')).toBe('B3');
        expect(mounted.store.get('$.app.range')).toBe('A1:B3');
        expect(cellAt(mounted.element, 0, 1).hasAttribute('data-selected')).toBe(true);
    });

    it('should edit a cell in place from typing and recalculate on Enter', async () => {
        // Arrange
        const mounted = mountComponent('sheet', book(budget));
        await settle();
        press(cellAt(mounted.element, 1, 1));

        // Act
        key(grid(mounted.element), '5');
        const editor = mounted.element.shadowRoot?.querySelector<HTMLInputElement>('.editor') as HTMLInputElement;
        editor.value = '500';
        editor.dispatchEvent(new Event('input', { bubbles: true }));
        key(editor, 'Enter');
        await settle();

        // Assert
        expect(mounted.store.get('$.app.sheets.s1.cells.B2.input')).toBe('500');
        expect(cellAt(mounted.element, 1, 2).textContent).toBe('$1,700.00');
        expect(mounted.store.get('$.app.active')).toBe('B3');
        expect(mounted.store.get('$.app.editing')).toBe(false);
    });

    it('should take an input written from outside on enter, as a formula bar does', async () => {
        // Arrange
        const mounted = mountComponent('sheet', book(budget));
        await settle();
        commandsOf(mounted.element)['select']!('D1');

        // Act
        mounted.store.set('$.app.input', '=B3 * 2');
        commandsOf(mounted.element)['enter']!();
        await settle();

        // Assert
        expect(mounted.store.get('$.app.sheets.s1.cells.D1.input')).toBe('=B3 * 2');
        expect(mounted.store.get('$.app.values.D1')).toBe(3301);
    });

    it('should format the selected cells when a style key is written', async () => {
        // Arrange
        const mounted = mountComponent('sheet', book(budget));
        await settle();
        commandsOf(mounted.element)['select']!('A1:A2');

        // Act
        mounted.store.set('$.app.style.italic', true);
        mounted.store.set('$.app.style.fill', 'data3');
        await settle();

        // Assert
        expect(json(mounted.store.get('$.app.sheets.s1.cells.A2.style'))).toEqual({ italic: true, fill: 'data3' });
        expect(cellAt(mounted.element, 0, 1).dataset['fill']).toBe('data3');
        expect(cellAt(mounted.element, 0, 2).hasAttribute('data-italic')).toBe(false);
    });

    it('should select and format a whole column from its header and a whole row with format', async () => {
        // Arrange
        const mounted = mountComponent('sheet', book(budget));
        await settle();
        const header = mounted.element.shadowRoot?.querySelector<HTMLElement>('[data-column="1"]') as HTMLElement;

        // Act
        press(header);
        const range = mounted.store.get('$.app.range');
        commandsOf(mounted.element)['format']!({ bold: 'toggle', align: 'center' });
        commandsOf(mounted.element)['select']!('2:2');
        commandsOf(mounted.element)['format']!({ color: 'danger' });
        await settle();

        // Assert
        expect(range).toBe('B:B');
        expect(json(mounted.store.get('$.app.sheets.s1.columns.B.style'))).toEqual({ bold: true, align: 'center' });
        expect(json(mounted.store.get('$.app.sheets.s1.cells.B3.style'))).toEqual({ format: 'currency' });
        expect(json(mounted.store.get('$.app.sheets.s1.rows.r2.style'))).toEqual({ color: 'danger' });
        expect(cellAt(mounted.element, 1, 4).dataset['align']).toBe('center');
        expect(cellAt(mounted.element, 3, 1).dataset['color']).toBe('danger');
    });

    it('should insert and delete rows and move every formula reference with them', async () => {
        // Arrange
        const mounted = mountComponent('sheet', book(budget));
        await settle();
        commandsOf(mounted.element)['select']!('A2');

        // Act
        commandsOf(mounted.element)['insertRows']!();
        await settle();
        const inserted = mounted.store.get('$.app.sheets.s1.cells.B4.input');
        commandsOf(mounted.element)['select']!('1:1');
        commandsOf(mounted.element)['deleteRows']!();
        await settle();

        // Assert
        expect(inserted).toBe('=SUM(B1:B3)');
        expect(mounted.store.get('$.app.sheets.s1.rowCount')).toBe(7);
        expect(mounted.store.get('$.app.sheets.s1.cells.B3.input')).toBe('=SUM(B1:B2)');
        expect(mounted.store.get('$.app.values.B3')).toBe(450.5);
    });

    it('should copy the selected inputs as tab-separated text and paste them back', async () => {
        // Arrange
        const mounted = mountComponent('sheet', book(budget));
        await settle();
        commandsOf(mounted.element)['select']!('A1:B2');
        const copied = new DataTransfer();

        // Act
        grid(mounted.element).dispatchEvent(new ClipboardEvent('copy', { clipboardData: copied, bubbles: true, composed: true, cancelable: true }));
        commandsOf(mounted.element)['select']!('C5');
        const pasted = new DataTransfer();
        pasted.setData('text/plain', copied.getData('text/plain'));
        grid(mounted.element).dispatchEvent(new ClipboardEvent('paste', { clipboardData: pasted, bubbles: true, composed: true, cancelable: true }));
        await settle();

        // Assert
        expect(copied.getData('text/plain')).toBe('Rent\t1200\nFood\t450.5');
        expect(mounted.store.get('$.app.sheets.s1.cells.D6.input')).toBe('450.5');
        expect(mounted.store.get('$.app.range')).toBe('C5:D6');
    });

    it('should select what a right press is on unless it is inside the selection, for a context menu around it', async () => {
        // Arrange
        const mounted = mountComponent('sheet', book(budget));
        await settle();
        const rightPress = (target: Element): void => {
            target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, composed: true, cancelable: true, button: 2 }));
        };
        const rowHead = mounted.element.shadowRoot?.querySelector('[data-row="1"]') as Element;
        const columnHead = mounted.element.shadowRoot?.querySelector('[data-column="2"]') as Element;

        // Act
        rightPress(cellAt(mounted.element, 2, 3));
        const cell = [mounted.store.get('$.app.range'), mounted.store.get('$.app.wholeRows')];
        rightPress(rowHead);
        const row = [mounted.store.get('$.app.range'), mounted.store.get('$.app.wholeRows'), mounted.store.get('$.app.wholeColumns')];
        rightPress(cellAt(mounted.element, 3, 1));
        const kept = mounted.store.get('$.app.range');
        rightPress(columnHead);
        const column = [mounted.store.get('$.app.range'), mounted.store.get('$.app.wholeColumns')];

        // Assert
        expect(cell).toEqual(['C4', false]);
        expect(row).toEqual(['2:2', true, false]);
        expect(kept).toBe('2:2');
        expect(column).toEqual(['C:C', true]);
    });

    it('should copy, cut and paste by command through the clipboard, and insert rows and columns after the selection', async () => {
        // Arrange
        const mounted = mountComponent('sheet', book(budget));
        await settle();
        let held = '';
        const real = Object.getOwnPropertyDescriptor(Navigator.prototype, 'clipboard');
        Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            value: { writeText: async (text: string) => void (held = text), readText: async () => held }
        });
        const commands = commandsOf(mounted.element);

        try {
            // Act
            commands['select']!('A1:B1');
            commands['copy']!();
            commands['select']!('C5');
            commands['paste']!();
            await settle();
            const pasted = [held, mounted.store.get('$.app.sheets.s1.cells.D5.input')];
            commands['select']!('A2');
            commands['cut']!();
            const cut = [held, mounted.store.get('$.app.sheets.s1.cells.A2.input') ?? ''];
            commands['select']!('A1');
            commands['insertRows']!('after');
            commands['insertColumns']!('after');
            await settle();

            // Assert
            expect(pasted).toEqual(['Rent\t1200', '1200']);
            expect(cut).toEqual(['Food', '']);
            expect(mounted.store.get('$.app.sheets.s1.cells.A1.input')).toBe('Rent');
            expect(mounted.store.get('$.app.sheets.s1.cells.C1.input')).toBe('1200');
            expect(mounted.store.get('$.app.sheets.s1.cells.C4.input')).toBe('=SUM(C1:C3)');
            expect(mounted.store.get('$.app.sheets.s1.rowCount')).toBe(7);
            expect(mounted.store.get('$.app.sheets.s1.columnCount')).toBe(5);
        } finally {
            delete (navigator as { clipboard?: unknown }).clipboard;
            if (real === undefined) throw new Error('no clipboard');
        }
    });

    it('should insert before with Ctrl+= and after with Ctrl+Shift+=, delete with Ctrl+-, columns with Alt, toggle a filter with Ctrl+Shift+L, clear it with Ctrl+Alt+L, strike with Ctrl+5, wrap with Ctrl+Alt+W and clear formats with Ctrl+\\', async () => {
        // Arrange
        const mounted = mountComponent('sheet', book(budget));
        await settle();
        const commands = commandsOf(mounted.element);
        const ctrl = (name: string, init: KeyboardEventInit = {}): void => key(grid(mounted.element), name, { ctrlKey: true, ...init });

        // Act
        commands['select']!('A2');
        ctrl('=');
        const rowAdded = [mounted.store.get('$.app.sheets.s1.rowCount'), mounted.store.get('$.app.sheets.s1.cells.A3.input')];
        ctrl('+', { shiftKey: true });
        const rowBelow = [mounted.store.get('$.app.sheets.s1.rowCount'), mounted.store.get('$.app.sheets.s1.cells.A2.input'), mounted.store.get('$.app.sheets.s1.cells.A3.input')];
        ctrl('-');
        ctrl('-');
        const rowGone = [mounted.store.get('$.app.sheets.s1.cells.A2.input'), mounted.store.get('$.app.sheets.s1.cells.A3.input')];
        commands['select']!('B:B');
        ctrl('=');
        const columnAdded = [mounted.store.get('$.app.sheets.s1.columnCount'), mounted.store.get('$.app.sheets.s1.cells.C1.input')];
        commands['select']!('A2');
        ctrl('=', { altKey: true });
        const columnFromCell = [mounted.store.get('$.app.sheets.s1.columnCount'), mounted.store.get('$.app.sheets.s1.cells.B1.input')];
        ctrl('+', { altKey: true, shiftKey: true });
        const columnRight = [mounted.store.get('$.app.sheets.s1.columnCount'), mounted.store.get('$.app.sheets.s1.cells.B1.input'), mounted.store.get('$.app.sheets.s1.cells.C1.input')];
        ctrl('-', { altKey: true });
        ctrl('-', { altKey: true });
        const columnGone = [mounted.store.get('$.app.sheets.s1.columnCount'), mounted.store.get('$.app.sheets.s1.cells.A1.input')];
        commands['select']!('A1');
        ctrl('L', { shiftKey: true });
        await settle();
        const filtered = json(mounted.store.get('$.app.sheets.s1.filter'));
        ctrl('L', { shiftKey: true });
        await settle();
        const unfiltered = json(mounted.store.get('$.app.sheets.s1.filter'));
        ctrl('L', { shiftKey: true });
        await settle();
        const refiltered = Object.keys(json(mounted.store.get('$.app.sheets.s1.filter')) as object);
        ctrl('l', { altKey: true });
        await settle();
        const cleared = json(mounted.store.get('$.app.sheets.s1.filter'));
        commands['select']!('A3');
        ctrl('5');
        await settle();
        const struck = mounted.store.get('$.app.sheets.s1.cells.A3.style.strike');
        ctrl('w', { altKey: true });
        await settle();
        const wrapped = mounted.store.get('$.app.sheets.s1.cells.A3.style.wrap');
        ctrl('\\');
        await settle();

        // Assert
        expect(rowAdded).toEqual([7, 'Food']);
        expect(rowBelow).toEqual([8, undefined, undefined]);
        expect(rowGone).toEqual(['Food', 'Total']);
        expect(columnAdded).toEqual([5, '1200']);
        expect(columnFromCell).toEqual([6, 'Rent']);
        expect(columnRight).toEqual([7, undefined, 'Rent']);
        expect(columnGone[1]).toBe('Rent');
        expect(filtered).toEqual({ range: 'A1:A3', criteria: { A: '=Rent' } });
        expect(unfiltered).toEqual({});
        expect(refiltered).toEqual(['range', 'criteria']);
        expect(cleared).toEqual({});
        expect(struck).toBe(true);
        expect(wrapped).toBe(true);
        expect(mounted.store.get('$.app.sheets.s1.cells.A3.style')).toBeUndefined();
    });

    it('should set number formats with Ctrl+Shift and a digit, align with Ctrl+Alt+Shift and a letter, and step decimals and text size', async () => {
        // Arrange
        const mounted = mountComponent('sheet', book(budget));
        await settle();
        const ctrl = (name: string, code: string, init: KeyboardEventInit = {}): void => key(grid(mounted.element), name, { ctrlKey: true, code, ...init });
        commandsOf(mounted.element)['select']!('A3');

        // Act
        ctrl('%', 'Digit5', { shiftKey: true });
        ctrl('.', 'Period');
        ctrl('E', 'KeyE', { shiftKey: true, altKey: true });
        ctrl('B', 'KeyB', { shiftKey: true, altKey: true });
        ctrl('>', 'Period', { shiftKey: true });
        await settle();
        const style = json(mounted.store.get('$.app.sheets.s1.cells.A3.style'));
        ctrl('~', 'Backquote', { shiftKey: true });
        ctrl('<', 'Comma', { shiftKey: true });
        ctrl('<', 'Comma', { shiftKey: true });
        await settle();

        // Assert
        expect(style).toEqual({ bold: true, format: 'percent', decimals: 1, align: 'center', valign: 'bottom', size: 'lg' });
        expect(mounted.store.get('$.app.sheets.s1.cells.A3.style.format')).toBe('general');
        expect(mounted.store.get('$.app.sheets.s1.cells.A3.style.size')).toBe('sm');
    });

    it('should draw borders, step colours and size rows and columns with Ctrl+Alt+Shift and a key', async () => {
        // Arrange
        const mounted = mountComponent('sheet', book(budget));
        await settle();
        const shifted = (name: string, code: string): void => key(grid(mounted.element), name, { ctrlKey: true, altKey: true, shiftKey: true, code });
        commandsOf(mounted.element)['select']!('B2:C3');

        // Act
        shifted('A', 'KeyA');
        shifted('C', 'KeyC');
        shifted('F', 'KeyF');
        shifted('F', 'KeyF');
        shifted('G', 'KeyG');
        shifted('!', 'Digit1');
        shifted('4', 'Digit4');
        await settle();
        const sized = [mounted.store.get('$.app.sheets.s1.rows.r2.height'), mounted.store.get('$.app.sheets.s1.columns.C.width'), mounted.store.get('$.app.sheets.s1.cells.C3.style.size')];
        shifted('0', 'Digit0');
        shifted('ArrowDown', 'ArrowDown');
        shifted('S', 'KeyS');
        await settle();

        // Assert
        expect(json(mounted.store.get('$.app.sheets.s1.cells.C3.style'))).toMatchObject({ borderTop: 'thin', borderLeft: 'thin', borderRight: 'thin', borderBottom: 'thin', color: 'muted', fill: 'accent' });
        expect(sized).toEqual([24, 64, 'lg']);
        expect(mounted.store.get('$.app.sheets.s1.columns.C.width')).toBeUndefined();
        expect(mounted.store.get('$.app.sheets.s1.cells.B3.style.borderBottom')).toBe('thin');
        expect(mounted.store.get('$.app.sheets.s1.cells.B3.style.size')).toBe('sm');
    });

    it('should read a punctuation key from its character when the event carries no code', async () => {
        // Arrange
        const mounted = mountComponent('sheet', book(budget));
        await settle();
        commandsOf(mounted.element)['select']!('A2');

        // Act
        key(grid(mounted.element), '.', { ctrlKey: true });
        key(grid(mounted.element), '>', { ctrlKey: true, shiftKey: true });
        key(grid(mounted.element), '~', { ctrlKey: true, shiftKey: true });
        await settle();

        // Assert
        expect(json(mounted.store.get('$.app.sheets.s1.cells.A2.style'))).toMatchObject({ decimals: 1, size: 'lg', format: 'general' });
    });

    it('should keep a viewer from editing or formatting while it still selects', async () => {
        // Arrange
        const mounted = mountComponent('sheet', book({ ...budget, editable: false }));
        await settle();
        press(cellAt(mounted.element, 0, 0));

        // Act
        key(grid(mounted.element), 'x');
        mounted.store.set('$.app.style.bold', true);
        key(grid(mounted.element), 'Delete');
        await settle();

        // Assert
        expect(mounted.element.shadowRoot?.querySelector('.editor')).toBeNull();
        expect(mounted.store.get('$.app.sheets.s1.cells.A1.input')).toBe('Rent');
        expect(mounted.store.get('$.app.sheets.s1.cells.A1.style')).toBeUndefined();
        expect(mounted.store.get('$.app.active')).toBe('A1');
    });
    it('should format a column over a styled row in the cells where they cross, and refuse an insert into a full sheet', async () => {
        // Arrange
        const mounted = mountComponent('sheet', book({ ...budget, columnCount: 52, rows: { r2: { style: { fill: 'accent' } } } }));
        await settle();
        const commands = commandsOf(mounted.element);

        // Act
        commands['select']!('B:B');
        commands['format']!({ fill: 'none' });
        commands['insertColumns']!();
        await settle();

        // Assert
        expect(json(mounted.store.get('$.app.sheets.s1.cells.B2.style'))).toEqual({ format: 'currency', fill: 'none' });
        expect(cellAt(mounted.element, 1, 1).dataset['fill']).toBe('none');
        expect(cellAt(mounted.element, 0, 1).dataset['fill']).toBe('accent');
        expect(mounted.store.get('$.app.sheets.s1.columnCount')).toBe(52);
        expect(mounted.store.get('$.app.sheets.s1.cells.B1.input')).toBe('1200');
    });
    it('should draw one outline around a range, remove it with Ctrl+Shift+-, and size rows and columns by command', async () => {
        // Arrange
        const mounted = mountComponent('sheet', book(budget));
        await settle();
        const commands = commandsOf(mounted.element);

        // Act
        commands['select']!('A1:B2');
        commands['border']!('outline');
        await settle();
        const outlined = [cellAt(mounted.element, 0, 0), cellAt(mounted.element, 1, 1)].map((cell) => [cell.dataset['borderTop'], cell.dataset['borderLeft'], cell.dataset['borderRight'], cell.dataset['borderBottom']]);
        const drawn = getComputedStyle(cellAt(mounted.element, 0, 0), '::before').borderTopWidth;
        key(grid(mounted.element), '_', { ctrlKey: true, shiftKey: true, code: 'Minus' });
        await settle();
        const removed = cellAt(mounted.element, 0, 0).dataset['borderTop'];
        commands['select']!('2:3');
        commands['rowHeight']!(56);
        commands['select']!('B1');
        commands['columnWidth']!(200);
        commands['columnWidth']!('reset');
        await settle();

        // Assert
        expect(outlined).toEqual([
            ['thin', 'thin', undefined, undefined],
            [undefined, undefined, 'thin', 'thin']
        ]);
        expect(drawn).not.toBe('0px');
        expect(removed).toBeUndefined();
        expect(mounted.store.get('$.app.sheets.s1.rows.r2.height')).toBe(56);
        expect(mounted.store.get('$.app.sheets.s1.rows.r3.height')).toBe(56);
        expect(mounted.store.get('$.app.sheets.s1.columns.B')).toBeUndefined();
    });

    it('should lay out every row as a grid of its columns, wider where a column has a width', async () => {
        // Arrange
        const mounted = mountComponent('sheet', book({ columnCount: 3, rowCount: 2, columns: { A: { width: 140 } } }));
        await settle();

        // Act
        const head = grid(mounted.element).firstElementChild as HTMLElement;
        const tracks = getComputedStyle(head).gridTemplateColumns.split(' ');

        // Assert
        expect(tracks).toHaveLength(4);
        expect(tracks[1]).toBe('140px');
        expect(parseFloat(tracks[2] as string)).toBeGreaterThan(0);
    });
    it('should paste a copied formula with its relative references moved and its style, and a cut one as it was', async () => {
        // Arrange
        const mounted = mountComponent('sheet', book({ ...budget, columnCount: 6 }));
        await settle();
        const commands = commandsOf(mounted.element);
        commands['select']!('B3');

        // Act
        const copied = clipboard(mounted.element, 'copy').getData('text/plain');
        commands['select']!('C3');
        clipboard(mounted.element, 'paste', copied);
        commands['select']!('A3');
        const cut = clipboard(mounted.element, 'cut').getData('text/plain');
        commands['select']!('A5');
        clipboard(mounted.element, 'paste', cut);
        await settle();

        // Assert
        expect(mounted.store.get('$.app.sheets.s1.cells.C3.input')).toBe('=SUM(C1:C2)');
        expect(json(mounted.store.get('$.app.sheets.s1.cells.C3.style'))).toEqual({ format: 'currency', bold: true });
        expect(mounted.store.get('$.app.sheets.s1.cells.A3')).toBeUndefined();
        expect(json(mounted.store.get('$.app.sheets.s1.cells.A5'))).toEqual({ input: 'Total', style: { bold: true } });
    });

    it('should fill down with moved formulas and a series, by command and from the fill handle', async () => {
        // Arrange
        const mounted = mountComponent('sheet', book({
            columnCount: 4,
            rowCount: 8,
            cells: { A1: { input: '1' }, A2: { input: '2' }, B1: { input: '=A1 * 10' }, C1: { input: 'x', style: { italic: true } } }
        }));
        await settle();
        const commands = commandsOf(mounted.element);

        // Act
        commands['select']!('B1:B4');
        commands['fill']!('down');
        commands['select']!('A1:A2');
        await settle();
        const handle = mounted.element.shadowRoot?.querySelector('[data-fill-handle]') as HTMLElement;
        handle.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true, button: 0, buttons: 1 }));
        cellAt(mounted.element, 0, 4).dispatchEvent(new PointerEvent('pointerover', { bubbles: true, composed: true, buttons: 1 }));
        const marked = cellAt(mounted.element, 0, 3).hasAttribute('data-fill-target');
        window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
        commands['select']!('C1:C2');
        commands['fill']!('down');
        await settle();

        // Assert
        expect(handle.parentElement).not.toBeNull();
        expect(marked).toBe(true);
        expect(mounted.store.get('$.app.sheets.s1.cells.B4.input')).toBe('=A4 * 10');
        expect(['A3', 'A4', 'A5'].map((address) => mounted.store.get(`$.app.sheets.s1.cells.${address}.input`))).toEqual(['3', '4', '5']);
        expect(json(mounted.store.get('$.app.values'))).toMatchObject({ B4: 40 });
        expect(json(mounted.store.get('$.app.sheets.s1.cells.C2'))).toEqual({ input: 'x', style: { italic: true } });
    });

    it('should undo and redo typing, formatting and inserted rows, and leave edits made elsewhere alone', async () => {
        // Arrange
        const mounted = mountComponent('sheet', book(budget));
        await settle();
        const commands = commandsOf(mounted.element);
        commands['select']!('B1');
        mounted.store.set('$.app.input', '1500');
        commands['enter']!();
        await settle();
        commands['format']!({ italic: 'toggle' });
        await settle();
        commands['insertRows']!();
        await settle();
        mounted.store.set('$.app.sheets.s1.cells.D6', { input: 'note' });
        await settle();

        // Act
        const before = mounted.store.get('$.app.canUndo');
        commands['undoEdit']!();
        commands['undoEdit']!();
        await settle();
        const afterTwo = { b1: mounted.store.get('$.app.sheets.s1.cells.B1.input'), italic: mounted.store.get('$.app.sheets.s1.cells.B1.style.italic'), rows: mounted.store.get('$.app.sheets.s1.rowCount') };
        key(grid(mounted.element), 'z', { ctrlKey: true });
        await settle();
        const undone = mounted.store.get('$.app.sheets.s1.cells.B1.input');
        key(grid(mounted.element), 'y', { ctrlKey: true });
        await settle();

        // Assert
        expect(before).toBe(true);
        expect(afterTwo).toEqual({ b1: '1500', italic: undefined, rows: 6 });
        expect(undone).toBe('1200');
        expect(mounted.store.get('$.app.sheets.s1.cells.B1.input')).toBe('1500');
        expect(mounted.store.get('$.app.sheets.s1.cells.D6.input')).toBe('note');
        expect(mounted.store.get('$.app.canRedo')).toBe(true);
    });

    it('should sort the block around the active cell by its column, keeping the header row and moving formulas', async () => {
        // Arrange
        const mounted = mountComponent('sheet', book({
            columnCount: 3,
            rowCount: 6,
            cells: {
                A1: { input: 'Item' },
                B1: { input: 'Cost' },
                C1: { input: 'Double' },
                A2: { input: 'pear' },
                B2: { input: '30', style: { bold: true } },
                C2: { input: '=B2 * 2' },
                A3: { input: 'apple' },
                B3: { input: '10' },
                C3: { input: '=B3 * 2' },
                A4: { input: 'fig' },
                B4: { input: '20' },
                C4: { input: '=B4 * 2' }
            }
        }));
        await settle();
        press(cellAt(mounted.element, 1, 2));

        // Act
        commandsOf(mounted.element)['sort']!('ascending');
        await settle();
        const ascending = ['A2', 'A3', 'A4'].map((address) => mounted.store.get(`$.app.sheets.s1.cells.${address}.input`));
        commandsOf(mounted.element)['sort']!({ column: 'A', descending: true });
        await settle();

        // Assert
        expect(ascending).toEqual(['apple', 'fig', 'pear']);
        expect(mounted.store.get('$.app.sheets.s1.cells.A1.input')).toBe('Item');
        expect(['A2', 'A3', 'A4'].map((address) => mounted.store.get(`$.app.sheets.s1.cells.${address}.input`))).toEqual(['pear', 'fig', 'apple']);
        expect(mounted.store.get('$.app.sheets.s1.cells.C2.input')).toBe('=B2 * 2');
        expect(mounted.store.get('$.app.sheets.s1.cells.B2.style.bold')).toBe(true);
        expect(json(mounted.store.get('$.app.values'))).toMatchObject({ C2: 60, C3: 40, C4: 20 });
    });

    it('should sort with Ctrl+Alt+Up and Ctrl+Alt+Down and freeze with Ctrl+Alt+F', async () => {
        // Arrange
        const mounted = mountComponent('sheet', book({
            columnCount: 2,
            rowCount: 5,
            cells: { A1: { input: 'Item' }, B1: { input: 'Cost' }, A2: { input: 'pear' }, B2: { input: '3' }, A3: { input: 'apple' }, B3: { input: '1' }, A4: { input: 'fig' }, B4: { input: '2' } }
        }));
        await settle();
        press(cellAt(mounted.element, 0, 1));
        const items = (): unknown[] => ['A2', 'A3', 'A4'].map((address) => mounted.store.get(`$.app.sheets.s1.cells.${address}.input`));

        // Act
        key(grid(mounted.element), 'ArrowUp', { ctrlKey: true, altKey: true });
        await settle();
        const ascending = items();
        key(grid(mounted.element), 'ArrowDown', { ctrlKey: true, altKey: true });
        await settle();
        const descending = items();
        key(grid(mounted.element), 'f', { ctrlKey: true, altKey: true });
        await settle();

        // Assert
        expect(ascending).toEqual(['apple', 'fig', 'pear']);
        expect(descending).toEqual(['pear', 'fig', 'apple']);
        expect([mounted.store.get('$.app.sheets.s1.frozenRows'), mounted.store.get('$.app.sheets.s1.frozenColumns')]).toEqual([1, 0]);
    });

    it('should hide the rows a filter criterion fails, skip them with the arrows and show them again when cleared', async () => {
        // Arrange
        const mounted = mountComponent('sheet', book({
            columnCount: 2,
            rowCount: 6,
            cells: { A1: { input: 'Item' }, B1: { input: 'Cost' }, A2: { input: 'rent' }, B2: { input: '1200' }, A3: { input: 'food' }, B3: { input: '300' }, A4: { input: 'car' }, B4: { input: '700' } }
        }));
        await settle();
        press(cellAt(mounted.element, 1, 1));

        // Act
        commandsOf(mounted.element)['filter']!('>500');
        await settle();
        const row = (index: number): HTMLElement => cellAt(mounted.element, 0, index).parentElement as HTMLElement;
        const hidden = [1, 2, 3].map((index) => row(index).hasAttribute('data-filtered'));
        key(grid(mounted.element), 'ArrowDown');
        const below = mounted.store.get('$.app.active');
        commandsOf(mounted.element)['clearFilter']!();
        await settle();
        press(cellAt(mounted.element, 0, 2));
        commandsOf(mounted.element)['filter']!();
        await settle();
        const byValue = [1, 2, 3].map((index) => row(index).hasAttribute('data-filtered'));
        commandsOf(mounted.element)['clearFilter']!();
        await settle();

        // Assert
        expect(byValue).toEqual([true, false, true]);
        expect(hidden).toEqual([false, true, false]);
        expect(below).toBe('B4');
        expect(mounted.store.get('$.app.filteredRows')).toBe(0);
        expect(row(2).hasAttribute('data-filtered')).toBe(false);
        expect(json(mounted.store.get('$.app.sheets.s1.filter'))).toEqual({});
    });

    it('should keep frozen rows and columns in view while the sheet scrolls', async () => {
        // Arrange
        const mounted = mountComponent('sheet', book({ columnCount: 20, rowCount: 80, cells: { A1: { input: 'Head' } } }));
        mounted.element.setAttribute('style', 'display: block; block-size: 200px; inline-size: 320px');
        await settle();
        press(cellAt(mounted.element, 1, 1));

        // Act
        commandsOf(mounted.element)['freeze']!();
        await settle();
        const sheet = grid(mounted.element);
        sheet.scrollTop = 600;
        sheet.scrollLeft = 600;
        await settle();
        const sheetBox = sheet.getBoundingClientRect();
        const frozen = cellAt(mounted.element, 0, 0).getBoundingClientRect();
        const loose = cellAt(mounted.element, 1, 1).getBoundingClientRect();

        // Assert
        expect(mounted.store.get('$.app.sheets.s1.frozenRows')).toBe(1);
        expect(mounted.store.get('$.app.sheets.s1.frozenColumns')).toBe(1);
        expect(frozen.top).toBeGreaterThan(sheetBox.top);
        expect(frozen.top).toBeLessThan(sheetBox.top + 80);
        expect(frozen.left).toBeGreaterThan(sheetBox.left);
        expect(frozen.left).toBeLessThan(sheetBox.left + 120);
        expect(loose.bottom).toBeLessThan(sheetBox.top);
    });

    it('should import CSV at the active cell, keeping formulas as text, and export CSV and a workbook', async () => {
        // Arrange
        const mounted = mountComponent('sheet', book({ columnCount: 2, rowCount: 2, _exportName: 'Budget' }));
        await settle();
        const blobs: Blob[] = [];
        const create = URL.createObjectURL;
        URL.createObjectURL = (blob: Blob | MediaSource) => {
            blobs.push(blob as Blob);
            return create.call(URL, blob);
        };
        const exported: unknown[] = [];
        mounted.element.addEventListener('exported', (event) => exported.push((event as CustomEvent).detail));
        const imported = new Promise<unknown>((resolve) => mounted.element.addEventListener('imported', (event) => resolve((event as CustomEvent).detail)));

        // Act
        commandsOf(mounted.element)['import']!('item,cost,note\r\n"Smith, J",12.5,=1+1\r\nLee,3,');
        const detail = await imported;
        await settle();
        commandsOf(mounted.element)['export']!('csv');
        commandsOf(mounted.element)['export']!();
        URL.createObjectURL = create;
        const csv = await blobs[0]!.text();
        const workbook = new Uint8Array(await blobs[1]!.arrayBuffer()).slice(0, 2);

        // Assert
        expect(detail).toEqual({ ok: true, rows: 3, columns: 3 });
        expect(mounted.store.get('$.app.sheets.s1.rowCount')).toBe(3);
        expect(mounted.store.get('$.app.sheets.s1.columnCount')).toBe(3);
        expect(mounted.store.get('$.app.sheets.s1.cells.A2.input')).toBe('Smith, J');
        expect(mounted.store.get('$.app.sheets.s1.cells.C2.input')).toBe("'=1+1");
        expect(csv.replace(/^\uFEFF/, '')).toBe('item,cost,note\r\n"Smith, J",12.5,\'=1+1\r\nLee,3,\r\n');
        expect(exported).toEqual([{ ok: true, name: 'Budget.csv', format: 'csv' }, { ok: true, name: 'Budget.xlsx', format: 'workbook' }]);
        expect(Array.from(workbook)).toEqual([0x50, 0x4b]);
    });

    it('should highlight the selection by a test, a colour scale and a bar, move the format on an insert, and clear and undo it', async () => {
        // Arrange
        const mounted = mountComponent('sheet', book(budget));
        await settle();
        const commands = commandsOf(mounted.element);

        // Act
        commands['select']!('B1:B3');
        commands['highlight']!({ test: 'greater', value: 1000, style: { bold: true, fill: 'success' } });
        await settle();
        const passed = { fill: cellAt(mounted.element, 1, 0).dataset['fill'], bold: cellAt(mounted.element, 1, 0).hasAttribute('data-bold'), other: cellAt(mounted.element, 1, 1).dataset['fill'] };
        commands['highlight']!({ scale: ['success', 'danger'] });
        commands['select']!('A1');
        commands['highlight']!({ bar: 'accent' });
        commands['select']!('B1:B2');
        commands['highlight']!({ bar: 'info' });
        await settle();
        const scaled = { from: cellAt(mounted.element, 1, 1).dataset['scaleFrom'], at: cellAt(mounted.element, 1, 1).style.getPropertyValue('--sheet-scale-at'), bar: cellAt(mounted.element, 1, 0).style.getPropertyValue('--sheet-bar') };
        const keys = Object.keys(json(mounted.store.get('$.app.sheets.s1.conditionalFormats')) as object);
        commands['select']!('1:1');
        commands['insertRows']!();
        await settle();
        const moved = mounted.store.get('$.app.sheets.s1.conditionalFormats.f1.range');
        commands['select']!('B4');
        commands['clearHighlights']!();
        await settle();
        const cleared = json(mounted.store.get('$.app.sheets.s1.conditionalFormats'));
        commands['undoEdit']!();
        await settle();
        const restored = Object.keys(json(mounted.store.get('$.app.sheets.s1.conditionalFormats')) as object).length;

        // Assert
        expect(passed).toEqual({ fill: 'success', bold: true, other: undefined });
        expect(scaled).toEqual({ from: 'success', at: '0%', bar: '100%' });
        expect(keys).toEqual(['f4', 'f3', 'f2', 'f1']);
        expect(moved).toBe('B2:B4');
        expect(cleared).toEqual({ f4: { range: 'B2:B3', kind: 'bar', color: 'info' }, f3: { range: 'A2', kind: 'bar', color: 'accent' } });
        expect(restored).toBe(4);
    });

    it('should offer a range of another sheet as chart records, series and x, and follow its values', async () => {
        // Arrange
        const mounted = mountComponent('sheet', {
            ...book(budget),
            dataRange: "'Q1 plan'!A1:C3",
            sheets: {
                s1: { name: 'Sheet1', cells: {} },
                s2: { name: 'Q1 plan', cells: { A1: { input: 'Month' }, B1: { input: 'Plan' }, C1: { input: 'Spent' }, A2: { input: 'Jan' }, B2: { input: '100' }, C2: { input: '=B2 * 2' }, A3: { input: 'Feb' }, B3: { input: 'x' }, C3: { input: '=1 / 0' } } }
            }
        });
        await settle();

        // Act
        const first = { records: json(mounted.store.get('$.app.rangeRecords')), series: json(mounted.store.get('$.app.rangeSeries')), x: mounted.store.get('$.app.rangeX') };
        mounted.store.set('$.app.sheets.s2.cells.B2.input', '150');
        await settle();
        const changed = json(mounted.store.get('$.app.rangeRecords.0'));

        // Assert
        expect(first).toEqual({
            records: [{ A: 'Jan', B: 100, C: 200 }, { A: 'Feb', B: null, C: null }],
            series: { B: { field: 'B', _label: 'Plan' }, C: { field: 'C', _label: 'Spent' } },
            x: 'A'
        });
        expect(changed).toEqual({ A: 'Jan', B: 150, C: 300 });
    });

    it('should show a dataset as rows, write edits to its records, keep each row with its record and undo a deleted record', async () => {
        // Arrange
        const mounted = mountComponent('sheet', {
            sources: { '<-orders': '$.data.orders' },
            sheets: {
                s1: {
                    name: 'Orders',
                    columnCount: 4,
                    rowCount: 8,
                    source: { records: 'orders', columns: { A: 'customer', B: 'amount' } },
                    cells: { C2: { input: '=B2 * 2' }, C3: { input: '=B3 * 2' }, A5: { input: 'Total' }, B5: { input: '=SUM(B2:B3)' } }
                }
            }
        }, { data: { orders: { o1: { customer: 'Ann', amount: 10 }, o2: { customer: 'Bo', amount: 20 } } } });
        await settle();
        const commands = commandsOf(mounted.element);
        const values = (...addresses: string[]): unknown[] => addresses.map((address) => json(mounted.store.get(`$.app.values.${address}`)));

        // Act
        const shown = { values: values('A1', 'A2', 'B3', 'C2', 'B5'), keys: json(mounted.store.get('$.app.sheets.s1.recordKeys')) };
        commands['select']!('B2');
        mounted.store.set('$.app.input', '15');
        commands['enter']!();
        commands['select']!('B3');
        mounted.store.set('$.app.input', '=1');
        commands['enter']!();
        await settle();
        const edited = { amount: mounted.store.get('$.data.orders.o1.amount'), refused: mounted.store.get('$.data.orders.o2.amount'), values: values('C2', 'B5') };
        mounted.store.set('$.data.orders.o3', { customer: 'Cy', amount: 5 });
        await settle();
        const added = { values: values('A4', 'C4', 'B6'), total: mounted.store.get('$.app.sheets.s1.cells.B6.input') };
        mounted.store.delete('$.data.orders.o1');
        await settle();
        const removed = { values: values('A2', 'C2', 'B5'), total: mounted.store.get('$.app.sheets.s1.cells.B5.input'), keys: json(mounted.store.get('$.app.sheets.s1.recordKeys')) };
        commands['select']!('A4');
        mounted.store.set('$.app.input', 'Di');
        commands['enter']!();
        await settle();
        const typed = json(mounted.store.get('$.data.orders.r1'));
        commands['select']!('2:2');
        commands['deleteRows']!();
        await settle();
        const deleted = { o2: mounted.store.get('$.data.orders.o2'), first: values('A2') };
        commands['undoEdit']!();
        await settle();
        const restored = { o2: json(mounted.store.get('$.data.orders.o2')), first: values('A2', 'C2') };

        // Assert
        expect(shown).toEqual({ values: ['customer', 'Ann', 20, 20, 30], keys: ['o1', 'o2'] });
        expect(edited).toEqual({ amount: 15, refused: 20, values: [30, 35] });
        expect(added).toEqual({ values: ['Cy', 10, 40], total: '=SUM(B2:B4)' });
        expect(removed).toEqual({ values: ['Bo', 40, 25], total: '=SUM(B2:B3)', keys: ['o2', 'o3'] });
        expect(typed).toEqual({ customer: 'Di' });
        expect(deleted).toEqual({ o2: undefined, first: ['Cy'] });
        expect(restored).toEqual({ o2: { customer: 'Bo', amount: 20 }, first: ['Bo', 40] });
    });

    it('should follow what the person may write: lock fields they may not write, protect ranges, and take no edit without the workbook', async () => {
        // Arrange
        const mounted = mountComponent('sheet', {
            '<-sheets': '$.data.workbooks.book.sheets',
            sources: { '<-orders': '$.data.orders' }
        }, {
            data: {
                workbooks: { book: { sheets: { s1: { name: 'Orders', columnCount: 4, rowCount: 8, source: { records: 'orders', columns: { A: 'customer', B: 'amount' } }, cells: { D1: { input: 'note' } } } } } },
                orders: { o1: { customer: 'Ann', amount: 10 } }
            }
        });
        mounted.store.set('$.runtime.access', { write: ['$.data.workbooks.book', '$.data.orders.*.customer'] });
        await settle();
        const commands = commandsOf(mounted.element);
        const type = (address: string, input: string): void => {
            commands['select']!(address);
            mounted.store.set('$.app.input', input);
            commands['enter']!();
        };

        // Act
        type('A2', 'Bea');
        type('B2', '99');
        await settle();
        const fields = { customer: mounted.store.get('$.data.orders.o1.customer'), amount: mounted.store.get('$.data.orders.o1.amount'), canEdit: mounted.store.get('$.app.canEdit') };
        commands['select']!('B2');
        await settle();
        const marked = { locked: mounted.store.get('$.app.locked'), amount: cellAt(mounted.element, 1, 1).hasAttribute('data-locked'), customer: cellAt(mounted.element, 0, 1).hasAttribute('data-locked') };
        commands['select']!('D1:D2');
        commands['protect']!();
        type('D1', 'changed');
        await settle();
        const protectedNote = { input: mounted.store.get('$.data.workbooks.book.sheets.s1.cells.D1.input'), ranges: json(mounted.store.get('$.data.workbooks.book.sheets.s1.protectedRanges')) };
        commands['select']!('1:1');
        commands['insertRows']!();
        await settle();
        const moved = json(mounted.store.get('$.data.workbooks.book.sheets.s1.protectedRanges'));
        commands['select']!('E3');
        commands['unprotect']!('all');
        type('D2', 'free');
        await settle();
        const unprotected = mounted.store.get('$.data.workbooks.book.sheets.s1.cells.D2.input');
        mounted.store.set('$.runtime.access', { write: [] });
        await settle();
        type('D3', 'refused');
        await settle();
        const reader = { canEdit: mounted.store.get('$.app.canEdit'), input: mounted.store.get('$.data.workbooks.book.sheets.s1.cells.D3'), readonly: grid(mounted.element).getAttribute('aria-readonly') };

        // Assert
        expect(fields).toEqual({ customer: 'Bea', amount: 10, canEdit: true });
        expect(marked).toEqual({ locked: true, amount: true, customer: false });
        expect(protectedNote).toEqual({ input: 'note', ranges: { p1: { range: 'D1:D2' } } });
        expect(moved).toEqual({ p1: { range: 'D2:D3' } });
        expect(unprotected).toBe('free');
        expect(reader).toEqual({ canEdit: false, input: undefined, readonly: 'true' });
    });

    it('should add, show, rename and delete sheets, read another sheet in a formula, rewrite references on a rename and undo a new sheet', async () => {
        // Arrange
        const mounted = mountComponent('sheet', book(budget));
        await settle();
        const commands = commandsOf(mounted.element);

        // Act
        commands['addSheet']!();
        await settle();
        const added = { active: mounted.store.get('$.app.activeSheet'), tabs: json(mounted.store.get('$.app.sheetTabs')), name: mounted.store.get('$.app.sheetName') };
        mounted.store.set('$.app.input', '=Sheet1!B3 * 2');
        commands['enter']!();
        await settle();
        const across = json(mounted.store.get('$.app.values.A1'));
        commands['showSheet']!('s1');
        await settle();
        mounted.store.set('$.app.sheetName', 'Budget');
        await settle();
        const renamed = mounted.store.get('$.app.sheets.s2.cells.A1.input');
        mounted.store.set('$.app.sheetName', 'Sheet2');
        await settle();
        const refused = mounted.store.get('$.app.sheets.s1.name');
        mounted.store.set('$.app.shownSheet', 's2');
        await settle();
        const shown = mounted.store.get('$.app.activeSheet');
        commands['showSheet']!('Budget');
        commands['deleteSheet']!();
        await settle();
        const deleted = { sheets: Object.keys(json(mounted.store.get('$.app.sheets')) as object), formula: mounted.store.get('$.app.sheets.s2.cells.A1.input') };
        commands['undoEdit']!();
        await settle();
        const restored = Object.keys(json(mounted.store.get('$.app.sheets')) as object);

        // Assert
        expect(added).toEqual({ active: 's2', tabs: { s1: { _label: 'Sheet1' }, s2: { _label: 'Sheet2' } }, name: 'Sheet2' });
        expect(across).toBe(3301);
        expect(renamed).toBe('=Budget!B3 * 2');
        expect(refused).toBe('Budget');
        expect(shown).toBe('s2');
        expect(deleted).toEqual({ sheets: ['s2'], formula: '=#REF! * 2' });
        expect(restored.sort()).toEqual(['s1', 's2']);
        expect(mounted.store.get('$.app.sheets.s2.cells.A1.input')).toBe('=Budget!B3 * 2');
    });
});
