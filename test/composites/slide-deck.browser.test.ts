import { userEvent } from 'vitest/browser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountComponent } from '../harness/mountComponent.js';
import { deepAll } from '../harness/orderEditor.js';

const all = (element: Element, selector: string): HTMLElement[] => Array.from(element.shadowRoot?.querySelectorAll<HTMLElement>(selector) ?? []);
const part = (element: Element, selector: string): HTMLElement => element.shadowRoot?.querySelector<HTMLElement>(selector) as HTMLElement;
const roles = (element: Element): string[] => all(element, '.frame').map((frame) => frame.dataset['role'] ?? '');
const command = (element: Element, name: string, value?: unknown): void => {
    (element as Element & { commands: Record<string, (value?: unknown) => void> }).commands[name]?.(value);
};
const text = (value: string): Record<string, unknown> => ({ component: 'text', _text: value });
const slide = (children: Record<string, unknown>, placement: Record<string, unknown> = {}): Record<string, unknown> => ({ component: 'slide', children, placement });
/** A slide with two points that build in, then two plain slides, the second with notes */
const deck = {
    one: slide({ title: text('Why'), a: { ...text('First point'), placement: { build: 1 } }, b: { ...text('Second point'), placement: { build: 2 } } }, { _slide: 'Why' }),
    two: slide({ title: text('How') }, { _notes: 'Mention the build.' }),
    three: slide({ title: text('Thanks') })
};
/** The children of the slide `key` that are hidden as builds not reached yet */
const later = (element: Element, key: string): string[] => {
    const frame = all(element, '.frame')[Object.keys(deck).indexOf(key)] as HTMLElement;
    const inner = frame.querySelector('ui-slide');
    return Array.from(inner?.shadowRoot?.querySelectorAll<HTMLElement>('.body > sui-node[data-later]') ?? []).map((node) => node.querySelector('ui-text')?.shadowRoot?.textContent?.trim() ?? '');
};

describe('slideDeck in Chromium', () => {
    afterEach(() => {
        mountComponent.unmountAll();
    });

    it('should show the first slide on the stage with the counter and name each slide', () => {
        // Arrange and Act
        const mounted = mountComponent('slideDeck', { children: deck });

        // Assert
        expect(roles(mounted.element)).toEqual(['current', 'next', 'rest']);
        expect(mounted.store.get('$.app.counter')).toBe('1 / 3');
        expect(all(mounted.element, '.holder').map((holder) => holder.getAttribute('aria-label'))).toEqual(['Why', 'Slide 2 of 3', 'Slide 3 of 3']);
        expect(mounted.store.get('$.app.atStart')).toBe(true);
    });

    it('should keep themeName and mode in step with the active theme both ways', () => {
        // Arrange
        const mounted = mountComponent('slideDeck', { children: deck });
        mounted.store.set('$.theme.active.theme', 'sea');
        mounted.store.set('$.theme.active.mode', 'light');
        const copied = [mounted.store.get('$.app.themeName'), mounted.store.get('$.app.mode')];

        // Act
        mounted.store.set('$.app.themeName', 'sand');
        mounted.store.set('$.app.mode', 'dark');
        mounted.store.set('$.app.mode', 'sepia');

        // Assert
        expect(copied).toEqual(['sea', 'light']);
        expect(mounted.store.get('$.theme.active.theme')).toBe('sand');
        expect(mounted.store.get('$.theme.active.mode')).toBe('dark');
        expect(mounted.store.get('$.app.mode')).toBe('dark');
    });

    it('should show each build before the next slide and every build again when it goes back', async () => {
        // Arrange
        const mounted = mountComponent('slideDeck', { children: deck });
        const seen: string[] = [];
        mounted.element.addEventListener('change', (event) => seen.push((event as CustomEvent<string>).detail));
        const before = later(mounted.element, 'one');

        // Act
        await userEvent.keyboard('{ArrowRight}');
        const first = later(mounted.element, 'one');
        await userEvent.keyboard('{ArrowRight}');
        const second = later(mounted.element, 'one');
        await userEvent.keyboard('{ArrowRight}');
        const moved = roles(mounted.element);
        await userEvent.keyboard('{ArrowLeft}');

        // Assert
        expect(before).toEqual(['First point', 'Second point']);
        expect(first).toEqual(['Second point']);
        expect(second).toEqual([]);
        expect(moved).toEqual(['previous', 'current', 'next']);
        expect(mounted.store.get('$.app.active')).toBe('one');
        expect(mounted.store.get('$.app.step')).toBe(2);
        expect(later(mounted.element, 'one')).toEqual([]);
        expect(seen).toEqual(['two', 'one']);
    });

    it('should follow active and step written from elsewhere, as another window of the app writes them, and read out the move', () => {
        // Arrange
        const mounted = mountComponent('slideDeck', { children: deck });

        // Act
        mounted.store.set('$.app.step', 1);
        const stepped = later(mounted.element, 'one');
        mounted.store.set('$.app.active', 'three');

        // Assert
        expect(stepped).toEqual(['Second point']);
        expect(roles(mounted.element)).toEqual(['rest', 'previous', 'current']);
        expect(mounted.store.get('$.app.counter')).toBe('3 / 3');
        expect(part(mounted.element, '.announce').textContent?.trim()).toBe('Slide 3 of 3, 3 / 3');
        expect(mounted.store.get('$.app.atEnd')).toBe(true);
    });

    it('should show its presenter slot in place of the stage with P, draw the slides linked to it, follow a move, and leave it with Escape', async () => {
        // Arrange
        const view = (link: string): Record<string, unknown> => ({ component: 'slideView', '<-slide': link, _empty: 'End of the presentation' });
        const mounted = mountComponent('slideDeck', {
            '@id': 'deck',
            children: deck,
            active: 'two',
            header: { component: 'text', '<-_text': '#deck.counter' },
            presenter: { component: 'panel', layout: { type: 'row' }, children: { shown: view('#deck.shownSlide'), next: view('#deck.followingSlide') } },
            footer: { component: 'button', _title: 'Next', icon: 'chevron-right', '<-disabled': '#deck.atEnd', on: { press: { command: 'next', target: '#deck' } } }
        });
        const titles = (): string[] =>
            deepAll(mounted.host, 'ui-slide-view').map((one) => {
                const inner = one.shadowRoot?.querySelector('ui-slide');
                return inner ? (inner.shadowRoot?.querySelector('ui-text')?.shadowRoot?.textContent?.trim() ?? '') : (one.shadowRoot?.querySelector('.empty')?.textContent?.trim() ?? '');
            });
        const next = (): HTMLButtonElement => deepAll(mounted.host, 'ui-button')[0]?.shadowRoot?.querySelector('button') as HTMLButtonElement;

        // Act
        await userEvent.keyboard('p');
        await vi.waitFor(() => expect(titles()).toEqual(['How', 'Thanks']));
        const stage = getComputedStyle(part(mounted.element, '.stage')).display;
        const counted = deepAll(mounted.host, 'ui-text')[0]?.shadowRoot?.textContent?.trim();
        next().click();
        await vi.waitFor(() => expect(titles()).toEqual(['Thanks', 'End of the presentation']));
        await vi.waitFor(() => expect(next().disabled).toBe(true));
        await userEvent.keyboard('{Escape}');

        // Assert
        expect(stage).toBe('none');
        expect(counted).toBe('2 / 3');
        expect(mounted.store.get('$.app.shown')).toBe('three');
        expect(part(mounted.element, '.presenter')).toBeNull();
        expect(getComputedStyle(part(mounted.element, '.stage')).display).toBe('grid');
    });
    it('should show every slide in the overview and show the one chosen on the stage', async () => {
        // Arrange
        const mounted = mountComponent('slideDeck', { children: deck });
        command(mounted.element, 'show', 'overview');
        const picks = all(mounted.element, '.pick');

        // Act
        await userEvent.click(picks[2] as HTMLElement);

        // Assert
        expect(picks).toHaveLength(3);
        expect(mounted.store.get('$.app.active')).toBe('three');
        expect(mounted.store.get('$.app.view')).toBe('audience');
        expect(all(mounted.element, '.pick')).toHaveLength(0);
    });

    it('should keep the stage at the deck proportions', () => {
        // Arrange and Act
        const mounted = mountComponent('slideDeck', { children: deck, aspect: '4:3' });
        const box = part(mounted.element, '.frame[data-role=current] .holder').getBoundingClientRect();

        // Assert
        expect(box.width / box.height).toBeCloseTo(4 / 3, 1);
    });

    it('should fit its header, the slide and its footer into the height it is given, as under a header', () => {
        // Arrange
        const mounted = mountComponent('slideDeck', { children: deck, header: { component: 'text', _text: 'Talk' }, footer: { component: 'button', _title: 'Next' } });

        // Act
        (mounted.element as HTMLElement).style.blockSize = '360px';
        (mounted.element as HTMLElement).style.inlineSize = '1000px';
        const host = mounted.element.getBoundingClientRect();
        const slide = part(mounted.element, '.frame[data-role=current] .holder').getBoundingClientRect();
        const header = part(mounted.element, '.header').getBoundingClientRect();
        const footer = part(mounted.element, '.footer').getBoundingClientRect();

        // Assert
        expect(footer.bottom).toBeLessThanOrEqual(host.bottom + 0.5);
        expect(slide.top).toBeGreaterThanOrEqual(header.bottom);
        expect(slide.bottom).toBeLessThanOrEqual(footer.top);
        expect(slide.width).toBeLessThan(1000);
        expect(slide.width / slide.height).toBeCloseTo(16 / 9, 1);
    });

    it('should move focus to the stage when a slide is picked in the overview', async () => {
        // Arrange
        const mounted = mountComponent('slideDeck', { children: deck });
        command(mounted.element, 'show', 'overview');

        // Act
        await userEvent.click(all(mounted.element, '.pick')[1] as HTMLElement);

        // Assert
        expect(mounted.element.shadowRoot?.activeElement).toBe(part(mounted.element, '.stage'));
    });

    it('should take a build written on a child of a slide after it mounts', () => {
        // Arrange
        const mounted = mountComponent('slideDeck', { children: deck });
        command(mounted.element, 'select', 'two');

        // Act
        mounted.store.set('$.app.children.two.children.title.placement', { build: 1 });

        // Assert
        expect(later(mounted.element, 'two')).toEqual(['How']);
        expect(mounted.store.get('$.app.atEnd')).toBe(false);
    });
    it('should narrate only the shown slide and only in the audience view, and leave it to the slide with manual', () => {
        // Arrange
        const mounted = mountComponent('slideDeck', { children: deck });
        const narrating = (): unknown[] => Object.keys(deck).map((key) => mounted.store.get(`$.app.children.${key}.narrate`));
        const first = narrating();

        // Act
        mounted.store.set('$.app.active', 'two');
        const moved = narrating();
        mounted.store.set('$.app.view', 'presenter');
        const presenting = narrating();
        mounted.store.set('$.app.view', 'audience');
        mounted.store.set('$.app.narration', 'manual');

        // Assert
        expect(first).toEqual([true, false, false]);
        expect(moved).toEqual([false, true, false]);
        expect(presenting).toEqual([false, false, false]);
        expect(narrating()).toEqual([false, false, false]);
    });

    it('should show the next slide when the shown slide raises narrated with advance, and not with auto', () => {
        // Arrange
        const mounted = mountComponent('slideDeck', { children: deck });
        const raise = (): void => {
            all(mounted.element, 'ui-slide')[Object.keys(deck).indexOf(String(mounted.store.get('$.app.shown')))]?.dispatchEvent(new CustomEvent('narrated', { bubbles: true, composed: true }));
        };

        // Act
        raise();
        const stayed = mounted.store.get('$.app.shown');
        mounted.store.set('$.app.narration', 'advance');
        raise();

        // Assert
        expect(stayed).toBe('one');
        expect(mounted.store.get('$.app.shown')).toBe('two');
    });

    it('should play and pause the clip of the shown slide with the play command and give its time, and mark a slide with no clip', () => {
        // Arrange
        const narrated = { ...deck, two: { ...deck.two, narration: { component: 'mediaPlayer', kind: 'audio', src: 'https://example.test/talk.mp3' } } };
        const mounted = mountComponent('slideDeck', { children: narrated, active: 'two', narration: 'manual' });
        const inner = all(mounted.element, 'ui-slide')[1] as HTMLElement & { commands: Record<string, () => void> };
        const calls: string[] = [];
        inner.commands = { play: () => calls.push('play'), pause: () => calls.push('pause') };

        const ready = mounted.store.get('$.app.clipMissing');

        // Act
        command(mounted.element, 'play');
        mounted.store.set('$.app.children.two.narration.playing', true);
        mounted.store.set('$.app.children.two.narration.timeText', '0:03 / 0:07');
        const playing = mounted.store.get('$.app.clipPlaying');
        const time = mounted.store.get('$.app.clipTime');
        command(mounted.element, 'play');
        mounted.store.set('$.app.active', 'one');

        // Assert
        expect(ready).toBe(false);
        expect(calls).toEqual(['play', 'pause']);
        expect(playing).toBe(true);
        expect(time).toBe('0:03 / 0:07');
        expect(mounted.store.get('$.app.clipMissing')).toBe(true);
    });

});
