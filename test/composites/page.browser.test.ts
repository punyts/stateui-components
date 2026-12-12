import { afterEach, describe, expect, it } from 'vitest';
import { mountComponent } from '../harness/mountComponent.js';

const part = (element: Element, selector: string): HTMLElement => element.shadowRoot?.querySelector<HTMLElement>(selector) as HTMLElement;
const frame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

describe('page in Chromium', () => {
    afterEach(() => {
        mountComponent.unmountAll();
    });

    it('should keep letter proportions and size its text as a share of its width', () => {
        // Arrange
        const mounted = mountComponent('page', { children: { body: { component: 'text', _text: 'Text' } } });
        (mounted.element as HTMLElement).style.inlineSize = '600px';
        const box = part(mounted.element, '.page');

        // Act
        const small = parseFloat(getComputedStyle(box).fontSize);
        (mounted.element as HTMLElement).style.inlineSize = '900px';
        const large = parseFloat(getComputedStyle(box).fontSize);

        // Assert
        expect(box.getBoundingClientRect().height / box.getBoundingClientRect().width).toBeCloseTo(11 / 8.5, 1);
        expect(large / small).toBeCloseTo(1.5, 1);
    });

    it('should show its header, footer and a watermark that takes no presses', () => {
        // Arrange
        const mounted = mountComponent('page', {
            header: { component: 'text', _text: 'Report' },
            footer: { component: 'text', _text: 'Page' },
            watermark: { component: 'text', textRole: 'display', _text: 'DRAFT' }
        });

        // Act
        const watermark = part(mounted.element, '.watermark');

        // Assert
        expect(part(mounted.element, '.header')).not.toBeNull();
        expect(part(mounted.element, '.footer')).not.toBeNull();
        expect(getComputedStyle(watermark).pointerEvents).toBe('none');
    });

    it('should mark itself overflowing when its text is taller than its paper', async () => {
        // Arrange
        const long = Object.fromEntries(Array.from({ length: 80 }, (_, index) => [`p${index}`, { component: 'text', element: 'p', _text: 'A paragraph of text on the page that fills a line or two.' }]));
        const mounted = mountComponent('page', { layout: { type: 'flow' }, children: long });
        (mounted.element as HTMLElement).style.inlineSize = '600px';

        // Act
        await frame();
        await frame();

        // Assert
        expect(mounted.store.get('$.app.overflowing')).toBe(true);
        expect(part(mounted.element, '.page').hasAttribute('data-overflowing')).toBe(true);
    });

    it('should drop its paper and reflow below a width of 30rem', () => {
        // Arrange
        const mounted = mountComponent('page', { children: { body: { component: 'text', _text: 'Text' } } });

        // Act
        (mounted.element as HTMLElement).style.inlineSize = '320px';

        // Assert
        expect(getComputedStyle(part(mounted.element, '.paper')).display).toBe('none');
        expect(part(mounted.element, '.page').getBoundingClientRect().height).toBeLessThan(320);
    });
});
