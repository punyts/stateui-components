import type { ControllerContext } from '@punyts/stateui';
import { inlineBytes, isMediaRecord, mediaUrlOf, openMediaWindow } from '../shared/field/files.js';
import type { MediaRecord } from '../shared/field/files.js';
import { MsePlayer, canPlayThroughMse } from '../shared/media/mse.js';
import { captionTracks, formatTime, mediaSource } from '../shared/media/media.js';
import { pictureSource } from '@punyts/stateui-2d/raster/source.js';

interface CommandHost {
    commands?: Record<string, () => void>;
}

/**
 * Plays `file` (a media record) or else `src` (an https URL
 * or a path of the app's own origin; anything else plays nothing) in a `video` or `audio` element with
 * the player's own controls. The media's events write the runtime `playing`, `current`, `duration`, `timeText` and
 * `failed`, and raise `play`, `pause` and `ended`; the seek slider sets the time, the mute button writes `muted`, the
 * captions button shows the first caption track or hides them all (`captionsOn`) and the full-screen button asks for
 * the player full screen.
 *
 * A `file` plays through Media Source Extensions when the browser has them (`ManagedMediaSource` first, else
 * `MediaSource`) and takes `type; codecs="<codec>"` (`MsePlayer`): `init`, then the segments of a window of about four
 * around the playhead, opened over `file.segments` with the bubbling `ui-media-window` event and moved on seeking and
 * playing. While the record is `live` the window follows the segments a publisher appends. Without MSE or for a type
 * it does not take, the player plays the URL the runtime's `mediaUrl` hook gives for the path (`/paths` with the read
 * grant), or a `blob:` URL of the bytes when the record holds them all as text. Keys on the player: `k` plays or pauses, `m` mutes, `c` toggles captions, `f` goes full
 * screen, and the arrows (outside the slider) move five seconds. A play the browser refuses (no gesture) leaves
 * `playing` false. When a file's media fails (its read grant ran out), the player asks for the URL once more and, when it
 * changed, plays on from the same time
 */
export default function controller({ element, store, basePath }: ControllerContext) {
    const host = element as Element & CommandHost;
    const path = (name: string): string => `${basePath}.${name}`;
    const read = (name: string): unknown => store.get<unknown>(path(name));
    const media = (): HTMLMediaElement | null => element.shadowRoot?.querySelector<HTMLMediaElement>('.media') ?? null;
    const raise = (name: string): void => {
        element.dispatchEvent(new CustomEvent(name, { bubbles: true, composed: true }));
    };

    const filePath = (): string => store.resolve(path('file'));
    const record = (): MediaRecord | undefined => {
        const file = read('file');
        return isMediaRecord(file) ? file : undefined;
    };
    /** The MSE player of `file`, and the type and codec it was made for */
    let player: { mse: MsePlayer; kind: string } | undefined;
    /** A `blob:` URL of the bytes of a record held all as text, revoked when the source changes */
    let blobUrl: string | undefined;
    const release = (): void => {
        player?.mse.dispose();
        player = undefined;
        if (blobUrl !== undefined) URL.revokeObjectURL(blobUrl);
        blobUrl = undefined;
    };
    /** The URL of a file without MSE: its `/paths` URL, else a `blob:` URL of its bytes when the record holds them all */
    const fileUrl = (file: MediaRecord): string => {
        const url = mediaUrlOf(element, filePath());
        if (url !== undefined) return url;
        const bytes = inlineBytes(file);
        if (bytes === undefined) return '';
        blobUrl = URL.createObjectURL(new Blob([bytes], { type: file.type }));
        return blobUrl;
    };
    /** The URL of `file` (an MSE `blob:` URL or `fileUrl`) when it is a media record, else of `src`; empty when neither plays */
    const sourceOf = (): string => {
        release();
        const file = record();
        shownKind = file === undefined ? undefined : `${file.type};${file.codec}`;
        if (file === undefined) return mediaSource(read('src'));
        if (!canPlayThroughMse(file)) return fileUrl(file);
        const mse = new MsePlayer({
            record,
            openWindow: (from, count) => openMediaWindow(element, `${filePath()}.segments`, from, count),
            current: () => media()?.currentTime ?? 0,
            failed: () => {
                if (player?.mse !== mse) return;
                player = undefined;
                const file = record();
                store.set(path('source'), file === undefined ? '' : fileUrl(file));
            }
        });
        player = { mse, kind: `${file.type};${file.codec}` };
        const shown = media();
        if (shown !== null && mse.managed) shown.disableRemotePlayback = true;
        return mse.url;
    };
    /** What the source was made for: the record's type and codec, or none */
    let shownKind: string | undefined;
    /** A change at `file` itself (another record) starts over; one inside it (a segment, its text, `live`) is followed */
    let fileQueued = false;
    let replaced = false;
    const onFile = (changed: string): void => {
        if (changed === path('file') || changed === filePath()) replaced = true;
        if (fileQueued) return;
        fileQueued = true;
        queueMicrotask(() => {
            fileQueued = false;
            const file = record();
            const kind = file === undefined ? undefined : `${file.type};${file.codec}`;
            const again = replaced || kind !== shownKind;
            replaced = false;
            if (again) refreshSource();
            else player?.mse.update();
        });
    };
    /** The time to go back to once a file's new URL has loaded; undefined while no retry waits */
    let resumeAt: number | undefined;
    /** A file's URL was asked for again after a failure; a second failure shows */
    let retried = false;

    const refreshSource = (): void => {
        resumeAt = undefined;
        retried = false;
        store.set(path('source'), sourceOf());
        store.set(path('failed'), false);
        store.set(path('playing'), false);
        store.set(path('current'), 0);
        store.set(path('duration'), 0);
        writeTime();
    };
    const refreshTracks = (): void => {
        const tracks = captionTracks(read('tracks'));
        store.set(path('captions'), tracks);
        store.set(path('hasCaptions'), Object.keys(tracks).length > 0);
    };
    const writeTime = (): void => {
        const current = read('current');
        const duration = read('duration');
        store.set(path('timeText'), `${formatTime(typeof current === 'number' ? current : 0)} / ${formatTime(typeof duration === 'number' ? duration : 0)}`);
    };
    const showCaptions = (on: boolean): void => {
        const list = media()?.textTracks;
        if (list === undefined) return;
        for (let i = 0; i < list.length; i++) {
            const track = list[i] as TextTrack;
            track.mode = on && i === 0 ? 'showing' : 'hidden';
        }
        store.set(path('captionsOn'), on && list.length > 0);
    };
    const play = (): void => {
        const element = media();
        if (element === null || read('source') === '') return;
        element.play().catch(() => store.set(path('playing'), false));
    };
    const pause = (): void => media()?.pause();
    const toggle = (): void => {
        if (read('playing') === true) pause();
        else play();
    };
    const seekBy = (seconds: number): void => {
        const element = media();
        if (element === null || !Number.isFinite(element.duration)) return;
        element.currentTime = Math.min(element.duration, Math.max(0, element.currentTime + seconds));
    };
    const fullscreen = (): void => {
        const player = element.shadowRoot?.querySelector<HTMLElement>('.player');
        if (player === null || player === undefined) return;
        if (document.fullscreenElement !== null) void document.exitFullscreen().catch(() => undefined);
        else void player.requestFullscreen?.().catch(() => undefined);
    };

    /** The muted attribute sets only the default; a change is written to the element */
    const applyMuted = (): void => {
        const element = media();
        if (element !== null) element.muted = read('muted') === true;
    };
    const mutedWatch = [path('muted')];
    store.on(mutedWatch, applyMuted);
    const sourceWatch = [path('src')];
    const fileWatch = [path('file'), path('file.$all')];
    const trackWatch = [path('tracks'), path('tracks.$all')];
    store.on(sourceWatch, refreshSource);
    store.on(fileWatch, onFile);
    store.on(trackWatch, refreshTracks);
    refreshSource();
    refreshTracks();

    host.commands = { play, pause, toggle };

    return {
        /** The poster to draw: `https:` or an SVG `data:` URL, also when it is linked; anything else draws none */
        pictureOf: pictureSource,
        onToggle: toggle,
        onPlay: (): void => {
            store.set(path('playing'), true);
            raise('play');
        },
        onPause: (): void => {
            store.set(path('playing'), false);
            raise('pause');
        },
        onEnded: (): void => {
            store.set(path('playing'), false);
            raise('ended');
        },
        onTime: (event: Event): void => {
            const target = event.currentTarget as HTMLMediaElement;
            store.set(path('current'), target.currentTime);
            player?.mse.update();
            store.set(path('duration'), Number.isFinite(target.duration) ? target.duration : 0);
            writeTime();
        },
        onLoaded: (event: Event): void => {
            const target = event.currentTarget as HTMLMediaElement;
            store.set(path('duration'), Number.isFinite(target.duration) ? target.duration : 0);
            if (resumeAt !== undefined) {
                target.currentTime = Math.min(resumeAt, Number.isFinite(target.duration) ? target.duration : resumeAt);
                resumeAt = undefined;
            }
            writeTime();
            showCaptions(read('captionsOn') === true);
        },
        onVolume: (event: Event): void => {
            const target = event.currentTarget as HTMLMediaElement;
            if (target.muted !== (read('muted') === true)) store.set(path('muted'), target.muted);
        },
        onError: (event: Event): void => {
            const file = read('file');
            if (!retried && player === undefined && isMediaRecord(file) && read('source') !== '') {
                retried = true;
                const fresh = mediaUrlOf(element, store.resolve(path('file')));
                if (fresh !== undefined && fresh !== read('source')) {
                    resumeAt = (event.currentTarget as HTMLMediaElement).currentTime;
                    store.set(path('source'), fresh);
                    return;
                }
            }
            if (read('source') !== '') store.set(path('failed'), true);
            store.set(path('playing'), false);
        },
        onSeek: (event: Event): void => {
            const element = media();
            const value = Number((event.currentTarget as HTMLInputElement).value);
            if (element !== null && Number.isFinite(value)) element.currentTime = value;
            player?.mse.update();
        },
        onMute: (): void => {
            store.set(path('muted'), read('muted') !== true);
        },
        onCaptions: (): void => showCaptions(read('captionsOn') !== true),
        onFullscreen: fullscreen,
        onKeyDown: (event: KeyboardEvent): void => {
            if (event.ctrlKey || event.metaKey || event.altKey) return;
            const fromSlider = event.target instanceof HTMLInputElement;
            let handled = true;
            if (event.key === 'k') toggle();
            else if (event.key === 'm') store.set(path('muted'), read('muted') !== true);
            else if (event.key === 'c' && read('hasCaptions') === true) showCaptions(read('captionsOn') !== true);
            else if (event.key === 'f' && read('kind') !== 'audio') fullscreen();
            else if (event.key === 'ArrowLeft' && !fromSlider) seekBy(-5);
            else if (event.key === 'ArrowRight' && !fromSlider) seekBy(5);
            else handled = false;
            if (handled) event.preventDefault();
        },
        dispose: (): void => {
            store.off(mutedWatch, applyMuted);
            store.off(sourceWatch, refreshSource);
            store.off(fileWatch, onFile);
            release();
            store.off(trackWatch, refreshTracks);
            delete host.commands;
        }
    };
}
