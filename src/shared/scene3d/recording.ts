import type { JsonValue } from '@punyts/stateui-app/core';
import type { MediaRecord } from '../field/files.js';
import { exportFileName, requestToken } from './glbExport.js';
import { mediaErrorCode } from '@punyts/stateui-app/core';

// The scene3d's video recording (docs/design/stateui-mesh-editor.md, V7): when `recordRequest` changes to a value that
// is set and differs from `recorded.request`, the scene's canvas is recorded for the request's `seconds` as a WebM
// video with the browser's MediaRecorder and published live (R4) as the media record at `recorded.file`: `init` once,
// then each segment as the recorder makes it, `live: true` until the recording ends. `recorded.request` is written
// last. It runs in the page, outside the 3D runtime chunk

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
    /**
     * Publishes the stream live as the media record at `recorded.file` (the runtime's `publishLive`), stopping when
     * `signal` aborts; resolves with the record once it is a recording, rejects with `{ code }`
     */
    publish(stream: MediaStream, name: string, signal: AbortSignal): Promise<MediaRecord>;
    /** Writes `recorded` whole: `{}` before a recording, `{ request, error }` after a failed one */
    write(value: JsonValue): void;
    /** Writes `recorded.request` once the recording is done, so a reload does not record it again */
    done(request: JsonValue): void;
    raise(file: MediaRecord): void;
}

/** True when the browser records the canvas as WebM */
function canRecord(canvas: HTMLCanvasElement): boolean {
    return typeof MediaRecorder !== 'undefined' && typeof canvas.captureStream === 'function' && ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].some((type) => MediaRecorder.isTypeSupported(type));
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
            if (!canRecord(canvas)) throw { code: 'unsupported_type' };
            const name = exportFileName(this.host.title()).replace(/.glb$/, '.webm');
            const stream = canvas.captureStream(CAPTURE_FPS);
            const stop = new AbortController();
            const timer = setTimeout(() => stop.abort(), recordSeconds(request) * 1000);
            const ended = (): void => stop.abort();
            signal.addEventListener('abort', ended, { once: true });
            this.host.write({});
            let file: MediaRecord;
            try {
                file = await this.host.publish(stream, name, stop.signal);
            } finally {
                clearTimeout(timer);
                signal.removeEventListener('abort', ended);
                for (const track of stream.getTracks()) track.stop();
            }
            if (signal.aborted) return;
            if (this.running?.abort === abort) this.running = undefined;
            this.host.done(request);
            this.host.raise(file);
        } catch (error) {
            if (signal.aborted) return;
            finish({ request, error: mediaErrorCode(error) });
        }
    }
}
