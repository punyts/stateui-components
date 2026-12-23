import { afterEach, describe, expect, it } from 'vitest';
import { mountComponent } from '../harness/mountComponent.js';

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
const frame = (element: Element): HTMLElement => element.shadowRoot!.querySelector<HTMLElement>('.frame')!;
const stage = (element: Element): HTMLElement | null => element.shadowRoot!.querySelector<HTMLElement>('.stage');

const button = { component: 'button', _title: 'Buy' };

describe('nodePreview in Chromium', () => {
    afterEach(() => {
        mountComponent.unmountAll();
    });

    it('should draw the node held in state inside an inert picture', async () => {
        // Arrange
        const mounted = mountComponent('nodePreview', { content: button });

        // Act
        await flush();

        // Assert
        expect(stage(mounted.element)?.querySelector('ui-button')).not.toBeNull();
        expect(frame(mounted.element).getAttribute('role')).toBe('img');
        expect(frame(mounted.element).hasAttribute('inert')).toBe(true);
        expect(frame(mounted.element).getAttribute('aria-label')).toBe('Preview');
    });

    it('should draw the node at its scale, as wide as the box at that scale', async () => {
        // Arrange
        const mounted = mountComponent('nodePreview', { content: button, scale: 0.25 });
        const host = mounted.element as HTMLElement;
        host.style.width = '200px';
        host.style.height = '100px';

        // Act
        await flush();

        // Assert
        const drawn = stage(mounted.element)!;
        expect(getComputedStyle(drawn).transform).toBe('matrix(0.25, 0, 0, 0.25, 0, 0)');
        expect(drawn.offsetWidth).toBe(800);
    });

    it('should take presses once live', async () => {
        // Arrange
        const mounted = mountComponent('nodePreview', { content: button });
        await flush();

        // Act
        mounted.store.set('$.app.live', true);
        await flush();

        // Assert
        expect(frame(mounted.element).hasAttribute('inert')).toBe(false);
        expect(frame(mounted.element).getAttribute('role')).toBe('group');
    });

    it('should draw nothing without a node', async () => {
        // Arrange
        const mounted = mountComponent('nodePreview', {});

        // Act
        await flush();

        // Assert
        expect(stage(mounted.element)).toBeNull();
    });
});
