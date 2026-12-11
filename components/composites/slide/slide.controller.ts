import type { ControllerContext } from '@punyts/stateui';
import { isMediaRecord } from '../shared/field/files.js';
import { buildOf } from '../shared/slide/build.js';

interface CommandHost {
    commands?: Record<string, (value?: unknown) => void>;
}

/**
 * One slide. Its children are laid out by its layout (a column by default) inside a box of the deck's proportions
 * (16:9 unless the deck says otherwise), and the slide sets the theme's text, space and icon sizes for them as shares
 * of its own width, so a slide looks the same as a thumbnail, on a laptop and on a projector. `background` fills it,
 * `backdrop` (a node, usually an image) lies behind the content under a `dim` layer. A child whose placement `build`
 * is above the slide's `step` is hidden, keeping its place; the deck writes `step` (and `position`, the number the
 * footer shows with `numbered`), and a slide outside a deck shows every child.
 *
 * `narration` is a node, usually an audio `mediaPlayer`: the slide plays it when the deck sets `narrate` and pauses it
 * when `narrate` is cleared, through the commands of the first element in it that has `play` and `pause`. When that
 * clip ends while `narrate` is set, the slide raises `narrated`. The narration is hidden while it has no clip: no media
 * record in its `file` and no `src`. In a deck (`position` above 0) the player is mounted but not seen: the deck's bar
 * plays and pauses it. Commands `play` and `pause` reach the narration
 */
export default function controller({ element, store, basePath }: ControllerContext) {
    const host = element as Element & CommandHost;
    const narratePath = `${basePath}.narrate`;

    /** The narration's player: the first element under the narration box that has play and pause commands */
    const player = (): CommandHost['commands'] => {
        const box = element.shadowRoot?.querySelector('.narration');
        if (box === null || box === undefined) return undefined;
        for (const candidate of Array.from(box.querySelectorAll('*'))) {
            const commands = (candidate as Element & CommandHost).commands;
            if (commands !== undefined && typeof commands['play'] === 'function' && typeof commands['pause'] === 'function') return commands;
        }
        return undefined;
    };
    const play = (): void => player()?.['play']?.();
    const pause = (): void => player()?.['pause']?.();

    const follow = (): void => {
        if (store.get<unknown>(narratePath) === true) play();
        else pause();
    };
    store.on(narratePath, follow);
    /* the narration is drawn after the controller runs, so a slide shown at once starts on the next task */
    const first = setTimeout(() => {
        if (store.get<unknown>(narratePath) === true) play();
    }, 0);

    const onEnded = (event: Event): void => {
        const box = element.shadowRoot?.querySelector('.narration');
        if (box === null || box === undefined || !event.composedPath().includes(box)) return;
        if (store.get<unknown>(narratePath) !== true) return;
        element.dispatchEvent(new CustomEvent('narrated', { bubbles: true, composed: true }));
    };
    element.addEventListener('ended', onEnded);

    host.commands = { play, pause };

    return {
        hasClip: (file: unknown, src: unknown): boolean => isMediaRecord(file) || (typeof src === 'string' && src !== ''),
        isLater: (child: unknown, step: unknown): boolean => {
            const build = buildOf(child);
            return build > 0 && typeof step === 'number' && step >= 0 && build > step;
        },
        dispose: () => {
            clearTimeout(first);
            store.off(narratePath, follow);
            element.removeEventListener('ended', onEnded);
            delete host.commands;
        }
    };
}
