import { TransferError } from '@punyts/stateui-app';
import type { Upload, UploadOptions } from '@punyts/stateui-app';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearImage, isClearImage, isRasterImage } from '@punyts/stateui-app/core';
import type { RasterImage } from '@punyts/stateui-app/core';
import { mountComponent } from '../harness/mountComponent.js';
import type { MountedComponent, NodeState } from '../harness/createMountComponent.js';

/*
 * paintField in a form: a submit waits for the field's block writes under way (through the field base's `settle`) and
 * submits the raster image, and a reset leaves no painting behind and drops the writes begun before it. fileField takes
 * part in the same mechanism: a submit waits for its transfers.
 */

const RED = '#ff0000';

/** A media record as the server writes it */
interface Rec {
    type: string;
    codec: string;
    size: number;
    segments: { s0: { at: number; bytes: { '@bytes': string; size: number } } };
    name: string;
}

interface Call {
    path: string;
    file: File;
    options: UploadOptions;
    /** Resolves the upload as the first item of the list at its path */
    resolve(record: Rec): void;
    reject(code: ConstructorParameters<typeof TransferError>[0]): void;
}

interface Hooks {
    calls: Call[];
    upload: Upload;
}

/** An `upload` hook the test settles by hand */
function fakeHooks(): Hooks {
    const calls: Call[] = [];
    const upload: Upload = (path, given, options = {}) =>
        new Promise((resolve, reject) => {
            calls.push({ path, file: given, options, resolve: (record) => resolve({ path: `${path}.0`, record: { ...record } }), reject: (code) => reject(new TransferError(code, 'rejected')) });
            options.signal?.addEventListener('abort', () => reject(new TransferError('cancelled', 'cancelled')));
        });
    return { calls, upload };
}

const SEGMENTS = { s0: { at: 0, bytes: { '@bytes': 'f1'.repeat(32), size: 1 } } };

/** Every element with this tag under the node, through the shadow roots, in document order */
const deep = (root: ParentNode, tag: string): Element[] => {
    const found: Element[] = [];
    for (const child of Array.from(root.children)) {
        if (child.localName === tag) found.push(child);
        if (child.shadowRoot) found.push(...deep(child.shadowRoot, tag));
        found.push(...deep(child, tag));
    }
    return found;
};
const paintOf = (mounted: MountedComponent): Element => deep(mounted.element.shadowRoot as ShadowRoot, 'ui-paint-field')[0] as Element;
const canvasOf = (element: Element): HTMLCanvasElement => element.shadowRoot?.querySelector('canvas') as HTMLCanvasElement;
const errorText = (element: Element): string => element.shadowRoot?.querySelector('.error')?.textContent ?? '';
const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
/** A copy of the bound value: the store writes an object value into the one it holds */
const signature = (mounted: MountedComponent): unknown => JSON.parse(JSON.stringify(mounted.store.get('$.data.signature' as never) ?? null));
const fieldState = (mounted: MountedComponent, name: string): unknown => mounted.store.get(`$.app.children.signature.${name}` as never);
const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
const command = (element: Element, name: string): void => {
    (element as Element & { commands: Record<string, () => void> }).commands[name]?.();
};
const record = (element: Element, name: string): unknown[] => {
    const seen: unknown[] = [];
    element.addEventListener(name, (event) => seen.push((event as CustomEvent).detail));
    return seen;
};
/** The `{ keys }` details of the form's own `invalid` (the fields' `invalid` bubbles through it with `{ rule }`) */
const formInvalid = (seen: unknown[]): unknown[] => seen.filter((detail) => typeof detail === 'object' && detail !== null && 'keys' in detail);

/** Raises one pointer event on the canvas at a point given in canvas pixels, mapped through its CSS scaling */
function pointer(canvas: HTMLCanvasElement, type: string, x: number, y: number, extra: PointerEventInit = {}): void {
    const box = canvas.getBoundingClientRect();
    const clientX = box.left + (x * box.width) / canvas.width;
    const clientY = box.top + (y * box.height) / canvas.height;
    canvas.dispatchEvent(new PointerEvent(type, { pointerId: 7, isPrimary: true, button: 0, buttons: 1, pointerType: 'mouse', clientX, clientY, bubbles: true, composed: true, cancelable: true, ...extra }));
}

/** A horizontal stroke across a 200 by 100 canvas at the height `y` */
function stroke(element: Element, y = 50): void {
    const canvas = canvasOf(element);
    pointer(canvas, 'pointerdown', 10, y);
    pointer(canvas, 'pointermove', 100, y);
    pointer(canvas, 'pointermove', 190, y);
    pointer(canvas, 'pointerup', 190, y, { buttons: 0 });
}

/** Whether the field's canvas has no painted pixel */
function blank(element: Element): boolean {
    const canvas = canvasOf(element);
    const data = (canvas.getContext('2d') as CanvasRenderingContext2D).getImageData(0, 0, canvas.width, canvas.height).data;
    for (let index = 3; index < data.length; index += 4) if (data[index] !== 0) return false;
    return true;
}

/** A form holding one paintField `signature` linked to `$.data.signature`, and a text field `name` */
async function mountForm(extra: NodeState = {}, value: unknown = {}): Promise<MountedComponent> {
    const mounted = mountComponent(
        'form',
        {
            children: {
                name: { component: 'textField', value: 'Ada' },
                signature: { component: 'paintField', canvasWidth: 200, canvasHeight: 100, colors: [RED], sizes: [8], _label: 'Signature', '<-value': '$.data.signature', ...extra }
            }
        },
        { data: { signature: value } }
    );
    await flush();
    await flush();
    return mounted;
}

describe('paintField in a form in Chromium', () => {
    afterEach(() => {
        mountComponent.unmountAll();
        vi.restoreAllMocks();
    });

    it('should submit right after a stroke only once its blocks are written, with the raster image', async () => {
        // Arrange
        const mounted = await mountForm();
        const submitted = record(mounted.element, 'submitted');

        // Act
        stroke(paintOf(mounted));
        command(mounted.element, 'submit');
        const early = submitted.length;
        await vi.waitFor(() => expect(submitted).toHaveLength(1));

        // Assert
        expect(early).toBe(0);
        const value = (submitted[0] as { values: Record<string, unknown> }).values.signature as RasterImage;
        expect(isRasterImage(value)).toBe(true);
        expect(isClearImage(value)).toBe(false);
        expect(signature(mounted)).toEqual(JSON.parse(JSON.stringify(value)));
    });

    it('should give the required message to a required field with no painting, and submit a blank optional one as empty', async () => {
        // Arrange
        const required = await mountForm({ required: true });
        const invalid = record(required.element, 'invalid');

        // Act
        command(required.element, 'submit');

        // Assert
        expect(formInvalid(invalid)).toEqual([{ keys: ['signature'] }]);
        expect(errorText(paintOf(required))).toBe('Draw something here');
        mountComponent.unmountAll();

        // Arrange: optional, nothing painted
        const optional = await mountForm();
        const submitted = record(optional.element, 'submitted');

        // Act
        command(optional.element, 'submit');

        // Assert: nothing to write, so the submit runs at once
        expect(submitted).toEqual([{ values: { name: 'Ada', signature: {} } }]);
    });

    it('should submit the image the document holds when nothing is painted', async () => {
        // Arrange
        const held = clearImage(200, 100);
        held.pixels.r0 = { ...held.pixels.r0, c0: '#ff0000ff' };
        const mounted = await mountForm({ required: true }, held);
        const submitted = record(mounted.element, 'submitted');

        // Act
        command(mounted.element, 'submit');
        await vi.waitFor(() => expect(submitted).toHaveLength(1));

        // Assert
        expect(JSON.parse(JSON.stringify(submitted[0]))).toEqual({ values: { name: 'Ada', signature: held } });
    });

    it('should leave no painting behind on a form reset: empty, not dirty, nothing written after', async () => {
        // Arrange
        const mounted = await mountForm();
        const paint = paintOf(mounted);
        stroke(paint);
        await vi.waitFor(() => expect(isRasterImage(signature(mounted))).toBe(true));
        stroke(paint, 80);

        // Act
        command(mounted.element, 'reset');
        await wait(200);

        // Assert
        expect(signature(mounted)).toEqual({});
        expect(fieldState(mounted, 'dirty')).toBe(false);
        expect(fieldState(mounted, 'error')).toBe('');
        expect(blank(paint)).toBe(true);
        expect(mounted.store.get('$.app.status')).toBe('pristine');
    });

    it('should drop a submit that waits for a block write when the form is reset', async () => {
        // Arrange
        const mounted = await mountForm();
        const paint = paintOf(mounted);
        const submitted = record(mounted.element, 'submitted');
        const invalid = record(mounted.element, 'invalid');
        stroke(paint);
        command(mounted.element, 'submit');

        // Act
        command(mounted.element, 'reset');
        await wait(200);

        // Assert
        expect(submitted).toEqual([]);
        expect(formInvalid(invalid)).toEqual([]);
        expect(signature(mounted)).toEqual({});
        expect(fieldState(mounted, 'dirty')).toBe(false);
        expect(blank(paint)).toBe(true);
        // a submit after the reset runs again
        command(mounted.element, 'submit');
        expect(submitted).toEqual([{ values: { name: 'Ada', signature: {} } }]);
    });
});

describe('fileField transfers and form submit in Chromium', () => {
    afterEach(() => {
        mountComponent.unmountAll();
    });

    it('should wait for a transfer under way and submit the file it adds', async () => {
        // Arrange
        const hooks = fakeHooks();
        const mounted = mountComponent('form', { children: { files: { component: 'fileField', '<-value': '$.data.files' } } }, { data: { files: [] }, hooks: { upload: hooks.upload } });
        await flush();
        const field = deep(mounted.element.shadowRoot as ShadowRoot, 'ui-file-field')[0] as Element;
        const submitted = record(mounted.element, 'submitted');
        const transfer = new DataTransfer();
        transfer.items.add(new File(['hello'], 'a.txt', { type: 'text/plain' }));
        const input = field.shadowRoot?.querySelector('.picker') as HTMLInputElement;
        input.files = transfer.files;
        input.dispatchEvent(new Event('change'));
        await vi.waitFor(() => expect(hooks.calls).toHaveLength(1));

        // Act
        command(mounted.element, 'submit');
        await flush();
        const before = [...submitted];
        const status = mounted.store.get('$.app.status');
        (hooks.calls[0] as Call).resolve({ type: 'text/plain', size: 5, codec: '', segments: SEGMENTS, name: 'a.txt' });
        await vi.waitFor(() => expect(submitted).toHaveLength(1));

        // Assert
        expect(before).toEqual([]);
        expect(status).toBe('submitting');
        expect(submitted).toEqual([{ values: { files: [{ type: 'text/plain', size: 5, codec: '', segments: SEGMENTS, name: 'a.txt' }] } }]);
    });

    it('should refuse the submit when the transfer fails', async () => {
        // Arrange
        const hooks = fakeHooks();
        const mounted = mountComponent('form', { children: { files: { component: 'fileField', '<-value': '$.data.files' } } }, { data: { files: [] }, hooks: { upload: hooks.upload } });
        await flush();
        const field = deep(mounted.element.shadowRoot as ShadowRoot, 'ui-file-field')[0] as Element;
        const submitted = record(mounted.element, 'submitted');
        const invalid = record(mounted.element, 'invalid');
        const transfer = new DataTransfer();
        transfer.items.add(new File(['hello'], 'a.txt', { type: 'text/plain' }));
        const input = field.shadowRoot?.querySelector('.picker') as HTMLInputElement;
        input.files = transfer.files;
        input.dispatchEvent(new Event('change'));
        await vi.waitFor(() => expect(hooks.calls).toHaveLength(1));

        // Act
        command(mounted.element, 'submit');
        (hooks.calls[0] as Call).reject('quota');
        await vi.waitFor(() => expect(formInvalid(invalid)).toHaveLength(1));

        // Assert
        expect(submitted).toEqual([]);
        expect(formInvalid(invalid)).toEqual([{ keys: ['files'] }]);
    });
});
