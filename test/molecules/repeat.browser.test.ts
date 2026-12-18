import { afterEach, describe, expect, it } from 'vitest';
import { mountComponent } from '../harness/mountComponent.js';

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
const items = (element: Element): HTMLElement[] => Array.from(element.shadowRoot?.querySelectorAll<HTMLElement>('.item') ?? []);
/** The text each drawn row shows, read through the row's text component */
const texts = (element: Element): string[] =>
    items(element).map((item) => item.querySelector('ui-text')?.shadowRoot?.textContent?.trim() ?? '');

const row = { component: 'text', '<-_text': '$row.name' };
const people = {
    p1: { name: 'Ada' },
    p2: { name: 'Grace' }
};

describe('repeat in Chromium', () => {
    afterEach(() => {
        mountComponent.unmountAll();
    });

    it('should draw the row once per record, in the records\' order', async () => {
        // Arrange
        const mounted = mountComponent('repeat', { '<-items': '$.data.people', row }, { data: { people } });

        // Act
        await flush();

        // Assert
        expect(texts(mounted.element)).toEqual(['Ada', 'Grace']);
    });

    it('should follow a record\'s field as it changes', async () => {
        // Arrange
        const mounted = mountComponent('repeat', { '<-items': '$.data.people', row }, { data: { people } });
        await flush();

        // Act
        mounted.store.set('$.data.people.p2.name', 'Grace Hopper');
        await flush();

        // Assert
        expect(texts(mounted.element)).toEqual(['Ada', 'Grace Hopper']);
    });

    it('should draw a record that arrives and drop one that leaves', async () => {
        // Arrange
        const mounted = mountComponent('repeat', { '<-items': '$.data.people', row }, { data: { people } });
        await flush();

        // Act
        mounted.store.set('$.data.people', { p2: { name: 'Grace' }, p3: { name: 'Hedy' } });
        await flush();

        // Assert
        expect(texts(mounted.element)).toEqual(['Grace', 'Hedy']);
    });

    it('should draw the positions of a list', async () => {
        // Arrange
        const mounted = mountComponent('repeat', { '<-items': '$.data.list', row }, { data: { list: [{ name: 'One' }, { name: 'Two' }] } });

        // Act
        await flush();

        // Assert
        expect(texts(mounted.element)).toEqual(['One', 'Two']);
    });

    it('should lay the rows across when direction is row', async () => {
        // Arrange
        const mounted = mountComponent('repeat', { '<-items': '$.data.people', row, direction: 'row' }, { data: { people } });

        // Act
        await flush();
        const [first, second] = items(mounted.element).map((item) => item.getBoundingClientRect());

        // Assert
        expect(second.top).toBe(first.top);
        expect(second.left).toBeGreaterThan(first.left);
    });
});
