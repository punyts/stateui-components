import type { ControllerContext } from '@punyts/stateui';
import { ALLOWED_FILE_TYPES, isMediaRecord, typeFromName, uploadMedia } from '../shared/field/files.js';
import { buildsOf, clockText } from '../shared/slide/build.js';

/** The clip types the presenter view takes for a slide's narration: the audio types an upload may be */
const CLIP_TYPES: readonly string[] = ALLOWED_FILE_TYPES.filter((type) => type.startsWith('audio/'));

interface CommandHost {
    commands?: Record<string, (value?: unknown) => void>;
}

const VIEWS = ['audience', 'presenter', 'overview'] as const;
const NARRATIONS = ['manual', 'auto', 'advance'] as const;
type Narration = (typeof NARRATIONS)[number];
type View = (typeof VIEWS)[number];

const EDITABLE = new Set(['input', 'textarea', 'select']);
const PRESSABLE = new Set(['button', 'a', 'summary']);
/** How far a swipe must go sideways, in CSS pixels, to move a slide */
const SWIPE = 40;
/** The decks mounted now: a key pressed with focus nowhere in particular goes to a deck only when it is the one */
const decks = new Set<Element>();

const text = (value: unknown): string => (typeof value === 'string' ? value : '');
/** Where the app keeps its active theme and overlays */
const ACTIVE_THEME = '$.theme.active';
/** The modes the style panel offers: the shipped mode overlays */
const MODES: readonly string[] = ['light', 'dark', 'contrast'];
/** The accents the style panel offers: the theme's, then its first chart colours */
const ACCENTS: readonly string[] = ['theme', 'one', 'two', 'three', 'four', 'five'];
const narrationOf = (value: unknown): Narration => (typeof value === 'string' && (NARRATIONS as readonly string[]).includes(value) ? (value as Narration) : 'auto');
/** A note the presenter wrote: its text and when, as an ISO time */
interface Note {
    text: string;
    at: string;
}
const noteOf = (value: unknown): Note | undefined => {
    if (typeof value !== 'object' || value === null) return undefined;
    const { text: body, at } = value as Record<string, unknown>;
    return typeof body === 'string' && typeof at === 'string' ? { text: body, at } : undefined;
};
const isView = (value: unknown): value is View => typeof value === 'string' && (VIEWS as readonly string[]).includes(value);
const fill = (template: unknown, index: number, count: number): string =>
    text(template).replaceAll('{index}', String(index)).replaceAll('{count}', String(count));

/**
 * A presentation. Its children are the slides, each in a frame of the deck's `aspect`, shown one at a time and never
 * removed, so their state survives. `active` (the slide) and `step` (the builds shown on it) are the author's and sync
 * like any node property, so two windows of one app follow each other; the first key stands in for an empty or
 * unknown `active`, and `step` is held to the slide's builds (the highest placement `build` of a `slide`'s children).
 * Forward shows the next build and, past the last, the next slide at step 0; back hides the last build and, at step 0,
 * shows the previous slide with every build. The runtime `shown`, `following`, `preceding`, `position`, `count`, `counter`, `noteText`,
 * `atStart` and `atEnd` describe where the deck is; each `slide` child is given its `step` (-1, all shown, on every
 * slide but the shown one) and `position`. A change of `shown` raises `change` with its key.
 *
 * `notes` holds what the presenter writes, by slide key and language (`$.locale`), each `{ text, at }`; `noteText` is
 * the note of the shown slide in the language shown, else its placement `_notes`, and `notesStale` marks it when a note
 * of that slide in another language was written later. Typing in the presenter view's text area (with `editableNotes`)
 * writes `notes`, never `_notes`, so the author's notes stay the definition's. `narration` decides what a slide's
 * clip does: the deck writes `narrate` on the shown slide while this window shows the audience view and narration is
 * not `manual`, and with `advance` it shows the next slide when that slide raises `narrated`. With `editableNarration`, the
 * presenter view adds, replaces and removes the clip of the shown slide's narration node (`narratable`): the file is
 * uploaded to that node's `file` (its link's target when it is linked), so the server writes the record there, and
 * removing writes an empty `file`. Its checkbox (`autoplay`, `_autoplay`) sets `narration` to `manual` and back to the
 * last mode that was not, `auto` at first. `clipName` is the clip's file name and `clipState` is uploading or failed.
 * The bar plays and pauses the shown slide's clip and shows its time (`clipReady`, `clipPlaying`, `clipTime`).
 * With `editableLook` the presenter view has a style panel between the previous and next slides: the `themes` it lists
 * (app theme names) and the modes light, dark and high contrast set `$.theme.active.theme` and `.mode` (runtime
 * `themeName` and `mode` mark them), and `accent` recolours the slides with one of the theme's chart colours.
 *
 * `view` is per window: audience, presenter (the shown slide, the next one, the shown slide's notes, a
 * timer that starts the first time and the counter) or overview (every slide; choosing one shows it in the audience
 * view). Keys work while focus is in the deck, or nowhere in particular when the deck is the only one mounted, not in a
 * text field: Right, Down, Space,
 * PageDown and Enter go forward, Left, Up, PageUp and Backspace back (Left and Right swap in right-to-left text), Home
 * and End to the first and last slide, P and O switch to the presenter view and the overview and back, F switches full
 * screen and Escape goes back to the audience view. A sideways swipe of a finger or pen on the stage moves too. Commands: `select` (a
 * key), `next`, `previous` and `show` (a view)
 */
export default function controller({ element, store, basePath }: ControllerContext) {
    const host = element as Element & CommandHost;
    const read = (name: string): unknown => store.get<unknown>(`${basePath}.${name}`);
    const activePath = `${basePath}.active`;
    const stepPath = `${basePath}.step`;
    const childrenPath = `${basePath}.children`;
    const write = (path: string, value: unknown): void => {
        const now = store.get<unknown>(path);
        const same = typeof value === 'object' && value !== null ? JSON.stringify(now) === JSON.stringify(value) : now === value;
        if (!same) store.set(path, value);
    };
    const keys = (): string[] => {
        const children = read('children');
        return children !== null && typeof children === 'object' ? Object.keys(children) : [];
    };
    const childOf = (key: string): Record<string, unknown> | undefined => {
        const child = store.get<unknown>(`${childrenPath}.${key}`);
        return typeof child === 'object' && child !== null ? (child as Record<string, unknown>) : undefined;
    };
    const isSlide = (key: string): boolean => childOf(key)?.['component'] === 'slide';
    const buildsAt = (key: string): number => (isSlide(key) ? buildsOf(childOf(key)?.['children']) : 0);
    const placementOf = (key: string, name: string): string => {
        const placement = childOf(key)?.['placement'];
        return typeof placement === 'object' && placement !== null ? text((placement as Record<string, unknown>)[name]) : '';
    };
    const resolve = (): string => {
        const all = keys();
        const active = read('active');
        return typeof active === 'string' && all.includes(active) ? active : (all[0] ?? '');
    };
    const stepOf = (key: string): number => {
        const step = read('step');
        const whole = typeof step === 'number' && Number.isFinite(step) ? Math.floor(step) : 0;
        return Math.min(Math.max(whole, 0), buildsAt(key));
    };

    decks.add(element);
    const language = (): string => {
        const locale = store.get<unknown>('$.locale');
        return typeof locale === 'string' && /^[A-Za-z][A-Za-z0-9-]*$/.test(locale) ? locale : 'und';
    };
    const notesAt = (key: string): Record<string, unknown> => {
        const all = read('notes');
        const own = typeof all === 'object' && all !== null ? (all as Record<string, unknown>)[key] : undefined;
        return typeof own === 'object' && own !== null ? (own as Record<string, unknown>) : {};
    };
    const isFull = (): boolean => (element.getRootNode() as Document | ShadowRoot).fullscreenElement === element;
    const focusIn = (selector: string): void => {
        const target = element.shadowRoot?.querySelector(selector);
        if (target instanceof HTMLElement) target.focus();
    };
    /** Copies the app's active theme and mode, which the style panel marks */
    const copyLook = (): void => {
        write(`${basePath}.themeName`, text(store.get<unknown>(`${ACTIVE_THEME}.theme`)));
        write(`${basePath}.mode`, text(store.get<unknown>(`${ACTIVE_THEME}.mode`)));
    };
    /** The style panel: a theme, mode or accent button writes its choice */
    const pick = (event: Event, name: string): string => ((event.currentTarget as HTMLElement | null)?.dataset[name] ?? '');
    const chooseTheme = (event: Event): void => {
        const name = pick(event, 'theme');
        if (name !== '') store.set(`${ACTIVE_THEME}.theme`, name);
    };
    const chooseMode = (event: Event): void => {
        const name = pick(event, 'mode');
        if (MODES.includes(name)) store.set(`${ACTIVE_THEME}.mode`, name);
    };
    const chooseAccent = (event: Event): void => {
        const name = pick(event, 'accent');
        if (ACCENTS.includes(name)) store.set(`${basePath}.accent`, name);
    };
    /** Copies the shown slide's player state (playing, time) into the bar */
    const copyClip = (): void => {
        const shown = text(read('shown'));
        const at = (name: string): unknown => (shown === '' ? undefined : store.get<unknown>(`${childrenPath}.${shown}.narration.${name}`));
        write(`${basePath}.clipPlaying`, at('playing') === true);
        write(`${basePath}.clipTime`, text(at('timeText')));
    };
    /** The shown slide's element: the first element in the current frame that has the slide's play and pause commands */
    const shownSlide = (): { play: () => void; pause: () => void } | undefined => {
        const frame = element.shadowRoot?.querySelector('.frame[data-role=current] .holder');
        for (const candidate of Array.from(frame?.querySelectorAll('*') ?? [])) {
            const commands = (candidate as Element & { commands?: Record<string, unknown> }).commands;
            if (typeof commands?.['play'] === 'function' && typeof commands['pause'] === 'function') return commands as { play: () => void; pause: () => void };
        }
        return undefined;
    };
    /** The bar's narration button: plays or pauses the shown slide's clip */
    const toggleClip = (): void => {
        const slide = shownSlide();
        if (read('clipPlaying') === true) slide?.pause();
        else slide?.play();
    };
    /** The path of a slide's narration clip: the `file` of its narration node */
    const clipPathOf = (key: string): string => `${childrenPath}.${key}.narration.file`;
    const narrationNodeOf = (key: string): boolean => {
        const node = store.get<unknown>(`${childrenPath}.${key}.narration`);
        return typeof node === 'object' && node !== null && typeof (node as Record<string, unknown>)['component'] === 'string';
    };
    /** Uploading while a clip is sent, failed after a refusal, else empty; it is cleared when another slide is shown */
    let clipState = '';
    /** The narration the checkbox turns back on: the last one that was not manual, auto at first */
    let playing: 'auto' | 'advance' = 'auto';
    let last = '';
    let syncing = false;
    const sync = (): void => {
        if (syncing) return;
        syncing = true;
        try {
            const all = keys();
            const shown = resolve();
            const index = all.indexOf(shown);
            const step = stepOf(shown);
            const lastIndex = all.indexOf(last);
            if (shown !== last && lastIndex >= 0) write(`${basePath}.direction`, index < lastIndex ? 'back' : 'forward');
            write(`${basePath}.shown`, shown);
            write(`${basePath}.following`, all[index + 1] ?? '');
            write(`${basePath}.preceding`, index > 0 ? (all[index - 1] ?? '') : '');
            write(`${basePath}.position`, index + 1);
            write(`${basePath}.count`, all.length);
            write(`${basePath}.counter`, all.length === 0 ? '' : fill(read('_counter'), index + 1, all.length));
            const slides: Record<string, string> = {};
            all.forEach((key, at) => {
                const own = placementOf(key, '_slide');
                slides[key] = own !== '' ? own : fill(read('_slideLabel'), at + 1, all.length);
            });
            write(`${basePath}.slides`, slides);
            const lang = language();
            const typed = shown === '' ? {} : notesAt(shown);
            const mine = noteOf(typed[lang]);
            write(`${basePath}.noteText`, mine !== undefined ? mine.text : shown === '' ? '' : placementOf(shown, '_notes'));
            write(`${basePath}.notesStale`, Object.entries(typed).some(([other, note]) => other !== lang && (noteOf(note)?.at ?? '') > (mine?.at ?? '')));
            if (shown !== last) clipState = '';
            const narratable = shown !== '' && narrationNodeOf(shown);
            const clip = narratable ? store.get<unknown>(clipPathOf(shown)) : undefined;
            write(`${basePath}.narratable`, narratable);
            write(`${basePath}.clipName`, isMediaRecord(clip) ? text((clip as { name?: unknown }).name) || text((clip as { type?: unknown }).type) : '');
            write(`${basePath}.clipState`, clipState);
            const src = narratable ? store.get<unknown>(`${childrenPath}.${shown}.narration.src`) : undefined;
            write(`${basePath}.clipReady`, isMediaRecord(clip) || (typeof src === 'string' && src !== ''));
            copyClip();
            const mode = narrationOf(read('narration'));
            if (mode !== 'manual') playing = mode;
            write(`${basePath}.autoplay`, mode !== 'manual');
            const narrating = read('view') === 'audience' && narrationOf(read('narration')) !== 'manual';
            write(`${basePath}.atStart`, index <= 0 && step === 0);
            write(`${basePath}.atEnd`, index >= all.length - 1 && step >= buildsAt(shown));
            all.forEach((key, at) => {
                if (!isSlide(key)) return;
                write(`${childrenPath}.${key}.step`, key === shown ? step : -1);
                write(`${childrenPath}.${key}.position`, at + 1);
                write(`${childrenPath}.${key}.narrate`, narrating && key === shown);
            });
            write(`${basePath}.announce`, all.length === 0 ? '' : `${slides[shown] ?? ''}, ${text(read('counter'))}`);
            if (shown !== last) {
                const changed = last !== '';
                last = shown;
                if (changed) element.dispatchEvent(new CustomEvent('change', { detail: shown, bubbles: true, composed: true }));
            }
        } finally {
            syncing = false;
        }
    };

    if (!isView(read('view'))) store.set(`${basePath}.view`, 'audience');
    sync();
    last = text(read('shown'));
    /** What sync reads: the slides, their names, notes and kind, and the builds of their children; not a change inside a slide's content */
    const watched = [
        activePath,
        stepPath,
        childrenPath,
        `${childrenPath}.$every.component`,
        `${childrenPath}.$every.placement`,
        `${childrenPath}.$every.placement.$all`,
        `${childrenPath}.$every.children`,
        `${childrenPath}.$every.children.$every.placement`,
        `${childrenPath}.$every.children.$every.placement.$all`,
        `${childrenPath}.$every.narration`,
        `${childrenPath}.$every.narration.file`,
        `${basePath}.view`,
        `${basePath}.narration`,
        `${basePath}.notes`,
        `${basePath}.notes.$all`,
        '$.locale',
        `${basePath}._counter`,
        `${basePath}._slideLabel`
    ];
    store.on(watched, sync);
    /** The players write their state often, so the bar copies it apart from sync */
    const played = [`${childrenPath}.$every.narration.playing`, `${childrenPath}.$every.narration.timeText`];
    store.on(played, copyClip);
    const looks = [`${ACTIVE_THEME}.theme`, `${ACTIVE_THEME}.mode`];
    copyLook();
    store.on(looks, copyLook);

    /**
     * The style panel stays beside the previous slide while it fits in the room there: the width .room is given and
     * the slide's height. Sizes come from a ResizeObserver and lookBelow is written one frame later, outside the
     * observer's callback. The panel's size does not depend on where it is, so the move cannot flip it back
     */
    const sizes = new Map<Element, { width: number; height: number }>();
    const SIZED = ['.looks', '.room', '.frame[data-role=previous]', '.end.first'];
    let fitFrame = 0;
    let watchFrame = 0;
    const fit = (): void => {
        fitFrame = 0;
        const root = element.shadowRoot;
        const panel = root?.querySelector('.looks');
        const room = root?.querySelector('.room');
        const own = panel ? sizes.get(panel) : undefined;
        const space = room ? sizes.get(room) : undefined;
        if (own === undefined || space === undefined) return;
        const slides = SIZED.slice(2).map((selector) => root?.querySelector(selector));
        const height = Math.max(0, ...slides.map((slide) => (slide ? (sizes.get(slide)?.height ?? 0) : 0)));
        write(`${basePath}.lookBelow`, own.width > space.width || own.height > height);
    };
    const resized = new ResizeObserver((entries) => {
        for (const entry of entries) {
            const box = entry.borderBoxSize[0];
            if (box !== undefined) sizes.set(entry.target, { width: box.inlineSize, height: box.blockSize });
        }
        if (fitFrame === 0) fitFrame = requestAnimationFrame(fit);
    });
    /** The panel, the room and the previous slide come and go with the view, so they are observed anew after a change */
    const watchLooks = (): void => {
        watchFrame = 0;
        resized.disconnect();
        sizes.clear();
        for (const selector of SIZED) {
            const target = element.shadowRoot?.querySelector(selector);
            if (target) resized.observe(target);
        }
    };
    const rewatch = (): void => {
        if (watchFrame === 0) watchFrame = requestAnimationFrame(watchLooks);
    };
    const placed = [`${basePath}.view`, `${basePath}.editableLook`, `${basePath}.preceding`];
    rewatch();
    store.on(placed, rewatch);

    /**
     * Shows a slide at a step: the step first, so the slide never shows with the step of the one before. Both writes
     * are made in one task, which state-sync sends and applies as one batch, so another window sees them together
     */
    const go = (key: string, step: number): void => {
        if (!keys().includes(key)) return;
        store.set(stepPath, step);
        store.set(activePath, key);
    };
    const select = (key: string): void => go(key, 0);
    const forward = (): void => {
        const all = keys();
        const shown = resolve();
        const index = all.indexOf(shown);
        const step = stepOf(shown);
        if (step < buildsAt(shown)) store.set(stepPath, step + 1);
        else if (index >= 0 && index < all.length - 1) go(all[index + 1] as string, 0);
    };
    const back = (): void => {
        const all = keys();
        const shown = resolve();
        const index = all.indexOf(shown);
        const step = stepOf(shown);
        if (step > 0) store.set(stepPath, step - 1);
        else if (index > 0) {
            const previous = all[index - 1] as string;
            go(previous, buildsAt(previous));
        }
    };

    // The presenter timer: it starts the first time the presenter view opens, and counts while it runs
    let elapsed = 0;
    let since: number | undefined;
    let ticker: ReturnType<typeof setInterval> | undefined;
    let timed = false;
    const now = (): number => elapsed + (since === undefined ? 0 : Date.now() - since);
    const tick = (): void => write(`${basePath}.clock`, clockText(now()));
    const startTimer = (): void => {
        if (since !== undefined) return;
        since = Date.now();
        ticker = setInterval(tick, 1000);
        store.set(`${basePath}.timing`, true);
    };
    const stopTimer = (): void => {
        if (since === undefined) return;
        elapsed = now();
        since = undefined;
        clearInterval(ticker);
        ticker = undefined;
        store.set(`${basePath}.timing`, false);
        tick();
    };
    const resetTimer = (): void => {
        elapsed = 0;
        if (since !== undefined) since = Date.now();
        tick();
    };

    const show = (view: unknown): void => {
        if (!isView(view)) return;
        store.set(`${basePath}.view`, view);
        if (view === 'presenter' && !timed) {
            timed = true;
            startTimer();
        }
    };
    const toggle = (view: View): void => show(read('view') === view ? 'audience' : view);

    const fullscreen = (): void => {
        if (isFull()) {
            void document.exitFullscreen().catch(() => undefined);
            return;
        }
        if (typeof element.requestFullscreen === 'function') void element.requestFullscreen().catch(() => undefined);
    };
    const onFullscreenChange = (): void => write(`${basePath}.full`, isFull());
    document.addEventListener('fullscreenchange', onFullscreenChange);

    const onKey = (event: KeyboardEvent): void => {
        if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
        const path = event.composedPath();
        const origin = path[0];
        const inside = path.includes(element);
        const loose = origin === document.body || origin === document.documentElement || origin === document;
        if (!inside && !(loose && decks.size === 1)) return;
        if (origin instanceof HTMLElement && (EDITABLE.has(origin.localName) || origin.isContentEditable)) return;
        const pressable = origin instanceof HTMLElement && PRESSABLE.has(origin.localName);
        const rtl = getComputedStyle(element).direction === 'rtl';
        const view = read('view');
        const key = event.key;
        if (key === (rtl ? 'ArrowLeft' : 'ArrowRight') || key === 'ArrowDown' || key === 'PageDown') forward();
        else if (key === (rtl ? 'ArrowRight' : 'ArrowLeft') || key === 'ArrowUp' || key === 'PageUp' || key === 'Backspace') back();
        else if ((key === ' ' || key === 'Enter') && !pressable) {
            if (view === 'overview') show('audience');
            else forward();
        } else if (key === 'Home' && keys()[0] !== undefined) select(keys()[0] as string);
        else if (key === 'End' && keys().length > 0) select(keys()[keys().length - 1] as string);
        else if (key === 'p' || key === 'P') toggle('presenter');
        else if (key === 'o' || key === 'O') {
            toggle('overview');
            if (read('view') === 'overview') focusIn('.pick[aria-current=true]');
        }
        else if (key === 'f' || key === 'F') fullscreen();
        else if (key === 'Escape' && view !== 'audience') show('audience');
        else return;
        event.preventDefault();
    };
    document.addEventListener('keydown', onKey);

    /** Writes the presenter's note for the shown slide in the language shown, empty text too while they type */
    const writeNote = (body: string): void => {
        const key = resolve();
        if (key === '' || read('editableNotes') === false) return;
        store.set(`${basePath}.notes.${key}`, { ...notesAt(key), [language()]: { text: body, at: new Date().toISOString() } });
    };
    /** A note left empty when the text area loses focus is removed, so the slide's _notes shows again */
    const settleNote = (body: string): void => {
        const key = resolve();
        const path = `${basePath}.notes.${key}.${language()}`;
        if (key !== '' && body === '' && store.get<unknown>(path) !== undefined) store.delete(path);
    };

    /** Sends a clip to the shown slide's narration `file`; the server writes the record there */
    const uploadClip = (file: File): void => {
        const key = resolve();
        if (key === '' || read('editableNarration') === false || !narrationNodeOf(key) || clipState === 'uploading') return;
        const type = file.type === '' ? typeFromName(file.name) : file.type.split(';')[0]?.trim().toLowerCase() ?? '';
        if (!CLIP_TYPES.includes(type)) {
            clipState = 'failed';
            sync();
            return;
        }
        const sent = type === file.type ? file : new File([file], file.name, { type });
        const target = store.resolve(clipPathOf(key));
        clipState = 'uploading';
        sync();
        uploadMedia(element, target, sent).then(
            (result) => {
                if (disposed) return;
                clipState = '';
                //the server wrote the record; until its change arrives the deck writes it where the server put it
                if (isMediaRecord(result.record) && !isMediaRecord(store.get<unknown>(result.path))) store.set(result.path, result.record as never);
                sync();
            },
            () => {
                if (disposed) return;
                clipState = 'failed';
                sync();
            }
        );
    };
    /** Removes the shown slide's clip: its narration `file` is emptied */
    const removeClip = (): void => {
        const key = resolve();
        if (key === '' || read('editableNarration') === false || !narrationNodeOf(key) || clipState === 'uploading') return;
        clipState = '';
        store.set(store.resolve(clipPathOf(key)), {} as never);
        sync();
    };
    let disposed = false;

    /** A slide's narration ended: with advance, in the audience view, the next slide is shown */
    const onNarrated = (): void => {
        if (narrationOf(read('narration')) !== 'advance' || read('view') !== 'audience') return;
        const all = keys();
        const index = all.indexOf(resolve());
        if (index >= 0 && index < all.length - 1) go(all[index + 1] as string, 0);
    };
    element.addEventListener('narrated', onNarrated);

    let swipe: { id: number; x: number; y: number } | undefined;

    host.commands = {
        select: (value?: unknown) => {
            if (typeof value === 'string' || typeof value === 'number') select(String(value));
        },
        next: forward,
        previous: back,
        show
    };

    return {
        roleOf: (key: unknown, shown: unknown, following: unknown, preceding: unknown): string => {
            if (key === shown) return 'current';
            if (key === following) return 'next';
            return key === preceding ? 'previous' : 'rest';
        },
        labelOf: (slides: unknown, key: unknown): string => {
            const label = typeof slides === 'object' && slides !== null && typeof key === 'string' ? (slides as Record<string, unknown>)[key] : undefined;
            return text(label);
        },
        onPrevious: back,
        onNext: forward,
        onView: (event: Event) => {
            const view = (event.currentTarget as HTMLElement | null)?.dataset['view'];
            if (view === 'presenter' || view === 'overview') toggle(view);
        },
        onPick: (event: Event) => {
            const key = (event.currentTarget as HTMLElement | null)?.dataset['key'];
            if (key === undefined) return;
            select(key);
            show('audience');
            focusIn('.stage');
        },
        onFullscreen: fullscreen,
        onToggleClip: toggleClip,
        onTheme: chooseTheme,
        onMode: chooseMode,
        onAccent: chooseAccent,
        hasThemes: (themes: unknown): boolean => typeof themes === 'object' && themes !== null && Object.keys(themes).length > 0,
        onTiming: () => {
            timed = true;
            if (since === undefined) startTimer();
            else stopTimer();
        },
        onReset: resetTimer,
        onNote: (event: Event) => {
            const target = event.currentTarget;
            if (target instanceof HTMLTextAreaElement) writeNote(target.value);
        },
        onNoteDone: (event: Event) => {
            const target = event.currentTarget;
            if (target instanceof HTMLTextAreaElement) settleNote(target.value);
        },
        clipTypes: (): string => CLIP_TYPES.join(','),
        onPickClip: () => {
            const picker = element.shadowRoot?.querySelector('.picker');
            if (picker instanceof HTMLInputElement) picker.click();
        },
        onClip: (event: Event) => {
            const input = event.currentTarget;
            if (!(input instanceof HTMLInputElement)) return;
            const file = input.files?.[0];
            input.value = '';
            if (file !== undefined) uploadClip(file);
        },
        onRemoveClip: removeClip,
        onAutoplay: (event: Event) => {
            const box = event.currentTarget;
            if (!(box instanceof HTMLInputElement) || read('editableNarration') === false) return;
            store.set(`${basePath}.narration`, box.checked ? playing : 'manual');
        },
        onPointerDown: (event: PointerEvent) => {
            swipe = read('view') === 'audience' && event.isPrimary && event.pointerType !== 'mouse' ? { id: event.pointerId, x: event.clientX, y: event.clientY } : undefined;
        },
        onPointerUp: (event: PointerEvent) => {
            const start = swipe;
            swipe = undefined;
            if (start === undefined || start.id !== event.pointerId) return;
            const dx = event.clientX - start.x;
            const dy = event.clientY - start.y;
            if (Math.abs(dx) < SWIPE || Math.abs(dx) < Math.abs(dy) * 1.5) return;
            const rtl = getComputedStyle(element).direction === 'rtl';
            if (dx < 0 !== rtl) forward();
            else back();
        },
        onPointerCancel: () => {
            swipe = undefined;
        },
        dispose: () => {
            disposed = true;
            clearInterval(ticker);
            store.off(watched, sync);
            store.off(played, copyClip);
            store.off(looks, copyLook);
            store.off(placed, rewatch);
            resized.disconnect();
            cancelAnimationFrame(fitFrame);
            cancelAnimationFrame(watchFrame);
            element.removeEventListener('narrated', onNarrated);
            document.removeEventListener('keydown', onKey);
            document.removeEventListener('fullscreenchange', onFullscreenChange);
            decks.delete(element);
            if (isFull()) void document.exitFullscreen().catch(() => undefined);
            delete host.commands;
        }
    };
}
