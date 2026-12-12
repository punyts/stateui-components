import type { ControllerContext } from '@punyts/stateui';
import { ALLOWED_FILE_TYPES, isMediaRecord, typeFromName, uploadMedia } from '../shared/field/files.js';

/** The clip types a slide's narration takes: the audio types an upload may be */
const CLIP_TYPES: readonly string[] = ALLOWED_FILE_TYPES.filter((type) => type.startsWith('audio/'));
const NARRATIONS = ['manual', 'auto', 'advance'] as const;
type Narration = (typeof NARRATIONS)[number];

/** A note the presenter wrote: its text and when, as an ISO time */
interface Note {
    text: string;
    at: string;
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const narrationOf = (value: unknown): Narration => (typeof value === 'string' && (NARRATIONS as readonly string[]).includes(value) ? (value as Narration) : 'auto');
const noteOf = (value: unknown): Note | undefined => {
    if (typeof value !== 'object' || value === null) return undefined;
    const { text: body, at } = value as Record<string, unknown>;
    return typeof body === 'string' && typeof at === 'string' ? { text: body, at } : undefined;
};

/**
 * A slide's speaker notes. `notes` holds what the presenter writes, by slide key and language (`$.locale`), each
 * `{ text, at }`; `noteText` is the note of `slideKey` in the language shown, else the `slide`'s placement `_notes`, and
 * `notesStale` marks it when a note of that slide in another language was written later. Typing (with `editable`)
 * writes `notes`, never `_notes`, so the author's notes stay the definition's; a note left empty when the text area
 * loses focus is removed, so `_notes` shows again. With `editableNarration` the presenter adds, replaces and removes the
 * clip of the slide's narration node (`narratable`): the file is uploaded to that node's `file` (its link's target when
 * it is linked), so the server writes the record there, and removing writes an empty `file`. The checkbox sets
 * `narration` to `manual` and back to the last mode that was not, `auto` at first
 */
export default function controller({ element, store, basePath }: ControllerContext) {
    const read = (name: string): unknown => store.get<unknown>(`${basePath}.${name}`);
    const write = (name: string, value: unknown): void => {
        if (read(name) !== value) store.set(`${basePath}.${name}`, value);
    };
    const language = (): string => {
        const locale = store.get<unknown>('$.locale');
        return typeof locale === 'string' && /^[A-Za-z][A-Za-z0-9-]*$/.test(locale) ? locale : 'und';
    };
    const key = (): string => {
        const value = read('slideKey');
        return typeof value === 'string' && /^[A-Za-z0-9_-]+$/.test(value) ? value : '';
    };
    const notesAt = (slide: string): Record<string, unknown> => {
        const all = read('notes');
        const own = typeof all === 'object' && all !== null ? (all as Record<string, unknown>)[slide] : undefined;
        return typeof own === 'object' && own !== null ? (own as Record<string, unknown>) : {};
    };
    const narrationNode = (): boolean => {
        const node = read('slide.narration');
        return typeof node === 'object' && node !== null && typeof (node as Record<string, unknown>)['component'] === 'string';
    };
    const clipPath = `${basePath}.slide.narration.file`;

    /** Uploading while a clip is sent, failed after a refusal, else empty; it is cleared when another slide is shown */
    let clipState = '';
    /** The narration the checkbox turns back on: the last one that was not manual, auto at first */
    let playing: 'auto' | 'advance' = 'auto';
    let last = '';
    let disposed = false;
    const sync = (): void => {
        const slide = key();
        if (slide !== last) clipState = '';
        last = slide;
        const lang = language();
        const typed = slide === '' ? {} : notesAt(slide);
        const mine = noteOf(typed[lang]);
        write('noteText', mine !== undefined ? mine.text : text(read('slide.placement._notes')));
        write('notesStale', Object.entries(typed).some(([other, note]) => other !== lang && (noteOf(note)?.at ?? '') > (mine?.at ?? '')));
        const narratable = narrationNode();
        const clip = narratable ? store.get<unknown>(clipPath) : undefined;
        write('narratable', narratable);
        write('clipName', isMediaRecord(clip) ? text((clip as { name?: unknown }).name) || text((clip as { type?: unknown }).type) : '');
        write('clipState', clipState);
        const mode = narrationOf(read('narration'));
        if (mode !== 'manual') playing = mode;
        write('autoplay', mode !== 'manual');
    };
    sync();
    const watched = [
        `${basePath}.slideKey`,
        `${basePath}.notes`,
        `${basePath}.notes.$all`,
        `${basePath}.slide`,
        `${basePath}.slide.placement`,
        `${basePath}.slide.placement._notes`,
        `${basePath}.slide.narration`,
        clipPath,
        `${basePath}.narration`,
        '$.locale'
    ];
    store.on(watched, sync);

    /** Writes the presenter's note for the slide in the language shown, empty text too while they type */
    const writeNote = (body: string): void => {
        const slide = key();
        if (slide === '' || read('editable') === false) return;
        store.set(`${basePath}.notes.${slide}`, { ...notesAt(slide), [language()]: { text: body, at: new Date().toISOString() } });
    };
    /** A note left empty when the text area loses focus is removed, so the slide's _notes shows again */
    const settleNote = (body: string): void => {
        const slide = key();
        const path = `${basePath}.notes.${slide}.${language()}`;
        if (slide !== '' && body === '' && store.get<unknown>(path) !== undefined) store.delete(path);
    };

    /** Sends a clip to the slide's narration `file`; the server writes the record there */
    const uploadClip = (file: File): void => {
        if (read('editableNarration') === false || !narrationNode() || clipState === 'uploading') return;
        const type = file.type === '' ? typeFromName(file.name) : file.type.split(';')[0]?.trim().toLowerCase() ?? '';
        if (!CLIP_TYPES.includes(type)) {
            clipState = 'failed';
            sync();
            return;
        }
        const sent = type === file.type ? file : new File([file], file.name, { type });
        const target = store.resolve(clipPath);
        clipState = 'uploading';
        sync();
        uploadMedia(element, target, sent).then(
            (result) => {
                if (disposed) return;
                clipState = '';
                //the server wrote the record; until its change arrives the record is written where the server put it
                if (isMediaRecord(result.record) && !isMediaRecord(store.get<unknown>(result.path))) store.set(result.path, result.record as never);
                sync();
            },
            () => {
                if (disposed) return;
                clipState = 'failed';
                sync();
            }
        );
    };
    /** Removes the slide's clip: its narration `file` is emptied */
    const removeClip = (): void => {
        if (read('editableNarration') === false || !narrationNode() || clipState === 'uploading') return;
        clipState = '';
        store.set(store.resolve(clipPath), {} as never);
        sync();
    };

    return {
        onNote: (event: Event) => {
            const target = event.currentTarget;
            if (target instanceof HTMLTextAreaElement) writeNote(target.value);
        },
        onNoteDone: (event: Event) => {
            const target = event.currentTarget;
            if (target instanceof HTMLTextAreaElement) settleNote(target.value);
        },
        clipTypes: (): string => CLIP_TYPES.join(','),
        onPickClip: () => {
            const picker = element.shadowRoot?.querySelector('.picker');
            if (picker instanceof HTMLInputElement) picker.click();
        },
        onClip: (event: Event) => {
            const input = event.currentTarget;
            if (!(input instanceof HTMLInputElement)) return;
            const file = input.files?.[0];
            input.value = '';
            if (file !== undefined) uploadClip(file);
        },
        onRemoveClip: removeClip,
        onAutoplay: (event: Event) => {
            const box = event.currentTarget;
            if (!(box instanceof HTMLInputElement) || read('editableNarration') === false) return;
            store.set(`${basePath}.narration`, box.checked ? playing : 'manual');
        },
        dispose: () => {
            disposed = true;
            store.off(watched, sync);
        }
    };
}
