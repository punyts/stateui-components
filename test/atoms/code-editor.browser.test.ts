import { userEvent } from 'vitest/browser';
import { afterEach, describe, expect, it } from 'vitest';
import { mountComponent } from '../harness/mountComponent.js';

type Commanded = Element & { commands: Record<string, () => void> };

const part = <T extends Element>(element: Element, selector: string): T | null => element.shadowRoot?.querySelector<T>(selector) ?? null;
const all = (element: Element, selector: string): HTMLElement[] => Array.from(element.shadowRoot?.querySelectorAll<HTMLElement>(selector) ?? []);
const control = (element: Element): HTMLTextAreaElement => part<HTMLTextAreaElement>(element, 'textarea') as HTMLTextAreaElement;
const flush = async (): Promise<void> => {
    for (let index = 0; index < 4; index++) await new Promise<void>((resolve) => queueMicrotask(resolve));
};
const record = (element: Element, name: string): unknown[] => {
    const details: unknown[] = [];
    element.addEventListener(name, (event) => details.push((event as CustomEvent).detail));
    return details;
};

const JSON_TEXT = '{\n    "root": {\n        "component": "panel",\n        "count": 2\n    }\n}';

describe('codeEditor in Chromium', () => {
    afterEach(() => {
        mountComponent.unmountAll();
    });

    it('should show the text highlighted line by line, numbered, under a text area that holds it', () => {
        // Arrange and Act
        const mounted = mountComponent('codeEditor', { value: JSON_TEXT });
        const lines = all(mounted.element, '.shown .line');

        // Assert
        expect(control(mounted.element).value).toBe(JSON_TEXT);
        expect(control(mounted.element).getAttribute('aria-label')).toBe('Code');
        expect(lines).toHaveLength(6);
        expect(lines.map((line) => line.textContent).join('\n')).toBe(JSON_TEXT);
        expect(all(mounted.element, '.number').map((number) => number.textContent)).toEqual(['1', '2', '3', '4', '5', '6']);
        expect(lines[2]?.querySelector('[data-kind="key"]')?.textContent).toBe('"component"');
        expect(lines[2]?.querySelector('[data-kind="string"]')?.textContent).toBe('"panel"');
        expect(lines[3]?.querySelector('[data-kind="number"]')?.textContent).toBe('2');
        expect(getComputedStyle(control(mounted.element)).color).toBe('rgba(0, 0, 0, 0)');
    });

    it('should write $.data through a <-value link as the person types, and say when the text is not JSON', async () => {
        // Arrange
        const mounted = mountComponent('codeEditor', { '<-value': '$.data.code' }, { data: { code: '' } });
        const inputs = record(mounted.element, 'input');

        // Act
        await userEvent.type(control(mounted.element), '{{ "a": ');
        await flush();

        // Assert
        expect(mounted.store.get('$.data.code')).toBe('{ "a": ');
        expect(inputs.at(-1)).toBe('{ "a": ');
        expect(part(mounted.element, '.status')?.textContent).toBe('This is not JSON yet');
    });

    it('should write the path of the value at the cursor and raise pathChange', async () => {
        // Arrange
        const mounted = mountComponent('codeEditor', { value: JSON_TEXT, '<-path': '$.data.path' }, { data: { path: '' } });
        const changes = record(mounted.element, 'pathChange');
        const area = control(mounted.element);

        // Act
        area.focus();
        area.setSelectionRange(JSON_TEXT.indexOf('panel'), JSON_TEXT.indexOf('panel'));
        area.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowRight' }));
        await flush();

        // Assert
        expect(mounted.store.get('$.data.path')).toBe('$.root.component');
        expect(changes.at(-1)).toEqual({ path: '$.root.component' });
    });

    it('should move the cursor to a path written from outside', async () => {
        // Arrange
        const mounted = mountComponent('codeEditor', { value: JSON_TEXT, '<-path': '$.data.path' }, { data: { path: '' } });
        await flush();

        // Act
        mounted.store.set('$.data.path', '$.root.count');
        await flush();

        // Assert
        expect(control(mounted.element).selectionStart).toBe(JSON_TEXT.indexOf('2'));
    });

    it('should mark the lines of problems by path or line and list them, a press going to the line', async () => {
        // Arrange
        const mounted = mountComponent('codeEditor', {
            value: JSON_TEXT,
            problems: { a: { path: '$.root.component', message: 'No such component' }, b: { line: 4, message: 'Too many' } }
        });
        await flush();

        // Act
        part<HTMLButtonElement>(mounted.element, '.problem')?.click();

        // Assert
        const marked = all(mounted.element, '.shown .line').map((line, index) => (line.hasAttribute('data-problem') ? index : -1)).filter((index) => index >= 0);
        expect(marked).toEqual([2, 3]);
        expect(all(mounted.element, '.problem').map((button) => button.textContent?.replace(/\s+/g, ' ').trim())).toEqual(['Line 3 No such component', 'Line 4 Too many']);
        expect(control(mounted.element).selectionStart).toBe(JSON_TEXT.indexOf('        "component"'));
    });

    it('should indent with Tab, keep the indent on Enter and raise save on Ctrl+S', async () => {
        // Arrange
        const mounted = mountComponent('codeEditor', { '<-value': '$.data.code' }, { data: { code: '' } });
        const saves = record(mounted.element, 'save');
        const area = control(mounted.element);

        // Act
        await userEvent.click(area);
        await userEvent.keyboard('{{{Enter}"a": 1');
        await userEvent.keyboard('{Control>}s{/Control}');

        // Assert
        expect(mounted.store.get('$.data.code')).toBe('{\n    "a": 1');
        expect(saves).toEqual([{ value: '{\n    "a": 1' }]);
    });

    it('should lay JSON out with four spaces in key order on format and leave text that is not JSON', async () => {
        // Arrange
        const mounted = mountComponent('codeEditor', { value: '{"b":1,"a":[true]}' });

        // Act
        (mounted.element as Commanded).commands['format']?.();
        await flush();
        const formatted = mounted.store.get('$.app.value');
        mounted.store.set('$.app.value', '{ nope');
        (mounted.element as Commanded).commands['format']?.();

        // Assert
        expect(formatted).toBe('{\n    "b": 1,\n    "a": [\n        true\n    ]\n}');
        expect(mounted.store.get('$.app.value')).toBe('{ nope');
    });

    it('should not let a read-only editor change its text', async () => {
        // Arrange
        const mounted = mountComponent('codeEditor', { value: '{}', readonly: true });

        // Act
        await userEvent.type(control(mounted.element), 'x');

        // Assert
        expect(control(mounted.element).readOnly).toBe(true);
        expect(mounted.store.get('$.app.value')).toBe('{}');
    });
});
