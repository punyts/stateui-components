import type { ControllerContext } from '@punyts/stateui';
import { runtimePath } from '@punyts/stateui-app/core';
import { isMediaRecord } from '../shared/field/files.js';
import { buildsOf } from '../shared/slide/build.js';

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
/** The slide links the deck keeps, by the runtime key of the slide each follows */
const SLIDE_LINKS = { shownSlide: 'shown', precedingSlide: 'preceding', followingSlide: 'following' } as const;
type SlideLink = keyof typeof SLIDE_LINKS;
const LINK_NAMES = Object.keys(SLIDE_LINKS) as SlideLink[];
/** The runtime properties other nodes may link to by node reference: each is linked from the deck's runtime branch */
const EXPOSED = ['view', 'themeName', 'mode', 'shown', 'following', 'preceding', 'position', 'count', 'counter', 'clipReady', 'clipPlaying', 'clipTime', 'clipMissing', 'atStart', 'atEnd', 'full', 'playIcon', 'fullIcon'] as const;

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/** Where the app keeps the theme and mode it shows */
const ACTIVE_THEME = '$.theme.active';
const MODES: readonly string[] = ['light', 'dark', 'contrast', 'system'];
const narrationOf = (value: unknown): Narration => (typeof value === 'string' && (NARRATIONS as readonly string[]).includes(value) ? (value as Narration) : 'auto');
const isView = (value: unknown): value is View => typeof value === 'string' && (VIEWS as readonly string[]).includes(value);
const fill = (template: unknown, index: number, count: number): string =>
    text(template).replaceAll('{index}', String(index)).replaceAll('{count}', String(count));

/**
 * A presentation. Its children are the slides, each in a frame of the deck's `aspect`, shown one at a time and never
 * removed, so their state survives. `active` (the slide) and `step` (the builds shown on it) are the author's and sync
 * like any node property, so two windows of one app follow each other; the first key stands in for an empty or
 * unknown `active`, and `step` is held to the slide's builds (the highest placement `build` of a `slide`'s children).
 * Forward shows the next build and, past the last, the next slide at step 0; back hides the last build and, at step 0,
 * shows the previous slide with every build. The runtime `shown`, `following`, `preceding`, `position`, `count`,
 * `counter`, `atStart` and `atEnd` describe where the deck is; each `slide` child is given its `step` (-1, all shown, on
 * every slide but the shown one) and `position`. A change of `shown` raises `change` with its key.
 *
 * The deck draws no controls of its own: its `header`, `presenter` and `footer` slots hold nodes that link to its state
 * by node reference (`#deck.counter`) and send it commands. `shownSlide`, `precedingSlide` and `followingSlide` are store
 * links the deck re-points at its children as the shown slide changes, so a `slideView` linked to one draws that slide;
 * at the first or last slide `precedingSlide` or `followingSlide` points at nothing. The presenter slot shows in place of
 * the stage in the presenter view; the slides stay mounted under it.
 *
 * `narration` decides what a slide's clip does: the deck writes `narrate` on the shown slide while this window shows
 * the audience view and narration is not `manual`, and with `advance` it shows the next slide when that slide raises
 * `narrated`. `clipReady`, `clipMissing`, `clipPlaying` and `clipTime` describe the shown slide's clip and the `play`
 * command plays or pauses it. `accent` recolours the slides with one of the theme's chart colours. `themeName` and `mode`
 * follow the app's active theme and mode, and a write of either (a style control linked to them) sets the app's.
 *
 * `view` is per window: audience, presenter or overview (every slide; choosing one shows it in the audience view).
 * Keys work while focus is in the deck, or nowhere in particular when the deck is the only one mounted, not in a text
 * field: Right, Down, Space, PageDown and Enter go forward, Left, Up, PageUp and Backspace back (Left and Right swap in
 * right-to-left text), Home and End to the first and last slide, P and O switch to the presenter view and the overview
 * and back, F switches full screen and Escape goes back to the audience view. A sideways swipe of a finger or pen on the
 * stage moves too. Commands: `select` (a key), `next`, `previous`, `show` (a view), `fullscreen` and `play`
 */
export default function controller({ element, store, basePath }: ControllerContext) {
    const host = element as Element & CommandHost;
    const read = (name: string): unknown => store.get<unknown>(`${basePath}.${name}`);
    const activePath = `${basePath}.active`;
    const stepPath = `${basePath}.step`;
    const childrenPath = `${basePath}.children`;
    const runtime = runtimePath(basePath);
    /** Where a slide link points when there is no slide to follow: a path that never holds data */
    const nowhere = `${runtime}.noSlide`;
    let disposed = false;
    //the store creates no parents, so each missing object between `$.runtime.nodes` and the deck's branch is written first
    const segments = runtime.split('.');
    for (let length = 3; length <= segments.length; length++) {
        const prefix = segments.slice(0, length).join('.');
        if (store.get<unknown>(prefix) === undefined) store.set(prefix, {});
    }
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
    const isFull = (): boolean => (element.getRootNode() as Document | ShadowRoot).fullscreenElement === element;
    const focusIn = (selector: string): void => {
        const target = element.shadowRoot?.querySelector(selector);
        if (target instanceof HTMLElement) target.focus();
    };

    /**
     * The slide links: a link per name in the deck's runtime branch, where a node reference such as `#deck.shownSlide`
     * reads, re-pointed at the child it follows. Re-pointing notifies the aliases down a chain of links; making a link
     * does not
     */
    const pointed = new Map<SlideLink, string>();
    const point = (name: SlideLink, force = false): void => {
        const key = text(read(SLIDE_LINKS[name]));
        const target = key !== '' && childOf(key) !== undefined ? `${childrenPath}.${key}` : nowhere;
        if (!force && pointed.get(name) === target) return;
        //a re-point to the target it has may tell no one, so a forced one goes by nowhere
        if (force && target !== nowhere) store.link(`${runtime}.${name}`, nowhere, { allowMissing: true });
        if (store.link(`${runtime}.${name}`, target, { allowMissing: true })) pointed.set(name, target);
    };
    const pointAll = (force = false): void => {
        for (const name of LINK_NAMES) point(name, force);
    };

    /** Copies the shown slide's player state (playing, time) for the play command's button */
    const copyClip = (): void => {
        const shown = text(read('shown'));
        const at = (name: string): unknown => (shown === '' ? undefined : store.get<unknown>(`${childrenPath}.${shown}.narration.${name}`));
        write(`${basePath}.clipPlaying`, at('playing') === true);
        write(`${basePath}.playIcon`, at('playing') === true ? 'player-pause' : 'player-play');
        write(`${basePath}.clipTime`, text(at('timeText')));
    };
    type Playable = { play: () => void; pause: () => void };
    const playable = (candidate: Element): Playable | undefined => {
        const commands = (candidate as Element & { commands?: Record<string, unknown> }).commands;
        return typeof commands?.['play'] === 'function' && typeof commands['pause'] === 'function' ? (commands as Playable) : undefined;
    };
    /** The shown slide's element: the first element in the current frame that has the slide's play and pause commands */
    const shownSlide = (): Playable | undefined => {
        const frame = element.shadowRoot?.querySelector('.frame[data-role=current] .holder');
        for (const candidate of Array.from(frame?.querySelectorAll('*') ?? [])) {
            const commands = playable(candidate);
            if (commands !== undefined) return commands;
        }
        return undefined;
    };
    /** The slides the deck's slots draw again (a slideView of the shown slide), through the shadow roots between */
    const slotSlides = (): Playable[] => {
        const found: Playable[] = [];
        const walk = (root: Element | ShadowRoot): void => {
            for (const candidate of Array.from(root.children)) {
                const commands = candidate.localName === 'ui-slide' ? playable(candidate) : undefined;
                if (commands !== undefined) found.push(commands);
                if (candidate.shadowRoot) walk(candidate.shadowRoot);
                walk(candidate);
            }
        };
        const slot = element.shadowRoot?.querySelector('.presenter');
        if (slot) walk(slot);
        return found;
    };
    /**
     * Plays or pauses the shown slide's clip. It plays from the stage's copy of the slide; a slot that draws the slide
     * again has a player of its own, so a pause stops every copy
     */
    const toggleClip = (): void => {
        if (read('clipPlaying') === true) {
            shownSlide()?.pause();
            for (const slide of slotSlides()) slide.pause();
        } else shownSlide()?.play();
    };
    const narrationNodeOf = (key: string): boolean => {
        const node = store.get<unknown>(`${childrenPath}.${key}.narration`);
        return typeof node === 'object' && node !== null && typeof (node as Record<string, unknown>)['component'] === 'string';
    };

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
            pointAll();
            write(`${basePath}.position`, index + 1);
            write(`${basePath}.count`, all.length);
            write(`${basePath}.counter`, all.length === 0 ? '' : fill(read('_counter'), index + 1, all.length));
            const slides: Record<string, string> = {};
            all.forEach((key, at) => {
                const own = placementOf(key, '_slide');
                slides[key] = own !== '' ? own : fill(read('_slideLabel'), at + 1, all.length);
            });
            write(`${basePath}.slides`, slides);
            const narratable = shown !== '' && narrationNodeOf(shown);
            const clip = narratable ? store.get<unknown>(`${childrenPath}.${shown}.narration.file`) : undefined;
            const src = narratable ? store.get<unknown>(`${childrenPath}.${shown}.narration.src`) : undefined;
            const ready = isMediaRecord(clip) || (typeof src === 'string' && src !== '');
            write(`${basePath}.clipReady`, ready);
            write(`${basePath}.clipMissing`, !ready);
            copyClip();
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
    /** The app's active theme and mode onto themeName and mode, which a style panel's controls link to */
    const copyLook = (): void => {
        const theme = text(store.get<unknown>(`${ACTIVE_THEME}.theme`));
        const mode = text(store.get<unknown>(`${ACTIVE_THEME}.mode`));
        if (read('themeName') !== theme) store.set(`${basePath}.themeName`, theme);
        if (read('mode') !== mode) store.set(`${basePath}.mode`, mode);
    };
    /** A themeName or mode written by a control becomes the app's active theme or mode; an empty theme or unknown mode is put back */
    const applyLook = (): void => {
        const theme = text(read('themeName'));
        const mode = text(read('mode'));
        if (theme !== '' && store.get<unknown>(`${ACTIVE_THEME}.theme`) !== theme) store.set(`${ACTIVE_THEME}.theme`, theme);
        if (MODES.includes(mode) && store.get<unknown>(`${ACTIVE_THEME}.mode`) !== mode) store.set(`${ACTIVE_THEME}.mode`, mode);
        //a value the app cannot show goes back to the active one
        copyLook();
    };
    copyLook();
    const activeLook = [`${ACTIVE_THEME}.theme`, `${ACTIVE_THEME}.mode`];
    const ownLook = [`${basePath}.themeName`, `${basePath}.mode`];
    store.on(activeLook, copyLook);
    store.on(ownLook, applyLook);
    sync();
    last = text(read('shown'));
    /**
     * Links each exposed property from the runtime branch to the value the deck writes; a node reference reaches it
     * there. Links made before the deck starts point at `$.runtime.empty` until this re-points them
     */
    const expose = (): void => {
        for (const name of EXPOSED) store.link(`${runtime}.${name}`, `${basePath}.${name}`);
    };
    expose();
    /** What sync reads: the slides, their names and kind, and the builds of their children; not a change inside a slide's content */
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
        `${childrenPath}.$every.narration.src`,
        `${basePath}.view`,
        `${basePath}.narration`,
        `${basePath}._counter`,
        `${basePath}._slideLabel`
    ];
    store.on(watched, sync);
    /** The players write their state often, so it is copied apart from sync */
    const played = [`${childrenPath}.$every.narration.playing`, `${childrenPath}.$every.narration.timeText`];
    store.on(played, copyClip);
    /** Links to the deck applied after it started are pointed again, so the nodes that follow them are told */
    queueMicrotask(() => {
        if (disposed) return;
        expose();
        pointAll(true);
    });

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

    const show = (view: unknown): void => {
        if (isView(view)) store.set(`${basePath}.view`, view);
    };
    const toggle = (view: View): void => show(read('view') === view ? 'audience' : view);

    const fullscreen = (): void => {
        if (isFull()) {
            void document.exitFullscreen().catch(() => undefined);
            return;
        }
        if (typeof element.requestFullscreen === 'function') void element.requestFullscreen().catch(() => undefined);
    };
    const onFullscreenChange = (): void => {
        write(`${basePath}.full`, isFull());
        write(`${basePath}.fullIcon`, isFull() ? 'minimize' : 'maximize');
    };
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
        show,
        fullscreen,
        play: toggleClip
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
        onPick: (event: Event) => {
            const key = (event.currentTarget as HTMLElement | null)?.dataset['key'];
            if (key === undefined) return;
            select(key);
            show('audience');
            focusIn('.stage');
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
            store.off(watched, sync);
            store.off(played, copyClip);
            store.off(activeLook, copyLook);
            store.off(ownLook, applyLook);
            for (const name of [...LINK_NAMES, ...EXPOSED]) store.unlink(`${runtime}.${name}`);
            element.removeEventListener('narrated', onNarrated);
            document.removeEventListener('keydown', onKey);
            document.removeEventListener('fullscreenchange', onFullscreenChange);
            decks.delete(element);
            if (isFull()) void document.exitFullscreen().catch(() => undefined);
            delete host.commands;
        }
    };
}
