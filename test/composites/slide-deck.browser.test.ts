import { userEvent } from 'vitest/browser';
import { afterEach, describe, expect, it } from 'vitest';
import { mountComponent } from '../harness/mountComponent.js';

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
        expect(part(mounted.element, '.bar .count').textContent?.trim()).toBe('1 / 3');
        expect(all(mounted.element, '.holder').map((holder) => holder.getAttribute('aria-label'))).toEqual(['Why', 'Slide 2 of 3', 'Slide 3 of 3']);
        expect((part(mounted.element, 'button.previous') as HTMLButtonElement).disabled).toBe(true);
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
        expect(part(mounted.element, '.bar .count').textContent?.trim()).toBe('3 / 3');
        expect(part(mounted.element, '.announce').textContent?.trim()).toBe('Slide 3 of 3, 3 / 3');
        expect((part(mounted.element, 'button.next') as HTMLButtonElement).disabled).toBe(true);
    });

    it('should open the presenter view with P, show the notes, the previous and next slides and a running timer, and leave it with Escape', async () => {
        // Arrange
        const mounted = mountComponent('slideDeck', { children: deck, active: 'two' });

        // Act
        await userEvent.keyboard('p');
        const view = part(mounted.element, '.deck').dataset['view'];
        const notes = (part(mounted.element, '.notes .editor') as HTMLTextAreaElement).value;
        const timing = mounted.store.get('$.app.timing');
        const upcoming = roles(mounted.element);
        const shownFrames = all(mounted.element, '.frame').map((frame) => getComputedStyle(frame).display);
        await userEvent.keyboard('{Escape}');

        // Assert
        expect(view).toBe('presenter');
        expect(notes).toBe('Mention the build.');
        expect(timing).toBe(true);
        expect(upcoming).toEqual(['previous', 'current', 'next']);
        expect(shownFrames).toEqual(['block', 'block', 'block']);
        expect(part(mounted.element, '.deck').dataset['view']).toBe('audience');
        expect(part(mounted.element, '.notes')).toBeNull();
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

    it('should fit the slide and the bar into the height it is given, as under a header', () => {
        // Arrange
        const mounted = mountComponent('slideDeck', { children: deck });

        // Act
        (mounted.element as HTMLElement).style.blockSize = '360px';
        (mounted.element as HTMLElement).style.inlineSize = '1000px';
        const host = mounted.element.getBoundingClientRect();
        const slide = part(mounted.element, '.frame[data-role=current] .holder').getBoundingClientRect();
        const bar = part(mounted.element, '.bar').getBoundingClientRect();

        // Assert
        expect(bar.bottom).toBeLessThanOrEqual(host.bottom + 0.5);
        expect(slide.bottom).toBeLessThanOrEqual(bar.top);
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
        expect((part(mounted.element, 'button.next') as HTMLButtonElement).disabled).toBe(false);
    });
    it('should save what the presenter types as their own note, show it over _notes, and show _notes again when it is left empty', async () => {
        // Arrange
        const mounted = mountComponent('slideDeck', { children: deck, active: 'two' });
        command(mounted.element, 'show', 'presenter');
        const editor = part(mounted.element, '.notes .editor') as HTMLTextAreaElement;

        // Act
        await userEvent.click(editor);
        await userEvent.keyboard('{Control>}a{/Control}Say it slowly.');
        const saved = JSON.parse(JSON.stringify(mounted.store.get('$.app.notes'))) as Record<string, Record<string, { text: string; at: string }>>;
        const shown = mounted.store.get('$.app.noteText');
        await userEvent.keyboard('{Control>}a{/Control}{Backspace}');
        const cleared = mounted.store.get('$.app.noteText');
        await userEvent.tab();

        // Assert
        expect(saved['two']?.['en']?.text).toBe('Say it slowly.');
        expect(typeof saved['two']?.['en']?.at).toBe('string');
        expect(shown).toBe('Say it slowly.');
        expect(cleared).toBe('');
        expect(mounted.store.get('$.app.notes.two.en')).toBeUndefined();
        expect(mounted.store.get('$.app.noteText')).toBe('Mention the build.');
        expect(mounted.store.get('$.app.children.two.placement._notes')).toBe('Mention the build.');
    });

    it('should mark a note out of date when the same slide was noted later in another language', () => {
        // Arrange
        const notes = { two: { en: { text: 'Old', at: '2026-12-01T00:00:00.000Z' }, de: { text: 'Neu', at: '2026-12-02T00:00:00.000Z' } } };

        // Act
        const mounted = mountComponent('slideDeck', { children: deck, active: 'two', notes });
        command(mounted.element, 'show', 'presenter');
        const stale = part(mounted.element, '.notes .stale')?.textContent?.trim();
        mounted.store.set('$.app.notes.two.en', { text: 'New', at: '2026-12-03T00:00:00.000Z' });

        // Assert
        expect(stale).toBe('Changed in another language since');
        expect(mounted.store.get('$.app.noteText')).toBe('New');
        expect(part(mounted.element, '.notes .stale')).toBeNull();
    });

    it('should show the notes as text when editableNotes is off', () => {
        // Arrange
        const mounted = mountComponent('slideDeck', { children: deck, active: 'two', editableNotes: false });

        // Act
        command(mounted.element, 'show', 'presenter');

        // Assert
        expect(part(mounted.element, '.notes .editor')).toBeNull();
        expect(part(mounted.element, '.notes .text').textContent?.trim()).toBe('Mention the build.');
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

    it('should upload, replace and remove the clip of the shown slide from the presenter view, and refuse a file that is not audio', async () => {
        // Arrange
        const narrated = { ...deck, two: { ...deck.two, narration: { component: 'mediaPlayer', kind: 'audio', file: {} } } };
        const mounted = mountComponent('slideDeck', { children: narrated, active: 'two' });
        const paths: string[] = [];
        const listener = (event: Event): void => {
            const { path, file, respond } = (event as CustomEvent<{ path: string; file: File; respond: (result: Promise<unknown>) => void }>).detail;
            paths.push(path);
            const record = { type: file.type, codec: 'mp4a.40.2', size: file.size, name: file.name, segments: { s0: { at: 0, bytes: { '@bytes': 'a'.repeat(64), size: file.size } } } };
            respond(Promise.resolve({ path, record }));
        };
        document.addEventListener('ui-media-upload', listener);
        const choose = (file: File): void => {
            const picker = part(mounted.element, '.narration .picker') as HTMLInputElement;
            const files = new DataTransfer();
            files.items.add(file);
            picker.files = files.files;
            picker.dispatchEvent(new Event('change'));
        };
        command(mounted.element, 'show', 'presenter');
        const empty = part(mounted.element, '.narration .clip').textContent?.trim();

        // Act
        choose(new File(['x'], 'talk.m4a', { type: 'audio/mp4' }));
        for (let at = 0; at < 50 && mounted.store.get('$.app.clipName') === ''; at += 1) await new Promise((done) => requestAnimationFrame(done));
        const uploaded = JSON.parse(JSON.stringify(mounted.store.get('$.app.children.two.narration.file'))) as { name?: string };
        const shownName = part(mounted.element, '.narration .clip').textContent?.trim();
        choose(new File(['x'], 'notes.txt', { type: 'text/plain' }));
        const refused = part(mounted.element, '.narration .failed')?.textContent?.trim();
        part(mounted.element, '.narration .remove').click();
        const removed = mounted.store.get('$.app.children.two.narration.file');
        mounted.store.set('$.app.active', 'one');
        document.removeEventListener('ui-media-upload', listener);

        // Assert
        expect(empty).toBe('No clip');
        expect(paths).toEqual(['$.app.children.two.narration.file']);
        expect(uploaded.name).toBe('talk.m4a');
        expect(shownName).toBe('talk.m4a');
        expect(refused).toBe('The clip was not taken: use an mp3, m4a or webm');
        expect(removed).toEqual({});
        expect(mounted.store.get('$.app.narratable')).toBe(false);
        expect(part(mounted.element, '.narration')).toBeNull();
    });

    it('should turn narration to manual with the checkbox of the presenter view and back to the mode it had', () => {
        // Arrange
        const narrated = { ...deck, two: { ...deck.two, narration: { component: 'mediaPlayer', kind: 'audio', file: {} } } };
        const mounted = mountComponent('slideDeck', { children: narrated, active: 'two', narration: 'advance' });
        command(mounted.element, 'show', 'presenter');
        const box = (): HTMLInputElement => part(mounted.element, '.narration .check') as HTMLInputElement;
        const first = box().checked;

        // Act
        box().click();
        const off = mounted.store.get('$.app.narration');
        const unchecked = box().checked;
        box().click();

        // Assert
        expect(first).toBe(true);
        expect(off).toBe('manual');
        expect(unchecked).toBe(false);
        expect(mounted.store.get('$.app.narration')).toBe('advance');
        expect(box().checked).toBe(true);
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

    it('should play and pause the clip of the shown slide from the bar and show its time, and show nothing for a slide with no clip', () => {
        // Arrange
        const narrated = { ...deck, two: { ...deck.two, narration: { component: 'mediaPlayer', kind: 'audio', src: 'https://example.test/talk.mp3' } } };
        const mounted = mountComponent('slideDeck', { children: narrated, active: 'two', narration: 'manual' });
        const inner = all(mounted.element, 'ui-slide')[1] as HTMLElement & { commands: Record<string, () => void> };
        const calls: string[] = [];
        inner.commands = { play: () => calls.push('play'), pause: () => calls.push('pause') };

        // Act
        part(mounted.element, '.bar .sound .play').click();
        mounted.store.set('$.app.children.two.narration.playing', true);
        mounted.store.set('$.app.children.two.narration.timeText', '0:03 / 0:07');
        const label = part(mounted.element, '.bar .sound .play').getAttribute('aria-label');
        const time = part(mounted.element, '.bar .sound .sound-time').textContent?.trim();
        part(mounted.element, '.bar .sound .play').click();
        mounted.store.set('$.app.active', 'one');

        // Assert
        expect(calls).toEqual(['play', 'pause']);
        expect(label).toBe('Pause narration');
        expect(time).toBe('0:03 / 0:07');
        expect(part(mounted.element, '.bar .sound')).toBeNull();
    });

    it('should set the theme, the mode and the accent from the style panel of the presenter view', () => {
        // Arrange
        const mounted = mountComponent('slideDeck', { children: deck, themes: { sea: { _label: 'Sea' }, sand: { _label: 'Sand' } } });
        command(mounted.element, 'show', 'presenter');
        const pressed = (selector: string): string[] => all(mounted.element, selector).filter((button) => button.getAttribute('aria-pressed') === 'true').map((button) => button.textContent?.trim() || (button.dataset['accent'] ?? ''));

        // Act
        part(mounted.element, '.looks .theme[data-theme=sand]').click();
        part(mounted.element, '.looks .mode[data-mode=dark]').click();
        part(mounted.element, '.looks .swatch[data-accent=three]').click();

        // Assert
        expect(all(mounted.element, '.looks .theme').map((button) => button.textContent?.trim())).toEqual(['Sea', 'Sand']);
        expect(mounted.store.get('$.theme.active.theme')).toBe('sand');
        expect(mounted.store.get('$.theme.active.mode')).toBe('dark');
        expect(pressed('.looks .mode')).toEqual(['Dark']);
        expect(mounted.store.get('$.app.accent')).toBe('three');
        expect(part(mounted.element, '.deck').dataset['accent']).toBe('three');
        expect(pressed('.looks .swatch')).toEqual(['three']);
    });

    it('should keep the style panel beside the previous slide while it fits and move it under the slides when it does not', async () => {
        // Arrange
        const mounted = mountComponent('slideDeck', { children: deck, themes: { sea: { _label: 'Sea' }, sand: { _label: 'Sand' } } });
        const element = mounted.element as HTMLElement;
        element.style.blockSize = '900px';
        element.style.inlineSize = '1600px';
        command(mounted.element, 'show', 'presenter');
        await vi.waitFor(() => expect(mounted.store.get('$.app.lookBelow')).toBe(false));
        const beside = part(mounted.element, '.looks').getBoundingClientRect();
        const slide = part(mounted.element, '.end.first').getBoundingClientRect();

        // Act
        element.style.inlineSize = '640px';
        await vi.waitFor(() => expect(mounted.store.get('$.app.lookBelow')).toBe(true));
        const below = part(mounted.element, '.looks').getBoundingClientRect();
        const moved = part(mounted.element, '.end.first').getBoundingClientRect();

        // Assert
        expect(beside.left).toBeGreaterThanOrEqual(slide.right);
        expect(beside.bottom).toBeLessThanOrEqual(slide.bottom + 0.5);
        expect(below.top).toBeGreaterThanOrEqual(moved.bottom);
        expect(below.width).toBeCloseTo(beside.width, 0);
    });
});
