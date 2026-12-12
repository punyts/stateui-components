import { userEvent } from 'vitest/browser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountComponent } from '../harness/mountComponent.js';

const all = (element: Element, selector: string): HTMLElement[] => Array.from(element.shadowRoot?.querySelectorAll<HTMLElement>(selector) ?? []);
const part = (element: Element, selector: string): HTMLElement => element.shadowRoot?.querySelector<HTMLElement>(selector) as HTMLElement;
const text = (value: string): Record<string, unknown> => ({ component: 'text', _text: value });
/** A slide with notes, as a deck's shownSlide links it from the deck's children */
const noted = { component: 'slide', children: { title: text('How') }, placement: { _notes: 'Mention the build.' } };
const narrated = { ...noted, narration: { component: 'mediaPlayer', kind: 'audio', file: {} } };
const plain = { component: 'slide', children: { title: text('How') } };

describe('slideView in Chromium', () => {
    afterEach(() => {
        mountComponent.unmountAll();
    });

    it('should draw the slide a link gives it, follow a re-point of that link, and show _empty with none', async () => {
        // Arrange
        const mounted = mountComponent('slideView', { _empty: 'End of the presentation' }, { data: { slides: { a: { ...plain, children: { title: text('Alpha') } }, b: { ...plain, children: { title: text('Beta') } } } } });
        const drawn = (): string => {
            const inner = part(mounted.element, '.holder ui-slide');
            return inner?.shadowRoot?.querySelector('ui-text')?.shadowRoot?.textContent?.trim() ?? part(mounted.element, '.empty')?.textContent?.trim() ?? '';
        };
        const empty = drawn();
        mounted.store.link('$.shown', '$.data.slides.a');
        mounted.store.link('$.app.slide', '$.shown');

        // Act
        mounted.store.link('$.shown', '$.data.slides.b');
        await vi.waitFor(() => expect(drawn()).toBe('Beta'));
        mounted.store.link('$.shown', '$.data.slides.a');
        await vi.waitFor(() => expect(drawn()).toBe('Alpha'));
        mounted.store.link('$.shown', '$.data.slides.none', { allowMissing: true });

        // Assert
        expect(empty).toBe('End of the presentation');
        await vi.waitFor(() => expect(drawn()).toBe('End of the presentation'));
    });

    it('should keep the proportions of its aspect, make a preview inert and drop the shadow when flat', () => {
        // Arrange and Act
        const mounted = mountComponent('slideView', { slide: plain, aspect: '4:3', preview: true, elevation: 'flat' });
        const holder = part(mounted.element, '.holder');
        const box = holder.getBoundingClientRect();

        // Assert
        expect(box.width / box.height).toBeCloseTo(4 / 3, 1);
        expect(holder.inert).toBe(true);
        expect(getComputedStyle(holder).boxShadow).toBe('none');
    });

    it('should fit a box as large as its place allows in width and height', () => {
        // Arrange
        const mounted = mountComponent('slideView', { slide: plain, aspect: '16:9', fit: 'box' });

        // Act
        (mounted.element.parentElement as HTMLElement).style.cssText = 'width: 600px; height: 150px; display: grid';
        const box = part(mounted.element, '.holder').getBoundingClientRect();

        // Assert
        expect(box.height).toBeCloseTo(150, 0);
        expect(box.width).toBeCloseTo(150 * 16 / 9, 0);
    });
});

describe('deckNotes in Chromium', () => {
    afterEach(() => {
        mountComponent.unmountAll();
    });

    it('should save what the presenter types as their own note, show it over _notes, and show _notes again when it is left empty', async () => {
        // Arrange
        const mounted = mountComponent('deckNotes', { slideKey: 'two', '<-slide': '$.data.deck.two' }, { data: { deck: { two: noted } } });
        const editor = part(mounted.element, '.editor') as HTMLTextAreaElement;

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
        expect(mounted.store.get('$.data.deck.two.placement._notes')).toBe('Mention the build.');
    });

    it('should mark a note out of date when the same slide was noted later in another language, and show text when not editable', () => {
        // Arrange
        const notes = { two: { en: { text: 'Old', at: '2026-12-01T00:00:00.000Z' }, de: { text: 'Neu', at: '2026-12-02T00:00:00.000Z' } } };

        // Act
        const mounted = mountComponent('deckNotes', { slideKey: 'two', '<-slide': '$.data.deck.two', notes, editable: false }, { data: { deck: { two: noted } } });
        const stale = part(mounted.element, '.stale')?.textContent?.trim();
        mounted.store.set('$.app.notes.two.en', { text: 'New', at: '2026-12-03T00:00:00.000Z' });

        // Assert
        expect(stale).toBe('Changed in another language since');
        expect(part(mounted.element, '.editor')).toBeNull();
        expect(part(mounted.element, '.text').textContent?.trim()).toBe('New');
        expect(part(mounted.element, '.stale')).toBeNull();
    });

    it('should upload, replace and remove the clip of the slide, and refuse a file that is not audio', async () => {
        // Arrange
        const mounted = mountComponent('deckNotes', { slideKey: 'two', '<-slide': '$.data.deck.two' }, { data: { deck: { two: narrated, one: noted } } });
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
        const empty = part(mounted.element, '.narration .clip').textContent?.trim();

        // Act
        choose(new File(['x'], 'talk.m4a', { type: 'audio/mp4' }));
        for (let at = 0; at < 50 && mounted.store.get('$.app.clipName') === ''; at += 1) await new Promise((done) => requestAnimationFrame(done));
        const uploaded = JSON.parse(JSON.stringify(mounted.store.get('$.data.deck.two.narration.file'))) as { name?: string };
        const shownName = part(mounted.element, '.narration .clip').textContent?.trim();
        choose(new File(['x'], 'notes.txt', { type: 'text/plain' }));
        const refused = part(mounted.element, '.narration .failed')?.textContent?.trim();
        part(mounted.element, '.narration .remove').click();
        const removed = mounted.store.get('$.data.deck.two.narration.file');
        mounted.store.link('$.app.slide', '$.data.deck.one');
        mounted.store.set('$.app.slideKey', 'one');
        document.removeEventListener('ui-media-upload', listener);

        // Assert
        expect(empty).toBe('No clip');
        expect(paths).toEqual(['$.data.deck.two.narration.file']);
        expect(uploaded.name).toBe('talk.m4a');
        expect(shownName).toBe('talk.m4a');
        expect(refused).toBe('The clip was not taken: use an mp3, m4a or webm');
        expect(removed).toEqual({});
        expect(mounted.store.get('$.app.narratable')).toBe(false);
        expect(part(mounted.element, '.narration')).toBeNull();
    });

    it('should turn narration to manual with its checkbox and back to the mode it had', () => {
        // Arrange
        const mounted = mountComponent('deckNotes', { slideKey: 'two', '<-slide': '$.data.deck.two', narration: 'advance' }, { data: { deck: { two: narrated } } });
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
});

describe('deckLook in Chromium', () => {
    afterEach(() => {
        mountComponent.unmountAll();
    });

    it('should set the theme, the mode and the accent', () => {
        // Arrange
        const mounted = mountComponent('deckLook', { themes: { sea: { _label: 'Sea' }, sand: { _label: 'Sand' } } });
        const pressed = (selector: string): string[] => all(mounted.element, selector).filter((button) => button.getAttribute('aria-pressed') === 'true').map((button) => button.textContent?.trim() || (button.dataset['accent'] ?? ''));

        // Act
        part(mounted.element, '.theme[data-theme=sand]').click();
        part(mounted.element, '.mode[data-mode=dark]').click();
        part(mounted.element, '.swatch[data-accent=three]').click();

        // Assert
        expect(all(mounted.element, '.theme').map((button) => button.textContent?.trim())).toEqual(['Sea', 'Sand']);
        expect(mounted.store.get('$.theme.active.theme')).toBe('sand');
        expect(mounted.store.get('$.theme.active.mode')).toBe('dark');
        expect(pressed('.mode')).toEqual(['Dark']);
        expect(mounted.store.get('$.app.accent')).toBe('three');
        expect(pressed('.swatch')).toEqual(['three']);
    });
});

describe('deckClock in Chromium', () => {
    afterEach(() => {
        vi.useRealTimers();
        mountComponent.unmountAll();
    });

    it('should count from when it shows, pause, resume, reset, and go on from its count when it shows again', () => {
        // Arrange
        vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
        const mounted = mountComponent('deckClock', {});
        const time = (): string => part(mounted.element, '.time').textContent?.trim() ?? '';

        // Act
        vi.advanceTimersByTime(65_000);
        const counted = time();
        part(mounted.element, '.timing').click();
        vi.advanceTimersByTime(30_000);
        const paused = time();
        const label = part(mounted.element, '.timing').getAttribute('aria-label');
        part(mounted.element, '.timing').click();
        vi.advanceTimersByTime(5_000);
        const resumed = time();
        part(mounted.element, '.reset').click();
        const reset = time();

        // Assert
        expect(counted).toBe('1:05');
        expect(paused).toBe('1:05');
        expect(label).toBe('Start the timer');
        expect(resumed).toBe('1:10');
        expect(reset).toBe('0:00');
        expect(mounted.store.get('$.app.running')).toBe(true);
    });
});
