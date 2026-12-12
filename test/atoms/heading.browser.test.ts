import { afterEach, describe, expect, it } from 'vitest';
import { mountComponent } from '../harness/mountComponent.js';

describe('heading in Chromium', () => {
    afterEach(() => {
        mountComponent.unmountAll();
    });

    it('should write its level as h1 to h3 and show the number a document gives it', () => {
        // Arrange
        const mounted = mountComponent('heading', { level: 2, _text: 'Results' });

        // Act
        mounted.store.set('$.app.number', '1.2');
        const heading = mounted.element.shadowRoot?.querySelector('h2');

        // Assert
        expect(mounted.element.shadowRoot?.querySelector('h1')).toBeNull();
        expect(heading?.querySelector('.number')?.textContent).toBe('1.2');
        expect(heading?.textContent?.trim().endsWith('Results')).toBe(true);
    });
});
