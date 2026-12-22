import { afterEach, describe, expect, it } from 'vitest';
import { mountComponent } from '../harness/mountComponent.js';

const root = (element: Element): ShadowRoot => element.shadowRoot as ShadowRoot;
const box = (element: Element): DOMRect => element.getBoundingClientRect();
const frame = async (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
const ROOMS = [
    { id: 'r1', name: 'Lobby', floor: 1, code: 'inReview' },
    { id: 'r2', name: 'Lab', floor: 2, code: 'open' }
];

describe('layout found while authoring the pattern library, in Chromium', () => {
    afterEach(() => {
        mountComponent.unmountAll();
    });

    it('should fill the width with a form by default and keep a md form to a readable width', async () => {
        // Arrange
        const readable = mountComponent('form', { width: 'md', children: { name: { component: 'textField', _label: 'Name' } } });
        const full = mountComponent('form', { children: { name: { component: 'textField', _label: 'Name' } } });
        readable.host.style.inlineSize = '1240px';
        full.host.style.inlineSize = '1240px';

        // Act
        await frame();

        // Assert
        expect(box(readable.element).width).toBeLessThan(800);
        expect(box(full.element).width).toBeCloseTo(1240, 0);
    });

    it('should let the rows of a short list reach its right edge, with no scrollbar gutter', async () => {
        // Arrange
        const mounted = mountComponent('list', { items: ROOMS, row: { component: 'text', '<-_text': '$row.name' } });
        mounted.host.style.inlineSize = '600px';

        // Act
        await frame();
        const body = root(mounted.element).querySelector('ui-record-list') as Element;
        const slot = root(body).querySelector('.slot:not([hidden])') as HTMLElement;

        // Assert
        expect(box(slot).right).toBeCloseTo(box(mounted.element).right, 0);
    });

    it('should hide a hideBelow column at phone width', async () => {
        // Arrange
        const mounted = mountComponent('table', {
            items: ROOMS,
            columns: {
                name: { _title: 'Name', field: 'name' },
                code: { _title: 'Status', field: 'code', options: { inReview: { _label: 'In review' } } },
                floor: { _title: 'Floor', field: 'floor', hideBelow: 'sm' }
            }
        });
        mounted.host.style.inlineSize = '375px';

        // Act
        await frame();
        const heads = Array.from(root(mounted.element).querySelectorAll<HTMLElement>('.head-row:not(.filter-row) .head'));

        // Assert
        expect(heads.map((head) => getComputedStyle(head).display)).toEqual(['block', 'block', 'none']);
    });

    it('should let a short table reach its right edge at phone width, and keep no blank band under rows a where leaves', async () => {
        // Arrange
        const mounted = mountComponent('table', {
            items: ROOMS,
            where: { name: ROOMS[0]?.name ?? '' },
            columns: { name: { _title: 'Name', field: 'name' }, floor: { _title: 'Floor', field: 'floor' } }
        });
        mounted.host.style.inlineSize = '375px';

        // Act
        await frame();
        await frame();
        const table = root(mounted.element);
        const head = table.querySelector('.head-row') as HTMLElement;
        const body = table.querySelector('.body') as HTMLElement;
        const row = root(table.querySelector('ui-record-list') as Element).querySelector('.slot:not([hidden])') as HTMLElement;

        // Assert
        expect(box(head).right).toBeCloseTo(box(mounted.element).right, 0);
        expect(box(body).height).toBeLessThan(box(row).height * 2);
    });
});
