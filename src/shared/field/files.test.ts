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
    isStreamRecord,
    mediaTypeOf,
    percentOf,
    readStream,
    streamErrorCode,
    streamUrlOf,
    typeFromName,
    uploadStream
} from './files.js';

const SOURCE = `sha256:${'a'.repeat(64)}`;

/** An event target that answers the stream events the way the dispatcher does, with `answer` */
function answering(answer: (detail: Record<string, unknown>) => unknown): EventTarget {
    const target = new EventTarget();
    for (const name of ['ui-stream-upload', 'ui-stream-read', 'ui-stream-url']) {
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

    it('should recognise a stream record and an imported text record, and refuse an old reference', () => {
        // Assert
        expect(isStreamRecord({ type: 'image/png', size: 1, source: SOURCE, name: 'a.png' })).toBe(true);
        expect(isStreamRecord({ type: 'text/plain', size: 1, content: 'x' })).toBe(false);
        expect(isFileRecord({ type: 'text/plain', size: 1, content: 'x' })).toBe(true);
        expect(isFileRecord({ type: 'image/png', size: 1, source: SOURCE })).toBe(true);
        expect(isFileRecord({ id: 'f1', name: 'a.txt', size: 1, type: 'text/plain' })).toBe(false);
        expect(isFileRecord(null)).toBe(false);
    });

    it('should ask for a stream URL, a read and an upload by path with the stream events', async () => {
        // Arrange
        const record = { type: 'image/png', size: 1, source: SOURCE };
        const seen: Record<string, unknown>[] = [];
        const target = answering((detail) => {
            seen.push(detail);
            if ('file' in detail) return Promise.resolve({ path: `${detail.path as string}.0`, record });
            if ('signal' in detail) return Promise.resolve({ record, data: new ArrayBuffer(1) });
            return `https://host/${detail.path as string}`;
        });
        const onProgress = vi.fn();
        const signal = new AbortController().signal;

        // Act
        const url = streamUrlOf(target, '$.data.a.photo');
        const read = await readStream(target, '$.data.a.photo', signal);
        const uploaded = await uploadStream(target, '$.data.a.photos', new File(['a'], 'a.png'), { onProgress });

        // Assert
        expect(url).toBe('https://host/$.data.a.photo');
        expect(read.record).toEqual(record);
        expect(uploaded).toEqual({ path: '$.data.a.photos.0', record });
        expect(seen[2]).toMatchObject({ path: '$.data.a.photos', onProgress });
    });

    it('should treat an unanswered stream event as offline or no URL', async () => {
        // Arrange
        const target = new EventTarget();

        // Act and Assert
        expect(streamUrlOf(target, '$.data.a')).toBeUndefined();
        await expect(readStream(target, '$.data.a', new AbortController().signal)).rejects.toEqual({ code: 'offline' });
        await expect(uploadStream(target, '$.data.a', new File(['a'], 'a.png'))).rejects.toEqual({ code: 'offline' });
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
        expect(streamErrorCode({ code: 'quota' })).toBe('quota');
        expect(streamErrorCode({ code: 'refused' })).toBe('refused');
        expect(streamErrorCode({ code: 'weird' })).toBe('internal');
        expect(streamErrorCode(new Error('x'))).toBe('internal');
        expect(streamErrorCode(undefined)).toBe('internal');
    });
});
