import { segmentKeys } from '@punyts/stateui-app/core';
import { bytesOf } from '../field/files.js';
import type { MediaRecord, MediaWindow } from '../field/files.js';

/**
 * Playing a media record through Media Source Extensions (docs/design/statenet-media.md, "Playing"): a `SourceBuffer` for
 * `type; codecs="<codec>"` takes `init` once, then the segments of a window of about `WINDOW_SEGMENTS` around the
 * playhead. The window moves on seeking and as playing goes on; segments behind it are removed from the buffer. While the
 * record is `live`, the window reaches past the last segment so appended segments arrive and are played as they come
 */

/** The segments a window holds around the playhead */
export const WINDOW_SEGMENTS = 4;

/** The segments a live window reaches past the last one written, for the ones the publisher appends next */
export const LIVE_AHEAD = 4;

/** Seconds of played media kept in the buffer behind the window before it is removed */
const KEEP_BEHIND_SECONDS = 10;

/** A window over segment indices */
export interface SegmentWindow {
    start: number;
    count: number;
}

/** The index of the segment that holds `time`: the last whose `at` is not after it (0 before the first) */
export function segmentAt(times: readonly number[], time: number): number {
    let found = 0;
    for (let index = 0; index < times.length; index += 1) {
        if ((times[index] as number) <= time) found = index;
        else break;
    }
    return found;
}

/**
 * The window to hold for the playhead at `current` over segments starting at `times`: one segment before the one
 * playing and the rest after, `size` in all, inside the segments there are. A live record's window also reaches
 * `ahead` past the last segment, so the segments appended next fall in it
 */
export function planWindow(times: readonly number[], current: number, live: boolean, size: number = WINDOW_SEGMENTS, ahead: number = LIVE_AHEAD): SegmentWindow {
    const playing = segmentAt(times, current);
    const start = Math.max(0, Math.min(playing - 1, times.length - size));
    const end = live ? Math.max(start + size, times.length + ahead) : Math.min(times.length, start + size);
    return { start, count: Math.max(1, end - start) };
}

/** The `MediaSource` the browser has: `ManagedMediaSource` when present (Safari on iOS), else `MediaSource` */
export function mediaSourceClass(scope: object = globalThis): typeof MediaSource | undefined {
    const found = scope as { ManagedMediaSource?: typeof MediaSource; MediaSource?: typeof MediaSource };
    return found.ManagedMediaSource ?? found.MediaSource;
}

/** The MIME type a source buffer takes for a record: its type and, when it names one, its codec */
export function sourceBufferType(record: Pick<MediaRecord, 'type' | 'codec'>): string {
    return record.codec === '' ? record.type : `${record.type}; codecs="${record.codec}"`;
}

/** True when the browser plays the record through MSE */
export function canPlayThroughMse(record: Pick<MediaRecord, 'type' | 'codec'>, scope: object = globalThis): boolean {
    const Source = mediaSourceClass(scope);
    if (Source === undefined || record.codec === '') return false;
    try {
        return Source.isTypeSupported(sourceBufferType(record));
    } catch {
        return false;
    }
}

/** What an MSE player needs from its component */
export interface MsePlayerHost {
    /** The record as the store holds it now */
    record(): MediaRecord | undefined;
    /** Opens a window over the record's segments (`openMediaWindow`); undefined when no host answers */
    openWindow(from: string, count: number): MediaWindow | undefined;
    /** The playhead, in seconds */
    current(): number;
    /** Called once when the media cannot be played this way */
    failed(): void;
}

/** A record played through MSE: `url` is the `blob:` URL of its media source */
export class MsePlayer {
    readonly url: string;
    readonly managed: boolean;
    private readonly source: MediaSource;
    private buffer: SourceBuffer | undefined;
    private window: MediaWindow | undefined;
    private planned: SegmentWindow | undefined;
    private initDone = false;
    private readonly appended = new Set<string>();
    private ended = false;
    private disposed = false;

    constructor(private readonly host: MsePlayerHost) {
        const Source = mediaSourceClass() as typeof MediaSource;
        this.managed = (globalThis as { ManagedMediaSource?: unknown }).ManagedMediaSource === Source;
        this.source = new Source();
        this.url = URL.createObjectURL(this.source);
        this.source.addEventListener('sourceopen', () => this.open(), { once: true });
    }

    /** Follows the record and the playhead: moves the window when it should, and appends what arrived */
    update(): void {
        if (this.disposed || this.buffer === undefined) return;
        this.plan();
        this.pump();
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.window?.close();
        this.window = undefined;
        URL.revokeObjectURL(this.url);
    }

    private open(): void {
        const record = this.host.record();
        if (this.disposed || record === undefined) return;
        try {
            this.buffer = this.source.addSourceBuffer(sourceBufferType(record));
            this.buffer.mode = 'segments';
        } catch {
            this.fail();
            return;
        }
        if (record.live !== true && typeof record.duration === 'number' && record.duration > 0) this.source.duration = record.duration;
        this.buffer.addEventListener('updateend', () => {
            this.evict();
            this.pump();
        });
        this.buffer.addEventListener('error', () => this.fail());
        this.update();
    }

    private fail(): void {
        if (this.disposed) return;
        this.dispose();
        this.host.failed();
    }

    private times(record: MediaRecord): number[] {
        return segmentKeys(record.segments).map((key) => record.segments[key]?.at ?? 0);
    }

    /** Opens the window, or moves it when the planned one changed */
    private plan(): void {
        const record = this.host.record();
        if (record === undefined) return;
        const next = planWindow(this.times(record), this.host.current(), record.live === true);
        if (this.planned !== undefined && this.planned.start === next.start && this.planned.count === next.count) return;
        this.planned = next;
        const from = `s${next.start}`;
        const resume = (): void => this.pump();
        if (this.window === undefined) {
            this.window = this.host.openWindow(from, next.count);
            this.window?.ready.then(resume, () => undefined);
        } else this.window.move(from, next.count).then(resume, () => undefined);
    }

    /** Appends `init`, then the next segment of the window whose text the store holds; ends the stream after the last */
    private pump(): void {
        const buffer = this.buffer;
        const record = this.host.record();
        if (this.disposed || buffer === undefined || buffer.updating || record === undefined || this.source.readyState !== 'open') return;
        if (!this.initDone && record.init !== undefined) {
            const init = bytesOf(record.init);
            if (init === undefined) return;
            this.initDone = true;
            this.append(buffer, init);
            return;
        }
        const keys = segmentKeys(record.segments);
        const window = this.planned ?? { start: 0, count: keys.length };
        for (let index = window.start; index < Math.min(keys.length, window.start + window.count); index += 1) {
            const key = keys[index] as string;
            if (this.appended.has(key)) continue;
            const bytes = bytesOf(record.segments[key]?.bytes);
            if (bytes === undefined) return;
            this.appended.add(key);
            this.append(buffer, bytes);
            return;
        }
        if (!this.ended && record.live !== true && keys.length > 0 && keys.every((key) => this.appended.has(key))) {
            this.ended = true;
            try {
                this.source.endOfStream();
            } catch {
                // the source closed meanwhile
            }
        }
    }

    private append(buffer: SourceBuffer, bytes: Uint8Array): void {
        try {
            buffer.appendBuffer(bytes as Uint8Array<ArrayBuffer>);
        } catch {
            // QuotaExceededError: drop what was played and try again at the next update
            this.evict();
        }
    }

    /** Removes from the buffer what lies well behind the window, and forgets those segments were appended */
    private evict(): void {
        const buffer = this.buffer;
        const record = this.host.record();
        if (buffer === undefined || buffer.updating || record === undefined || this.planned === undefined || buffer.buffered.length === 0) return;
        const keys = segmentKeys(record.segments);
        const startKey = keys[this.planned.start];
        if (startKey === undefined) return;
        const until = (record.segments[startKey]?.at ?? 0) - KEEP_BEHIND_SECONDS;
        const from = buffer.buffered.start(0);
        if (until <= from) return;
        for (const key of keys) if ((record.segments[key]?.at ?? 0) < until && keys.indexOf(key) < this.planned.start) this.appended.delete(key);
        this.ended = false;
        try {
            buffer.remove(from, until);
        } catch {
            // the buffer is busy; the next update tries again
        }
    }
}
