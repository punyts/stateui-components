import { describe, expect, it, vi } from 'vitest';
import {
    ALLOWED_FILE_TYPES,
    MAX_FILE_SIZE,
    acceptAttribute,
    effectiveAccept,
    effectiveMaxFiles,
    effectiveMaxSize,
    formatBytes,
    isFileRecord,
    isMediaRecord,
    mediaTypeOf,
    percentOf,
    inlineBytes,
    mediaErrorCode,
    mediaIdentity,
    mediaUrlOf,
    readMedia,
    typeFromName,
    uploadMedia,
    windowRanges
} from './files.js';

const HASH = 'a'.repeat(64);
const reference = (size: number) => ({ '@bytes': HASH, size });
const inline = { type: 'image/png', codec: '', size: 2, segments: { s0: { at: 0, bytes: 'AQ' }, s1: { at: 1, bytes: 'Ag' } } };

/** An event target that answers the stream events the way the dispatcher does, with `answer` */
function answering(answer: (detail: Record<string, unknown>) => unknown): EventTarget {
    const target = new EventTarget();
    for (const name of ['ui-media-upload', 'ui-media-window', 'ui-media-url']) {
        target.addEventListener(name, (event) => {
            const detail = (event as CustomEvent<Record<string, unknown>>).detail;
            (detail.respond as (value: unknown) => void)(answer(detail));
        });
    }
    return target;
}

describe('file field helpers', () => {
    it('should list exactly the ADR-0017 types, GLB, audio and video, and a 100 MiB limit', () => {
        // Assert: the same literal as `detect.test.ts` in @punyts/statenet (`ALLOWED_STREAM_TYPES`), which cannot import this list
        expect(ALLOWED_FILE_TYPES).toEqual([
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
        ]);
        expect(ALLOWED_FILE_TYPES).not.toContain('text/html');
        expect(ALLOWED_FILE_TYPES).not.toContain('model/gltf+json');
        expect(ALLOWED_FILE_TYPES).not.toContain('image/svg+xml');
        expect(MAX_FILE_SIZE).toBe(104857600);
    });

    it('should narrow accept to the allowed list and never widen it', () => {
        // Assert
        expect(effectiveAccept([])).toEqual(ALLOWED_FILE_TYPES);
        expect(effectiveAccept(undefined)).toEqual(ALLOWED_FILE_TYPES);
        expect(effectiveAccept(['image/png', 'application/pdf'])).toEqual(['image/png', 'application/pdf']);
        expect(effectiveAccept(['image/png', 'text/html', 'image/svg+xml'])).toEqual(['image/png']);
        expect(effectiveAccept(['text/html'])).toEqual([]);
        expect(effectiveAccept(['IMAGE/PNG; charset=x'])).toEqual(['image/png']);
    });

    it('should clamp maxSize to 100 MiB and read maxFiles as a positive integer', () => {
        // Assert
        expect(effectiveMaxSize(undefined)).toBe(MAX_FILE_SIZE);
        expect(effectiveMaxSize(500)).toBe(500);
        expect(effectiveMaxSize(MAX_FILE_SIZE + 1)).toBe(MAX_FILE_SIZE);
        expect(effectiveMaxSize(0)).toBe(MAX_FILE_SIZE);
        expect(effectiveMaxFiles(undefined)).toBe(1);
        expect(effectiveMaxFiles(3)).toBe(3);
        expect(effectiveMaxFiles(0)).toBe(1);
        expect(effectiveMaxFiles(1.5)).toBe(1);
    });

    it('should take the type from the browser, else from the extension', () => {
        // Assert
        expect(mediaTypeOf({ name: 'a.png', type: 'image/png' })).toBe('image/png');
        expect(mediaTypeOf({ name: 'notes.MD', type: '' })).toBe('text/markdown');
        expect(mediaTypeOf({ name: 'data.csv', type: 'text/csv; charset=utf-8' })).toBe('text/csv');
        expect(mediaTypeOf({ name: 'run.exe', type: '' })).toBe('');
        expect(mediaTypeOf({ name: 'Chair.GLB', type: '' })).toBe('model/gltf-binary');
        expect(mediaTypeOf({ name: 'scene.gltf', type: '' })).toBe('');
        expect(typeFromName('noextension')).toBe('');
    });

    it('should build the picker accept hint with types and extensions', () => {
        // Assert
        expect(acceptAttribute(['image/jpeg', 'text/markdown'])).toBe('image/jpeg,.jpg,.jpeg,text/markdown,.md,.markdown');
        expect(acceptAttribute(['model/gltf-binary'])).toBe('model/gltf-binary,.glb');
    });

    it('should recognise a media record and an imported text record, and refuse a stream record', () => {
        // Assert
        expect(isMediaRecord(inline)).toBe(true);
        expect(isMediaRecord({ type: 'image/png', size: 1, source: `sha256:${HASH}`, name: 'a.png' })).toBe(false);
        expect(isMediaRecord({ type: 'text/plain', size: 1, content: 'x' })).toBe(false);
        expect(isFileRecord({ type: 'text/plain', size: 1, content: 'x' })).toBe(true);
        expect(isFileRecord(inline)).toBe(true);
        expect(isFileRecord({ id: 'f1', name: 'a.txt', size: 1, type: 'text/plain' })).toBe(false);
        expect(isFileRecord(null)).toBe(false);
    });

    it('should join the text of a record, and give nothing while a value is a reference', () => {
        // Act
        const joined = inlineBytes({ ...inline, init: 'AA' });
        const referenced = inlineBytes({ ...inline, segments: { s0: { at: 0, bytes: reference(1) } } });

        // Assert
        expect([...new Uint8Array(joined as ArrayBuffer)]).toEqual([0, 1, 2]);
        expect(referenced).toBeUndefined();
    });

    it('should plan windows over the referenced segments, at most the given number each', () => {
        // Arrange
        const segments = Object.fromEntries(Array.from({ length: 6 }, (_, index) => [`s${index}`, { at: index, bytes: index === 0 || index === 2 ? 'AQ' : reference(1) }]));
        const record = { type: 'video/webm', codec: 'vp9', size: 6, segments };

        // Act and Assert
        expect(windowRanges(record, 64)).toEqual([{ from: 's1', count: 5 }]);
        expect(windowRanges(record, 2)).toEqual([
            { from: 's1', count: 1 },
            { from: 's3', count: 2 },
            { from: 's5', count: 1 }
        ]);
        expect(windowRanges(inline)).toEqual([]);
        expect(windowRanges({ ...inline, init: reference(1) })).toEqual([{ from: 's0', count: 1 }]);
    });

    it('should give a record an identity that changes with its bytes and holds no #', () => {
        // Act
        const first = mediaIdentity(inline);
        const other = mediaIdentity({ ...inline, segments: { s0: { at: 0, bytes: reference(1) } } });

        // Assert
        expect(first).toBe('2.2.AQ');
        expect(other).toBe(`2.1.${HASH}`);
        expect(first.includes('#')).toBe(false);
    });

    it('should ask for a URL and an upload by path with the media events', async () => {
        // Arrange
        const seen: Record<string, unknown>[] = [];
        const target = answering((detail) => {
            seen.push(detail);
            if ('file' in detail) return Promise.resolve({ path: `${detail.path as string}.0`, record: inline });
            return `https://host/${detail.path as string}`;
        });
        const onProgress = vi.fn();

        // Act
        const url = mediaUrlOf(target, '$.data.a.photo');
        const uploaded = await uploadMedia(target, '$.data.a.photos', new File(['a'], 'a.png'), { onProgress });

        // Assert
        expect(url).toBe('https://host/$.data.a.photo');
        expect(uploaded).toEqual({ path: '$.data.a.photos.0', record: inline });
        expect(seen[1]).toMatchObject({ path: '$.data.a.photos', onProgress });
    });

    it('should read a record held as text without a window, and open one for its references', async () => {
        // Arrange
        const state: Record<string, unknown> = { '$.data.a': inline, '$.data.b': { ...inline, segments: { s0: { at: 0, bytes: reference(1) }, s1: { at: 1, bytes: 'Ag' } } } };
        const reader = { get: <T>(path: string): T => state[path] as T };
        const opened: unknown[] = [];
        const closed: string[] = [];
        const target = new EventTarget();
        target.addEventListener('ui-media-window', (event) => {
            const detail = (event as CustomEvent<{ path: string; from: string; count: number; respond(window: unknown): void }>).detail;
            opened.push([detail.path, detail.from, detail.count]);
            state['$.data.b'] = inline;
            detail.respond({ ready: Promise.resolve(), move: () => Promise.resolve(), close: () => closed.push(detail.path) });
        });
        const signal = new AbortController().signal;

        // Act
        const held = await readMedia(target, reader, '$.data.a', signal);
        const windowed = await readMedia(target, reader, '$.data.b', signal);

        // Assert
        expect([...new Uint8Array(held.data)]).toEqual([1, 2]);
        expect([...new Uint8Array(windowed.data)]).toEqual([1, 2]);
        expect(opened).toEqual([['$.data.b.segments', 's0', 1]]);
        expect(closed).toEqual(['$.data.b.segments']);
    });

    it('should treat an unanswered media event as offline or no URL, and a missing record as not found', async () => {
        // Arrange
        const target = new EventTarget();
        const reader = { get: <T>(path: string): T => (path === '$.data.a' ? { ...inline, segments: { s0: { at: 0, bytes: reference(1) } } } : undefined) as T };

        // Act and Assert
        expect(mediaUrlOf(target, '$.data.a')).toBeUndefined();
        await expect(readMedia(target, reader, '$.data.a', new AbortController().signal)).rejects.toEqual({ code: 'offline' });
        await expect(readMedia(target, reader, '$.data.b', new AbortController().signal)).rejects.toEqual({ code: 'not_found' });
        await expect(uploadMedia(target, '$.data.a', new File(['a'], 'a.png'))).rejects.toEqual({ code: 'offline' });
    });

    it('should format sizes in the locale and percent as a whole number', () => {
        // Assert
        expect(formatBytes(812, 'en')).toBe('812 B');
        expect(formatBytes(1536, 'en')).toBe('1.5 KB');
        expect(formatBytes(1536, 'de')).toBe('1,5 KB');
        expect(formatBytes(10 * 1024 * 1024, 'en')).toBe('10 MB');
        expect(percentOf(50, 200)).toBe(25);
        expect(percentOf(5, 0)).toBe(0);
        expect(percentOf(300, 200)).toBe(100);
    });

    it('should read the code of a rejected upload or read and use internal for anything else', () => {
        // Assert
        expect(mediaErrorCode({ code: 'quota' })).toBe('quota');
        expect(mediaErrorCode({ code: 'refused' })).toBe('refused');
        expect(mediaErrorCode({ code: 'weird' })).toBe('internal');
        expect(mediaErrorCode(new Error('x'))).toBe('internal');
        expect(mediaErrorCode(undefined)).toBe('internal');
    });
});
