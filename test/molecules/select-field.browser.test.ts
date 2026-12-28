import { report } from '@punyts/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountComponent } from '../harness/mountComponent.js';

const control = (element: Element): HTMLSelectElement => element.shadowRoot?.querySelector('select') as HTMLSelectElement;
const labels = (element: Element): string[] => Array.from(control(element).options).map((option) => option.text);
const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

interface CommandElement extends Element {
    commands: { validate(): void; reset(): void; focus(): void; clear(): void };
}

const commands = (element: Element): CommandElement['commands'] => (element as CommandElement).commands;
const statuses = [
    { value: 'open', label: 'Open' },
    { value: 'done', label: 'Done' }
];
const choose = (select: HTMLSelectElement, ...values: string[]): void => {
    for (const option of Array.from(select.options)) option.selected = values.includes(option.value);
    select.dispatchEvent(new Event('change', { bubbles: true }));
};

describe('selectField in Chromium', () => {
    afterEach(() => {
        mountComponent.unmountAll();
    });

    it('should draw its chevron as a thin v, on the base surface, sunken when soft, clear when ghost, and round its corners as a pill', () => {
        // Arrange
        const node = { _label: 'Size', options: { phone: { _label: 'Phone' } }, value: 'phone' };
        const look = (props: Record<string, unknown>) => {
            const control = mountComponent('selectField', { ...node, ...props }).element.shadowRoot?.querySelector('select') as HTMLSelectElement;
            const style = getComputedStyle(control);
            const box = control.parentElement as Element;
            return { chevron: getComputedStyle(box, '::after').content === '""' && getComputedStyle(box, '::after').rotate === '45deg', color: style.backgroundColor, radius: parseFloat(style.borderTopLeftRadius) };
        };

        // Act
        const outline = look({});
        const soft = look({ variant: 'soft' });
        const ghost = look({ variant: 'ghost', corners: 'pill' });

        // Assert
        expect([outline.chevron, soft.chevron, ghost.chevron]).toEqual([true, true, true]);
        expect(soft.color).not.toBe(outline.color);
        expect(ghost.color).toBe('rgba(0, 0, 0, 0)');
        expect(ghost.radius).toBeGreaterThan(100);
    });

    it('should be as tall as its control with no help or error, and keep the label gap above the box and above a help', () => {
        // Arrange
        const node = { _label: 'Size', size: 'sm', options: { phone: { _label: 'Phone' } }, value: 'phone' };
        const rect = (element: Element, selector: string): DOMRect => (element.shadowRoot?.querySelector(selector) as Element).getBoundingClientRect();

        // Act
        const bare = mountComponent('selectField', { ...node, titlePosition: 'hidden' }).element;
        const helped = mountComponent('selectField', { ...node, titlePosition: 'hidden', _help: 'The frame size' }).element;
        const titled = mountComponent('selectField', node).element;

        // Assert: a field with no message lines up with a button of its size; the spaces are there only for what shows
        expect(bare.getBoundingClientRect().height).toBeCloseTo(rect(bare, 'select').height, 1);
        expect(rect(bare, 'select').height).toBeCloseTo(32, 1);
        expect(rect(helped, '.help').top - rect(helped, 'select').bottom).toBeGreaterThan(0);
        expect(rect(titled, 'select').top - rect(titled, '.label').bottom).toBeGreaterThan(0);
    });

    it('should end a label wider than the field in an ellipsis', () => {
        // Act
        const select = control(mountComponent('selectField', { _label: 'Model', titlePosition: 'hidden', width: '8ch', options: { haiku: { _label: 'Haiku 5.5 · fastest, lowest cost' } }, value: 'haiku' }).element);

        // Assert
        expect(getComputedStyle(select).textOverflow).toBe('ellipsis');
    });

    it('should list $.data.statuses, select the linked value and write the choice back', async () => {
        // Arrange
        const mounted = mountComponent('selectField', { _label: 'Status', '<-options': '$.data.statuses', '<-value': '$.data.current' }, { data: { statuses, current: 'done' } });
        mounted.store.set('$.data.statuses', statuses);
        mounted.store.set('$.data.current', 'done');
        await flush();
        const before = control(mounted.element).value;

        // Act
        choose(control(mounted.element), 'open');

        // Assert
        expect(labels(mounted.element)).toEqual(['Open', 'Done']);
        expect(before).toBe('done');
        expect(mounted.store.get('$.data.current')).toBe('open');
        expect(mounted.element.shadowRoot?.querySelector('label')?.textContent).toBe('Status');
    });

    it('should show an option added to the data', async () => {
        // Arrange
        const mounted = mountComponent('selectField', { '<-options': '$.data.statuses' }, { data: { statuses } });
        mounted.store.set('$.data.statuses', statuses);
        await flush();

        // Act
        mounted.store.set('$.data.statuses', [...statuses, { value: 'late', label: 'Late' }]);
        await flush();

        // Assert
        expect(labels(mounted.element)).toEqual(['Open', 'Done', 'Late']);
    });

    it('should show the new labels of options replaced by others with the same values', async () => {
        // Arrange
        const mounted = mountComponent('selectField', { '<-options': '$.data.choices' }, { data: { choices: [] } });
        mounted.store.set('$.data.choices', [{ value: '', label: 'Choose…' }, { value: 'o1', label: 'Only if' }]);
        await flush();

        // Act
        mounted.store.set('$.data.choices', [{ value: '', label: 'Choose…' }, { value: 'o1', label: 'addToCart' }]);
        await flush();

        // Assert
        expect(labels(mounted.element)).toEqual(['Choose…', 'addToCart']);
    });

    it('should show a linked map replaced by one with other keys and report no error', async () => {
        // Arrange
        const errors = vi.spyOn(report, 'error').mockImplementation(() => undefined);
        const mounted = mountComponent('selectField', { '<-options': '$.data.sizes', '<-value': '$.data.size' }, { data: { sizes: {}, size: '' } });
        mounted.store.set('$.data.sizes', { s1440x900: { _label: '1440 × 900' }, s1280x800: { _label: '1280 × 800' } });
        mounted.store.set('$.data.size', 's1440x900');
        await flush();

        // Act
        mounted.store.set('$.data.sizes', { s390x844: { _label: '390 × 844' } });
        mounted.store.set('$.data.size', 's390x844');
        await flush();

        // Assert
        expect(labels(mounted.element)).toEqual(['390 × 844']);
        expect(control(mounted.element).value).toBe('s390x844');
        expect(errors).not.toHaveBeenCalled();
        errors.mockRestore();
    });

    it('should translate a static map into German and leave data labels alone', async () => {
        // Arrange
        const locales = { de: { options: { open: { _label: 'Offen' }, done: { _label: 'Erledigt' } } } };
        const fixed = mountComponent('selectField', { options: { open: { _label: 'Open' }, done: { _label: 'Done' } } }, { locales });
        const linked = mountComponent('selectField', { '<-options': '$.data.statuses' }, { data: { statuses }, locales: { de: {} } });
        linked.store.set('$.data.statuses', statuses);

        // Act
        fixed.setLocale('de');
        linked.setLocale('de');
        await flush();

        // Assert
        expect(labels(fixed.element)).toEqual(['Offen', 'Erledigt']);
        expect(labels(linked.element)).toEqual(['Open', 'Done']);
        expect(fixed.element.shadowRoot?.querySelector('label')?.textContent).toBe('Beschriftung');
    });

    it('should honour optionValue, optionLabel and multiple', async () => {
        // Arrange
        const rows = [{ id: 1, name: 'One' }, { id: 2, name: 'Two' }, { id: 3, name: 'Three' }];
        const mounted = mountComponent('selectField', { multiple: true, optionValue: 'id', optionLabel: 'name', '<-options': '$.data.rows', '<-value': '$.data.picked' }, { data: { rows, picked: [2] } });
        mounted.store.set('$.data.rows', rows);
        mounted.store.set('$.data.picked', [2]);
        await flush();
        const before = Array.from(control(mounted.element).selectedOptions).map((option) => option.text);

        // Act
        choose(control(mounted.element), '1', '3');

        // Assert
        expect(before).toEqual(['Two']);
        expect(mounted.store.get('$.data.picked')).toEqual([1, 3]);
    });

    it('should set error to required when nothing is selected, and clear it once something is', async () => {
        // Arrange
        const mounted = mountComponent('selectField', { required: true, options: { a: { _label: 'A' } }, value: '' });
        await flush();

        // Act
        commands(mounted.element).validate();
        const failed = mounted.store.get('$.app.error');
        const message = mounted.element.shadowRoot?.querySelector('.error')?.textContent;
        choose(control(mounted.element), 'a');
        commands(mounted.element).validate();

        // Assert
        expect(failed).toBe('required');
        expect(message).toBe('This field is required');
        expect(mounted.store.get('$.app.error')).toBe('');
    });

    it('should fail required for an empty multiple selection', async () => {
        // Arrange
        const mounted = mountComponent('selectField', { required: true, multiple: true, options: { a: { _label: 'A' } }, value: [] });
        await flush();

        // Act
        commands(mounted.element).validate();

        // Assert
        expect(mounted.store.get('$.app.error')).toBe('required');
    });

    it('should restore the baseline with reset, empty with clear and mark dirty', async () => {
        // Arrange
        const mounted = mountComponent('selectField', { options: { a: { _label: 'A' }, b: { _label: 'B' } }, value: 'a' });
        await flush();
        choose(control(mounted.element), 'b');
        const dirty = mounted.store.get('$.app.dirty');

        // Act
        commands(mounted.element).reset();
        await flush();
        const reset = control(mounted.element).value;
        commands(mounted.element).clear();
        await flush();

        // Assert
        expect(dirty).toBe(true);
        expect(reset).toBe('a');
        expect(mounted.store.get('$.app.value')).toBe('');
        expect(control(mounted.element).selectedIndex).toBe(-1);
    });

    it('should raise change with the value, and disable the select from disabled', async () => {
        // Arrange
        const mounted = mountComponent('selectField', { options: { a: { _label: 'A' } } });
        const seen: unknown[] = [];
        mounted.element.addEventListener('change', (event) => seen.push((event as CustomEvent).detail));
        await flush();

        // Act
        choose(control(mounted.element), 'a');
        mounted.store.set('$.app.disabled', true);

        // Assert
        expect(seen).toEqual([{ value: 'a' }]);
        expect(control(mounted.element).disabled).toBe(true);
    });

    it('should move focus to the select with the focus command', async () => {
        // Arrange
        const mounted = mountComponent('selectField', { options: { a: { _label: 'A' } } });
        await flush();

        // Act
        commands(mounted.element).focus();

        // Assert
        expect(mounted.element.shadowRoot?.activeElement).toBe(control(mounted.element));
    });
});

describe('selectField looks in Chromium', () => {
    afterEach(() => {
        mountComponent.unmountAll();
    });

    it('should mark a chosen option with a bar with selectedMark bar', async () => {
        // Arrange
        const native = mountComponent('selectField', { '<-options': '$.data.statuses', multiple: true, value: ['done'] }, { data: { statuses } });
        const barred = mountComponent('selectField', { '<-options': '$.data.statuses', multiple: true, value: ['done'], selectedMark: 'bar' }, { data: { statuses } });
        native.store.set('$.data.statuses', statuses);
        barred.store.set('$.data.statuses', statuses);
        await flush();

        // Act
        const chosen = (element: Element): HTMLOptionElement => control(element).options[1];

        // Assert
        expect(chosen(barred.element).selected).toBe(true);
        expect(getComputedStyle(chosen(barred.element)).boxShadow).not.toBe(getComputedStyle(chosen(native.element)).boxShadow);
    });
});
