import { StreamError } from '@punyts/stateui-app';
import type { ReadStream, StreamData } from '@punyts/stateui-app';
import { mountedStores } from './createMountComponent.js';

/** A stream record as the server writes it (docs/design/statenet-media.md) */
export interface TestRecord {
    type: string;
    size: number;
    source: string;
    name: string;
}

const hex = (text: string): string => Array.from(text, (char) => char.charCodeAt(0).toString(16).padStart(2, '0')).join('');

/** The ids by the sources `sourceFor` made */
const ids = new Map<string, string>();

/** The source a test gives the stream it names `id`: the last 64 digits of the id's hex, padded to a sha256 hash */
export function sourceFor(id: string): string {
    const source = `sha256:${hex(id).padStart(64, '0').slice(-64)}`;
    ids.set(source, id);
    return source;
}

/** The record of the stream a test names `id` */
export function recordOf(id: string, type = 'image/png', size = 1, name = 'file'): TestRecord {
    return { type, size, source: sourceFor(id), name };
}

/** The record held at `path` by a component mounted now, the oldest first */
function recordAt(path: string): TestRecord | undefined {
    for (const store of mountedStores()) {
        const value = store.get<unknown>(path);
        if (typeof value === 'object' && value !== null && typeof (value as { source?: unknown }).source === 'string') return value as unknown as TestRecord;
    }
    return undefined;
}

/**
 * A `readStream` hook over streams named by the ids tests use (`recordOf`): it reads the record at the path from the
 * mounted stores, takes the id its source was made from, and answers that id's bytes; another path or id rejects with
 * `not_found`. `reads` lists the ids asked for (the path when no record is there), `paths` the paths, and `gate` holds
 * the answers back
 */
export function fakeReadStream(
    files: ReadonlyMap<string, ArrayBuffer> | Readonly<Record<string, ArrayBuffer>>,
    gate: Promise<void> = Promise.resolve()
): { readStream: ReadStream; reads: string[]; paths: string[] } {
    const entries = files instanceof Map ? [...files.entries()] : Object.entries(files);
    const reads: string[] = [];
    const paths: string[] = [];
    const readStream: ReadStream = async (path) => {
        paths.push(path);
        const record = recordAt(path);
        const id = record === undefined ? undefined : ids.get(record.source);
        reads.push(id ?? path);
        await gate;
        const data = entries.find(([name]) => name === id)?.[1];
        if (record === undefined || data === undefined) throw new StreamError('not_found', 'no such stream');
        const result: StreamData = { record: { ...record }, data: data.slice(0) };
        return result;
    };
    return { readStream, reads, paths };
}
