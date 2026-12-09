import { base64UrlDecode, isByteReference, isImportedTextRecord, isMediaRecord as isRecordOfMedia, segmentIndex, segmentKeys } from '@punyts/stateui-app/core';
import type { ByteReference, ImportedTextRecord, MediaRecord as CoreMediaRecord } from '@punyts/stateui-app/core';

/**
 * The media types ADR-0017 allows for an app's files, with `model/gltf-binary` (a GLB, G3.7) and audio and video that
 * `mediaPlayer` plays; `fileField.accept` can
 * narrow this list, never widen it. The server checks the same list (`ALLOWED_STREAM_TYPES` in `@punyts/statenet`),
 * which cannot import this library, so `files.test.ts` here and `detect.test.ts` there pin it to the same literal
 */
export const ALLOWED_FILE_TYPES: readonly string[] = [
    'image/png',
    'image/jpeg',
    'image/gif',
    'image/webp',
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'text/plain',
    'text/csv',
    'text/markdown',
    'application/json',
    'model/gltf-binary',
    'audio/mpeg',
    'audio/mp4',
    'audio/ogg',
    'audio/wav',
    'video/mp4',
    'video/webm'
];

/** The largest file, in bytes: 100 MiB (the runtime's `MAX_UPLOAD_BYTES`), which is also the default of `maxSize` */
export const MAX_FILE_SIZE = 100 * 1024 * 1024;

/** The file extensions of each allowed type, for the picker's `accept` hint and for a file the browser gives no type */
const EXTENSIONS: Readonly<Record<string, readonly string[]>> = {
    'image/png': ['png'],
    'image/jpeg': ['jpg', 'jpeg'],
    'image/gif': ['gif'],
    'image/webp': ['webp'],
    'application/pdf': ['pdf'],
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['docx'],
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['xlsx'],
    'text/plain': ['txt'],
    'text/csv': ['csv'],
    'text/markdown': ['md', 'markdown'],
    'application/json': ['json'],
    'model/gltf-binary': ['glb'],
    'audio/mpeg': ['mp3'],
    'audio/mp4': ['m4a'],
    'audio/ogg': ['ogg', 'oga', 'opus'],
    'audio/wav': ['wav'],
    'video/mp4': ['mp4', 'm4v'],
    'video/webm': ['webm']
};

/**
 * A media record as state holds it (docs/design/statenet-media.md, "Every byte is state"): `{ type, codec, size,
 * duration?, width?, height?, init?, segments: { s0: { at, bytes } … }, live? }`, its bytes base64url text or, for a
 * segment outside every open window, a byte reference `{ "@bytes": hex, size }`. A component names it by the state
 * path that holds it
 */
export type MediaRecord = Readonly<CoreMediaRecord>;

/** A text file the server imported into state: its `content`, no bytes */
export type TextRecord = Readonly<ImportedTextRecord>;

/** What an upload leaves in state: a media record, or an imported text record for a text file */
export type FileRecord = MediaRecord | TextRecord;

/** True when the value is a media record */
export function isMediaRecord(value: unknown): value is MediaRecord {
    return isRecordOfMedia(value);
}

/** True when the value is a media record or an imported text record: an item a `fileField` lists */
export function isFileRecord(value: unknown): value is FileRecord {
    return isRecordOfMedia(value) || isImportedTextRecord(value);
}

/** The first characters of a segment's text that `mediaIdentity` takes */
const IDENTITY_TEXT = 24;

/**
 * A short key that changes when a record is replaced: its size, its segment count and the hash of its first byte
 * reference or the first characters of its first bytes. Caches key on `<path>#<identity>`; it holds no `#`
 */
export function mediaIdentity(record: MediaRecord): string {
    const keys = segmentKeys(record.segments);
    const first = keys.length === 0 ? record.init : record.segments[keys[0] as string]?.bytes;
    const mark = first === undefined ? '' : typeof first === 'string' ? first.slice(0, IDENTITY_TEXT) : first['@bytes'];
    return `${record.size}.${keys.length}.${mark}`;
}

/** The media type without parameters, in lower case */
export function bareType(mediaType: string): string {
    return (mediaType.split(';')[0] ?? '').trim().toLowerCase();
}

/** The allowed type a file name's extension stands for, or an empty string */
export function typeFromName(name: string): string {
    const dot = name.lastIndexOf('.');
    if (dot < 0) return '';
    const extension = name.slice(dot + 1).toLowerCase();
    for (const [type, extensions] of Object.entries(EXTENSIONS)) if (extensions.includes(extension)) return type;
    return '';
}

/** The media type of a file: the type the browser gave, or (when it gave none) the one its extension stands for */
export function mediaTypeOf(file: { readonly name: string; readonly type: string }): string {
    const given = bareType(file.type);
    return given !== '' ? given : typeFromName(file.name);
}

/**
 * The types a field takes: `accept` narrowed to the allowed list (an entry outside it is dropped), or the whole list when
 * `accept` is empty or not a list. An `accept` whose entries are all outside the list takes nothing
 */
export function effectiveAccept(accept: unknown): readonly string[] {
    if (!Array.isArray(accept) || accept.length === 0) return ALLOWED_FILE_TYPES;
    const wanted = accept.filter((entry): entry is string => typeof entry === 'string').map(bareType);
    return ALLOWED_FILE_TYPES.filter((type) => wanted.includes(type));
}

/** The value of the picker's `accept` attribute for the types: each type and its extensions */
export function acceptAttribute(types: readonly string[]): string {
    return types.flatMap((type) => [type, ...(EXTENSIONS[type] ?? []).map((extension) => `.${extension}`)]).join(',');
}

/** The largest file the field takes: `maxSize` when it is a positive number, never more than `MAX_FILE_SIZE` */
export function effectiveMaxSize(maxSize: unknown): number {
    return typeof maxSize === 'number' && Number.isFinite(maxSize) && maxSize > 0 ? Math.min(maxSize, MAX_FILE_SIZE) : MAX_FILE_SIZE;
}

/** The most files the field holds: `maxFiles` when it is a positive integer, else 1 */
export function effectiveMaxFiles(maxFiles: unknown): number {
    return typeof maxFiles === 'number' && Number.isInteger(maxFiles) && maxFiles > 0 ? maxFiles : 1;
}

/** A size in the locale's number form: `812 B`, `1.5 KB`, `10 MB` (units of 1024) */
export function formatBytes(bytes: number, locale: string): string {
    const units = ['B', 'KB', 'MB', 'GB'];
    let value = Math.max(0, bytes);
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) {
        value /= 1024;
        unit += 1;
    }
    const options = { maximumFractionDigits: unit === 0 ? 0 : 1 };
    let format: Intl.NumberFormat;
    try {
        format = new Intl.NumberFormat(locale === '' ? 'en' : locale, options);
    } catch {
        format = new Intl.NumberFormat('en', options);
    }
    return `${format.format(value)} ${units[unit] as string}`;
}

/** Whole percent of a transfer, 0 to 100 */
export function percentOf(loaded: number, total: number): number {
    if (!(total > 0)) return 0;
    return Math.max(0, Math.min(100, Math.floor((loaded / total) * 100)));
}

/** The codes an upload or a read rejects with (the runtime's `TRANSFER_ERROR_CODES`) */
export const MEDIA_ERROR_CODES: readonly string[] = ['too_large', 'unsupported_type', 'quota', 'not_found', 'unauthorized', 'refused', 'offline', 'cancelled', 'internal'];

/** The code of a rejected upload or read: the error's own `code` when it is one the runtime names, else `internal` */
export function mediaErrorCode(error: unknown): string {
    const code = typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined;
    return typeof code === 'string' && MEDIA_ERROR_CODES.includes(code) ? code : 'internal';
}

/** The event that uploads a file through the host's `upload` hook (the dispatcher answers it; unanswered without a hook) */
export const MEDIA_UPLOAD_EVENT = 'ui-media-upload';

/** The event that opens a window over a record's segments through the host's `openMediaWindow` hook */
export const MEDIA_WINDOW_EVENT = 'ui-media-window';

/** The event that asks the host for the URL a record is read from (the runtime's `mediaUrl` hook) */
export const MEDIA_URL_EVENT = 'ui-media-url';

/** The most segments one window holds (the runtime's `MAX_WINDOW_SEGMENTS`) */
export const MAX_WINDOW_SEGMENTS = 64;

/**
 * The URL of the record at the resolved state `path` on the `/paths` route with the read grant the runtime holds,
 * asked for with the bubbling, composed `ui-media-url` event raised on `target`. Undefined when nothing answers (the
 * host serves no paths by URL) or the host has no URL for the path
 */
export function mediaUrlOf(target: EventTarget, path: string): string | undefined {
    let url: string | undefined;
    const detail = {
        path,
        respond: (answer: string | undefined): void => {
            url = typeof answer === 'string' && answer !== '' ? answer : undefined;
        }
    };
    target.dispatchEvent(new CustomEvent(MEDIA_URL_EVENT, { detail, bubbles: true, composed: true }));
    return url;
}

/**
 * A window over a record's segments: while it is open the host keeps the text of `count` segments from `from` (and the
 * record's `init`) in the store. `ready` and `move` resolve once the text is there, and reject with `{ code }`
 */
export interface MediaWindow {
    readonly ready: Promise<void>;
    move(from: string, count: number): Promise<void>;
    close(): void;
}

/**
 * Opens a window over the segments at the resolved state `segmentsPath` (a record's path and `.segments`) with the
 * bubbling, composed `ui-media-window` event raised on `target` (the dispatcher answers it with
 * `hooks.openMediaWindow`); undefined when nothing answers
 */
export function openMediaWindow(target: EventTarget, segmentsPath: string, from: string, count: number): MediaWindow | undefined {
    let window: MediaWindow | undefined;
    const detail = {
        path: segmentsPath,
        from,
        count,
        respond: (answer: MediaWindow): void => {
            window = answer;
        }
    };
    target.dispatchEvent(new CustomEvent(MEDIA_WINDOW_EVENT, { detail, bubbles: true, composed: true }));
    return window;
}

/** The types of the app's files that are pictures: what a `paintField` background and a `drawImage` file may be */
export const IMAGE_FILE_TYPES: readonly string[] = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];

/** Reads state by resolved path: the store's `get` */
export interface StateReader {
    get<T>(path: string): T;
}

/** A record and its bytes, joined: `init` then the segments in order */
export interface StoredMedia {
    readonly record: MediaRecord;
    readonly data: ArrayBuffer;
}

/** Reads the record at a resolved state path and its bytes; rejects with an object whose `code` names the failure */
export type ReadStoredMedia = (path: string, signal: AbortSignal) => Promise<StoredMedia>;

/** The bytes of a value of a record: base64url text decoded; undefined for a reference or text that is not base64url */
export function bytesOf(value: string | ByteReference | undefined): Uint8Array | undefined {
    return typeof value === 'string' ? base64UrlDecode(value) : undefined;
}

/**
 * The windows that bring a record's references into the store: one per run of at most `max` segments from the first
 * key that holds a reference to the last, in key order. An `init` reference alone asks for the first segment
 */
export function windowRanges(record: MediaRecord, max: number = MAX_WINDOW_SEGMENTS): { from: string; count: number }[] {
    const keys = segmentKeys(record.segments);
    const wanted = keys.filter((key) => isByteReference(record.segments[key]?.bytes)).map((key) => segmentIndex(key) as number);
    if (wanted.length === 0 && isByteReference(record.init) && keys.length > 0) wanted.push(segmentIndex(keys[0] as string) as number);
    const ranges: { from: string; count: number }[] = [];
    let start: number | undefined;
    let last = 0;
    for (const index of wanted) {
        if (start !== undefined && index - start < max) {
            last = index;
            continue;
        }
        if (start !== undefined) ranges.push({ from: `s${start}`, count: last - start + 1 });
        start = index;
        last = index;
    }
    if (start !== undefined) ranges.push({ from: `s${start}`, count: last - start + 1 });
    return ranges;
}

/** Joins byte arrays into one buffer */
export function joinBytes(parts: readonly Uint8Array[]): ArrayBuffer {
    const total = parts.reduce((sum, part) => sum + part.byteLength, 0);
    const joined = new Uint8Array(total);
    let at = 0;
    for (const part of parts) {
        joined.set(part, at);
        at += part.byteLength;
    }
    return joined.buffer;
}

/** The record's bytes when every one is text in the record: `init` then the segments; undefined when any is a reference */
export function inlineBytes(record: MediaRecord): ArrayBuffer | undefined {
    const parts: Uint8Array[] = [];
    if (record.init !== undefined) {
        const init = bytesOf(record.init);
        if (init === undefined) return undefined;
        parts.push(init);
    }
    for (const key of segmentKeys(record.segments)) {
        const bytes = bytesOf(record.segments[key]?.bytes);
        if (bytes === undefined) return undefined;
        parts.push(bytes);
    }
    return joinBytes(parts);
}

/**
 * Reads the media record at the resolved state `path` and all its bytes. Bytes the store holds as text are decoded;
 * for references it opens windows of at most `MAX_WINDOW_SEGMENTS` over `<path>.segments` one at a time
 * (`openMediaWindow`), reads the text the host wrote and closes each. Rejects with `{ code }`: `not_found` without a
 * record or when the host wrote no text, `offline` when no host answers the window, `cancelled` when `signal` aborts,
 * the window's code otherwise
 */
export async function readMedia(target: EventTarget, state: StateReader, path: string, signal: AbortSignal): Promise<StoredMedia> {
    const record = state.get<unknown>(path);
    if (!isMediaRecord(record)) throw { code: 'not_found' };
    const inline = inlineBytes(record);
    if (inline !== undefined) return { record, data: inline };
    const segments = new Map<string, Uint8Array>();
    let init = bytesOf(record.init);
    for (const range of windowRanges(record)) {
        if (signal.aborted) throw { code: 'cancelled' };
        const window = openMediaWindow(target, `${path}.segments`, range.from, range.count);
        if (window === undefined) throw { code: 'offline' };
        const abort = (): void => window.close();
        signal.addEventListener('abort', abort, { once: true });
        try {
            await window.ready;
            const fresh = state.get<unknown>(path);
            if (!isMediaRecord(fresh)) throw { code: 'not_found' };
            init ??= bytesOf(fresh.init);
            const first = segmentIndex(range.from) as number;
            for (let index = first; index < first + range.count; index += 1) {
                const bytes = bytesOf(fresh.segments[`s${index}`]?.bytes);
                if (bytes !== undefined) segments.set(`s${index}`, bytes);
            }
        } finally {
            signal.removeEventListener('abort', abort);
            window.close();
        }
    }
    if (signal.aborted) throw { code: 'cancelled' };
    const parts: Uint8Array[] = [];
    if (record.init !== undefined) {
        if (init === undefined) throw { code: 'not_found' };
        parts.push(init);
    }
    for (const key of segmentKeys(record.segments)) {
        const bytes = segments.get(key) ?? bytesOf(record.segments[key]?.bytes);
        if (bytes === undefined) throw { code: 'not_found' };
        parts.push(bytes);
    }
    return { record, data: joinBytes(parts) };
}

/** Where the server put the record of an upload, and the record */
export interface Uploaded {
    /** The state path of the record: the path asked for, or the new item's path when that path holds a list */
    readonly path: string;
    readonly record: FileRecord;
}

/** The options of `uploadMedia` */
export interface UploadMediaOptions {
    readonly onProgress?: (progress: { loaded: number; total: number }) => void;
    readonly signal?: AbortSignal;
}

/**
 * Uploads `file` to the resolved state `path` with the bubbling, composed `ui-media-upload` event raised on `target`
 * (the dispatcher answers it with `hooks.upload`, which posts to `/paths`). The server writes the record at `path`,
 * or appends it when `path` holds a list. The promise rejects with `{ code }`: `offline` when nothing answers
 */
export function uploadMedia(target: EventTarget, path: string, file: File, options: UploadMediaOptions = {}): Promise<Uploaded> {
    return new Promise((resolve, reject) => {
        let answered = false;
        const detail = {
            path,
            file,
            ...(options.onProgress === undefined ? {} : { onProgress: options.onProgress }),
            ...(options.signal === undefined ? {} : { signal: options.signal }),
            respond: (result: Promise<Uploaded>): void => {
                answered = true;
                result.then(resolve, reject);
            }
        };
        target.dispatchEvent(new CustomEvent(MEDIA_UPLOAD_EVENT, { detail, bubbles: true, composed: true }));
        if (!answered) reject({ code: 'offline' });
    });
}

/**
 * Reads a stored picture and decodes it to an `ImageBitmap` (`createImageBitmap` on a `Blob`, which the frame's
 * `img-src` does not govern). Rejects with `{ reason }`: the read's code (`mediaErrorCode`), or `not_an_image` when the
 * bytes do not decode
 */
export function readImageBitmap(read: ReadStoredMedia, path: string, signal: AbortSignal): Promise<ImageBitmap> {
    return read(path, signal).then(
        ({ record, data }) =>
            createImageBitmap(new Blob([data], { type: record.type })).catch(() => {
                throw { reason: 'not_an_image' };
            }),
        (error: unknown) => {
            throw { reason: mediaErrorCode(error) };
        }
    );
}
