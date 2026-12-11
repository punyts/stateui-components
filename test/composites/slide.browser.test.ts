import { afterEach, describe, expect, it } from 'vitest';
import { mountComponent } from '../harness/mountComponent.js';

const part = (element: Element, selector: string): HTMLElement => element.shadowRoot?.querySelector<HTMLElement>(selector) as HTMLElement;
const later = (element: Element): string[] =>
    Array.from(element.shadowRoot?.querySelectorAll<HTMLElement>('.body > sui-node[data-later]') ?? []).map((node) => node.querySelector('ui-text')?.shadowRoot?.textContent?.trim() ?? '');
const children = {
    title: { component: 'text', textRole: 'title', _text: 'Blocks' },
    a: { component: 'text', _text: 'Themes', placement: { build: 1 } },
    b: { component: 'text', _text: 'Logic', placement: { build: 2 } }
};

describe('slide in Chromium', () => {
    afterEach(() => {
        mountComponent.unmountAll();
    });

    it('should show every child outside a deck and hide the builds above the step it is given', () => {
        // Arrange
        const mounted = mountComponent('slide', { children });
        const outside = later(mounted.element);

        // Act
        mounted.store.set('$.app.step', 1);

        // Assert
        expect(outside).toEqual([]);
        expect(later(mounted.element)).toEqual(['Logic']);
        expect(getComputedStyle(part(mounted.element, '.body > sui-node[data-later] > *')).visibility).toBe('hidden');
    });

    it('should keep 16:9 and size its text as a share of its width', () => {
        // Arrange
        const mounted = mountComponent('slide', { children });
        (mounted.element as HTMLElement).style.inlineSize = '800px';
        const box = part(mounted.element, '.slide');

        // Act
        const small = parseFloat(getComputedStyle(box).fontSize);
        (mounted.element as HTMLElement).style.inlineSize = '1600px';
        const large = parseFloat(getComputedStyle(box).fontSize);

        // Assert
        expect(box.getBoundingClientRect().width / box.getBoundingClientRect().height).toBeCloseTo(16 / 9, 1);
        expect(large / small).toBeCloseTo(2, 1);
    });

    it('should show its footer with the number the deck gives it', () => {
        // Arrange
        const mounted = mountComponent('slide', { children, numbered: true, _footer: 'Punyts' });

        // Act
        mounted.store.set('$.app.position', 4);

        // Assert
        expect(part(mounted.element, '.footer .note').textContent?.trim()).toBe('Punyts');
        expect(part(mounted.element, '.footer .number').textContent?.trim()).toBe('4');
    });
    it('should play its narration while the deck sets narrate, pause it when cleared, and raise narrated when the clip ends', () => {
        // Arrange
        const mounted = mountComponent('slide', { children, narration: { component: 'mediaPlayer', kind: 'audio' } });
        const player = part(mounted.element, '.narration ui-media-player') as HTMLElement & { commands: Record<string, () => void> };
        const calls: string[] = [];
        player.commands = { ...player.commands, play: () => calls.push('play'), pause: () => calls.push('pause') };
        let narrated = 0;
        mounted.element.addEventListener('narrated', () => (narrated += 1));

        // Act
        mounted.store.set('$.app.narrate', true);
        player.dispatchEvent(new CustomEvent('ended', { bubbles: true, composed: true }));
        mounted.store.set('$.app.narrate', false);
        player.dispatchEvent(new CustomEvent('ended', { bubbles: true, composed: true }));

        // Assert
        expect(calls).toEqual(['play', 'pause']);
        expect(narrated).toBe(1);
    });

    it('should hide its narration while it has no clip and show it once a clip or src is given', () => {
        // Arrange
        const mounted = mountComponent('slide', { children, narration: { component: 'mediaPlayer', kind: 'audio', file: {} } });
        const box = (): HTMLElement => part(mounted.element, '.narration');
        const empty = getComputedStyle(box()).display;

        // Act
        mounted.store.set('$.app.narration.file', { type: 'audio/mp4', codec: 'mp4a.40.2', size: 1, name: 'talk.m4a', segments: { s0: { at: 0, bytes: { '@bytes': 'a'.repeat(64), size: 1 } } } } as never);
        const withFile = getComputedStyle(box()).display;
        mounted.store.set('$.app.narration.file', {} as never);
        const removed = getComputedStyle(box()).display;
        mounted.store.set('$.app.narration.src', 'https://example.test/talk.mp3');
        const withSrc = getComputedStyle(box()).display;

        // Assert
        expect(empty).toBe('none');
        expect(withFile).not.toBe('none');
        expect(removed).toBe('none');
        expect(withSrc).not.toBe('none');
    });

    it('should keep its narration mounted but out of sight inside a deck', () => {
        // Arrange
        const mounted = mountComponent('slide', { children, narration: { component: 'mediaPlayer', kind: 'audio', src: 'https://example.test/talk.mp3' } });
        const box = (): HTMLElement => part(mounted.element, '.narration');
        const alone = box().getBoundingClientRect().width;

        // Act
        mounted.store.set('$.app.position', 2);

        // Assert
        expect(alone).toBeGreaterThan(1);
        expect(box().getBoundingClientRect().width).toBeLessThanOrEqual(1);
        expect(box().querySelector('ui-media-player')).not.toBeNull();
    });
});
