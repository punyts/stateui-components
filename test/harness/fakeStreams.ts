import { TransferError } from '@punyts/stateui-app';
import type { MediaWindow, OpenMediaWindow } from '@punyts/stateui-app';
import { base64UrlEncode } from '@punyts/stateui-app/core';
import { mountedStores } from './createMountComponent.js';

/** A media record as the node writes one whose bytes are elsewhere (docs/design/statenet-media.md): one referenced segment */
export interface TestRecord {
    type: string;
    codec: string;
    size: number;
    name: string;
    segments: { s0: { at: number; bytes: { '@bytes': string; size: number } } };
}

const hex = (text: string): string => Array.from(text, (char) => char.charCodeAt(0).toString(16).padStart(2, '0')).join('');

/** The ids by the hashes `hashFor` made */
const ids = new Map<string, string>();

/** The hash a test gives the bytes it names `id`: the last 64 digits of the id's hex, padded */
export function hashFor(id: string): string {
    const hash = hex(id).padStart(64, '0').slice(-64);
    ids.set(hash, id);
    return hash;
}

/** The record of the file a test names `id`: its one segment a byte reference the fake window host answers */
export function recordOf(id: string, type = 'image/png', size = 1, name = 'file'): TestRecord {
    return { type, codec: '', size, name, segments: { s0: { at: 0, bytes: { '@bytes': hashFor(id), size } } } };
}

/** The store of a component mounted now that holds a media record at `path`, the oldest first */
function storeAt(path: string): { get<T>(path: string): T; set(path: string, value: unknown): void } | undefined {
    for (const store of mountedStores()) {
        const value = store.get<unknown>(path);
        if (typeof value === 'object' && value !== null && typeof (value as { segments?: unknown }).segments === 'object') return store;
    }
    return undefined;
}

/**
 * An `openMediaWindow` hook over the files tests name (`recordOf`), standing in for the host: once `gate` resolves it
 * writes the base64url text of each referenced segment in the window to the mounted store, as the host does after the
 * sync client opened the window, and then resolves `ready`. A record it cannot find or an id it does not hold rejects
 * with `not_found`. `reads` lists the ids asked for (the record path when none is there), `paths` the record paths
 */
export function fakeMediaWindows(
    files: ReadonlyMap<string, ArrayBuffer> | Readonly<Record<string, ArrayBuffer>>,
    gate: Promise<void> = Promise.resolve()
): { openMediaWindow: OpenMediaWindow; reads: string[]; paths: string[] } {
    const entries = files instanceof Map ? [...files.entries()] : Object.entries(files);
    const reads: string[] = [];
    const paths: string[] = [];
    const fill = async (segmentsPath: string, from: string, count: number): Promise<void> => {
        const recordPath = segmentsPath.replace(/\.segments$/, '');
        const store = storeAt(recordPath);
        const segments = store?.get<Record<string, { bytes?: unknown }>>(segmentsPath) ?? {};
        const start = Number(from.slice(1));
        const asked: string[] = [];
        for (let index = start; index < start + count; index += 1) {
            const bytes = segments[`s${index}`]?.bytes;
            if (typeof bytes === 'object' && bytes !== null) asked.push(ids.get((bytes as { '@bytes': string })['@bytes']) ?? recordPath);
        }
        paths.push(recordPath);
        reads.push(...(asked.length === 0 ? [recordPath] : asked));
        await gate;
        if (store === undefined) throw new TransferError('not_found', 'no such record');
        for (let index = start; index < start + count; index += 1) {
            const bytes = segments[`s${index}`]?.bytes;
            if (typeof bytes !== 'object' || bytes === null) continue;
            const id = ids.get((bytes as { '@bytes': string })['@bytes']);
            const data = entries.find(([name]) => name === id)?.[1];
            if (data === undefined) throw new TransferError('not_found', 'no such file');
            store.set(`${segmentsPath}.s${index}.bytes`, base64UrlEncode(new Uint8Array(data.slice(0))));
        }
    };
    const openMediaWindow: OpenMediaWindow = (segmentsPath, from, count) => {
        const window: MediaWindow = {
            ready: fill(segmentsPath, from, count),
            move: (next, nextCount) => fill(segmentsPath, next, nextCount),
            close: () => undefined
        };
        window.ready.catch(() => undefined);
        return window;
    };
    return { openMediaWindow, reads, paths };
}
