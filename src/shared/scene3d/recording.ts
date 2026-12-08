import type { JsonValue } from '@punyts/stateui-app/core';
import { MAX_FILE_SIZE, isStreamRecord, streamErrorCode } from '../field/files.js';
import type { StreamRecord, Uploaded } from '../field/files.js';
import { exportFileName, requestToken } from './glbExport.js';

// The scene3d's video recording (docs/design/stateui-mesh-editor.md, V7): when `recordRequest` changes to a value that
// is set and differs from `recorded.request`, the scene's canvas is recorded for the request's `seconds` as a WebM
// video with the browser's MediaRecorder, uploaded to `recorded.file` through the host's `upload` hook, and its stream
// record is recorded in `recorded`. It runs in the page, outside the 3D runtime chunk

/** The media type of a recording */
export const VIDEO_FILE_TYPE = 'video/webm';

/** The seconds of a recording when the request gives none, and the most it takes */
export const DEFAULT_RECORD_SECONDS = 5;
export const MAX_RECORD_SECONDS = 30;

/** The frames a second the canvas is captured at */
const CAPTURE_FPS = 30;

/** The seconds of a request: its `seconds` kept in 0.5 to `MAX_RECORD_SECONDS`, else `DEFAULT_RECORD_SECONDS` */
export function recordSeconds(request: JsonValue): number {
    const seconds = typeof request === 'object' && request !== null && !Array.isArray(request) ? request.seconds : undefined;
    return typeof seconds === 'number' && Number.isFinite(seconds) ? Math.min(MAX_RECORD_SECONDS, Math.max(0.5, seconds)) : DEFAULT_RECORD_SECONDS;
}

/** What a recording needs from its scene3d */
export interface SceneRecordingHost {
    request(): JsonValue | undefined;
    recorded(): JsonValue | undefined;
    title(): JsonValue | undefined;
    /** The scene's canvas, undefined before the scene is made and after it is disposed */
    canvas(): HTMLCanvasElement | undefined;
    upload(file: File, signal: AbortSignal): Promise<Uploaded>;
    write(value: JsonValue): void;
    raise(file: StreamRecord): void;
}

/** Records a canvas for `seconds`; rejects with `{ code: 'unsupported_type' }` without MediaRecorder or WebM */
function record(canvas: HTMLCanvasElement, seconds: number, signal: AbortSignal): Promise<Blob> {
    return new Promise((resolve, reject) => {
        const type = ['video/webm;codecs=vp9', 'video/webm'].find((candidate) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(candidate));
        if (type === undefined || typeof canvas.captureStream !== 'function') {
            reject({ code: 'unsupported_type' });
            return;
        }
        const stream = canvas.captureStream(CAPTURE_FPS);
        const recorder = new MediaRecorder(stream, { mimeType: type });
        const parts: Blob[] = [];
        const stop = (): void => {
            if (recorder.state !== 'inactive') recorder.stop();
        };
        recorder.ondataavailable = (event) => {
            if (event.data.size > 0) parts.push(event.data);
        };
        recorder.onstop = () => {
            clearTimeout(timer);
            signal.removeEventListener('abort', stop);
            for (const track of stream.getTracks()) track.stop();
            resolve(new Blob(parts, { type: VIDEO_FILE_TYPE }));
        };
        recorder.onerror = () => reject({ code: 'internal' });
        signal.addEventListener('abort', stop);
        recorder.start(1000);
        const timer = setTimeout(stop, seconds * 1000);
    });
}

/** Runs one recording per new request; a changed request stops the running one */
export class SceneRecording {
    private running: { readonly token: string; readonly abort: AbortController } | undefined;

    constructor(private readonly host: SceneRecordingHost) {}

    /** Records when the request is set, new and not already running; stops a running recording of another request */
    sync(): void {
        const request = this.host.request();
        const token = requestToken(request);
        if (this.running !== undefined && this.running.token === token) return;
        this.running?.abort.abort();
        this.running = undefined;
        if (token === undefined || request === undefined) return;
        const recorded = this.host.recorded();
        const done = typeof recorded === 'object' && recorded !== null && !Array.isArray(recorded) ? recorded.request : undefined;
        if (requestToken(done) === token) return;
        const abort = new AbortController();
        this.running = { token, abort };
        void this.run(request, abort);
    }

    /** Stops a running recording; nothing is written after */
    dispose(): void {
        this.running?.abort.abort();
        this.running = undefined;
    }

    private async run(request: JsonValue, abort: AbortController): Promise<void> {
        const { signal } = abort;
        const finish = (value: JsonValue): void => {
            if (this.running?.abort === abort) this.running = undefined;
            this.host.write(value);
        };
        try {
            const canvas = this.host.canvas();
            if (canvas === undefined) {
                this.running = undefined;
                return;
            }
            const video = await record(canvas, recordSeconds(request), signal);
            if (signal.aborted) return;
            if (video.size > MAX_FILE_SIZE) throw { code: 'too_large' };
            const name = exportFileName(this.host.title()).replace(/\.glb$/, '.webm');
            const result = await this.host.upload(new File([video], name, { type: VIDEO_FILE_TYPE }), signal);
            if (signal.aborted) return;
            if (!isStreamRecord(result.record)) throw { code: 'internal' };
            const file: StreamRecord = { ...result.record };
            finish({ request, file: { ...file } });
            this.host.raise(file);
        } catch (error) {
            if (signal.aborted) return;
            finish({ request, error: streamErrorCode(error) });
        }
    }
}
