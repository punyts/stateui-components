import { afterEach, describe, expect, it } from 'vitest';
import { mountComponent } from '../harness/mountComponent.js';

const part = (element: Element, selector: string): HTMLElement => element.shadowRoot?.querySelector<HTMLElement>(selector) as HTMLElement;
const content = { component: 'icon', name: 'photo' };

describe('figure in Chromium', () => {
    afterEach(() => {
        mountComponent.unmountAll();
    });

    it('should float to its side with wrap square and sit inline by default', () => {
        // Arrange
        const square = mountComponent('figure', { content, wrap: 'square', side: 'start', width: '33%' });
        const inline = mountComponent('figure', { content });

        // Act
        const floated = getComputedStyle(square.element).float;

        // Assert
        expect(floated).toBe('inline-start');
        expect(getComputedStyle(inline.element).float).toBe('none');
    });

    it('should start its caption with its label and number, a table above its content', () => {
        // Arrange
        const mounted = mountComponent('figure', { content, label: 'table', _caption: 'Visits by month' });

        // Act
        mounted.store.set('$.app.number', '2');

        // Assert
        expect(part(mounted.element, '.tag').textContent?.trim()).toBe('Table 2');
        expect(getComputedStyle(part(mounted.element, '.caption')).order).toBe('-1');
    });

    it('should show no tag outside a document', () => {
        // Arrange
        const mounted = mountComponent('figure', { content, _caption: 'A picture' });

        // Act
        const tag = part(mounted.element, '.tag');

        // Assert
        expect(tag).toBeNull();
        expect(part(mounted.element, '.words').textContent?.trim()).toBe('A picture');
    });
});
