import { report } from '@punyts/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearImage, encodeImage, isRasterImage } from '@punyts/stateui-app/core';
import type { RasterImage } from '@punyts/stateui-app/core';
import { streamCompressor } from '@punyts/stateui-app';
import { mountComponent } from '../harness/mountComponent.js';
import type { MountedComponent, NodeState } from '../harness/createMountComponent.js';

/*
 * paintField block writes (stage 1 of statenet-media): the value is a raster image, and each stroke writes only the
 * blocks it touched. An image written from outside is decoded onto the canvas as the new start of the painting.
 */

const RED = '#ff0000';
const BLUE = '#0000ff';

/** Waits until the condition holds (block writes are encoded off the stroke), failing after two seconds */
async function until(condition: () => boolean): Promise<void> {
    const end = Date.now() + 2000;
    while (!condition()) {
        if (Date.now() > end) throw new Error('The condition did not hold in time');
        await new Promise((resolve) => setTimeout(resolve, 10));
    }
}

const root = (element: Element): ShadowRoot => element.shadowRoot as ShadowRoot;
const canvasOf = (element: Element): HTMLCanvasElement => root(element).querySelector('canvas.canvas') as HTMLCanvasElement;
const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const command = (element: Element, name: string): void => {
    (element as Element & { commands: Record<string, () => void> }).commands[name]?.();
};
const record = (element: Element, name: string): unknown[] => {
    const seen: unknown[] = [];
    element.addEventListener(name, (event) => seen.push((event as CustomEvent).detail));
    return seen;
};
/** A copy of the bound value: the store writes an object value into the one it holds */
const signature = (mounted: MountedComponent): RasterImage => JSON.parse(JSON.stringify(mounted.store.get('$.data.signature' as never) ?? null)) as RasterImage;

/** The RGBA of one pixel of the field's canvas */
const pixel = (element: Element, x: number, y: number): number[] => [...(canvasOf(element).getContext('2d') as CanvasRenderingContext2D).getImageData(x, y, 1, 1).data];

/** Raises one pointer event on the canvas at a point given in canvas pixels, mapped through its CSS scaling */
function pointer(canvas: HTMLCanvasElement, type: string, x: number, y: number, extra: PointerEventInit = {}): void {
    const box = canvas.getBoundingClientRect();
    const clientX = box.left + (x * box.width) / canvas.width;
    const clientY = box.top + (y * box.height) / canvas.height;
    canvas.dispatchEvent(new PointerEvent(type, { pointerId: 7, isPrimary: true, button: 0, buttons: 1, pointerType: 'mouse', clientX, clientY, bubbles: true, composed: true, cancelable: true, ...extra }));
}

/** A short horizontal stroke from (x1, y) to (x2, y) */
function stroke(element: Element, x1: number, x2: number, y: number): void {
    const canvas = canvasOf(element);
    pointer(canvas, 'pointerdown', x1, y);
    pointer(canvas, 'pointermove', (x1 + x2) / 2, y);
    pointer(canvas, 'pointermove', x2, y);
    pointer(canvas, 'pointerup', x2, y, { buttons: 0 });
}

/** An image of width by height pixels, all of one RGBA colour */
async function solid(width: number, height: number, rgba: [number, number, number, number]): Promise<RasterImage> {
    const pixels = new Uint8ClampedArray(width * height * 4);
    for (let index = 0; index < pixels.length; index += 4) pixels.set(rgba, index);
    return encodeImage(pixels, width, height, streamCompressor);
}

async function mountPaint(value: unknown = {}, extra: NodeState = {}): Promise<MountedComponent> {
    const mounted = mountComponent('paintField', { canvasWidth: 200, canvasHeight: 100, colors: [RED, BLUE], sizes: [4, 20], '<-value': '$.data.signature', ...extra }, { data: { signature: value } });
    await flush();
    return mounted;
}

describe('paintField block writes in Chromium', () => {
    afterEach(() => {
        mountComponent.unmountAll();
        vi.restoreAllMocks();
    });

    it('should write the whole image on the first stroke and only the touched blocks on the next', async () => {
        // Arrange
        const mounted = await mountPaint();
        const changed = record(mounted.element, 'changed');
        stroke(mounted.element, 10, 50, 20);
        await until(() => changed.length === 1);
        const first = signature(mounted);

        // Act
        stroke(mounted.element, 140, 180, 80);
        await until(() => changed.length === 2);
        const second = signature(mounted);

        // Assert
        expect(isRasterImage(first)).toBe(true);
        expect((changed[1] as { blocks: string[] }).blocks).toEqual(['r1.c2']);
        expect(second.pixels.r0).toEqual(first.pixels.r0);
        expect(second.pixels.r1?.c2).not.toBe(first.pixels.r1?.c2);
        expect(second.pixels.r1?.c0).toBe(first.pixels.r1?.c0);
    });

    it('should draw a held image on the canvas when it mounts', async () => {
        // Arrange
        const image = await solid(200, 100, [0, 0, 255, 255]);

        // Act
        const mounted = await mountPaint(image);
        await until(() => pixel(mounted.element, 100, 50)[3] === 255);

        // Assert
        expect(pixel(mounted.element, 100, 50)).toEqual([0, 0, 255, 255]);
        expect(pixel(mounted.element, 199, 99)).toEqual([0, 0, 255, 255]);
    });

    it('should paint over a held image and write only the blocks the stroke touched', async () => {
        // Arrange
        const mounted = await mountPaint(await solid(200, 100, [0, 0, 255, 255]));
        await until(() => pixel(mounted.element, 100, 50)[3] === 255);
        const changed = record(mounted.element, 'changed');

        // Act
        stroke(mounted.element, 10, 40, 10);
        await until(() => changed.length === 1);

        // Assert
        expect(changed[0]).toEqual({ blocks: ['r0.c0'] });
        expect(signature(mounted).pixels.r1?.c3).toBe('#0000ffff');
        expect(signature(mounted).pixels.r0?.c0).toMatch(/^deflate:/);
    });

    it('should take an image written from outside as the new painting, with no undo back past it', async () => {
        // Arrange
        const mounted = await mountPaint();
        const changed = record(mounted.element, 'changed');
        stroke(mounted.element, 10, 190, 50);
        await until(() => changed.length === 1);

        // Act
        mounted.store.set('$.data.signature' as never, (await solid(200, 100, [0, 255, 0, 255])) as never);
        await until(() => pixel(mounted.element, 100, 50)[1] === 255 && pixel(mounted.element, 100, 50)[0] === 0);
        command(mounted.element, 'undo');
        await wait(50);

        // Assert
        expect(pixel(mounted.element, 100, 50)).toEqual([0, 255, 0, 255]);
        expect(pixel(mounted.element, 5, 5)).toEqual([0, 255, 0, 255]);
        expect(changed.length).toBe(1);
    });

    it('should follow a single block written from outside', async () => {
        // Arrange
        const mounted = await mountPaint(clearImage(200, 100));
        await flush();

        // Act
        mounted.store.set('$.data.signature.pixels.r0.c0' as never, '#ff0000ff' as never);
        await until(() => pixel(mounted.element, 10, 10)[3] === 255);

        // Assert
        expect(pixel(mounted.element, 10, 10)).toEqual([255, 0, 0, 255]);
        expect(pixel(mounted.element, 100, 50)).toEqual([0, 0, 0, 0]);
    });

    it('should write nothing for a stroke begun before the value was replaced', async () => {
        // Arrange
        const mounted = await mountPaint();
        const changed = record(mounted.element, 'changed');
        const replacement = clearImage(200, 100);

        // Act
        stroke(mounted.element, 10, 190, 50);
        mounted.store.set('$.data.signature' as never, replacement as never);
        await wait(200);

        // Assert
        expect(changed.length).toBe(0);
        expect(signature(mounted)).toEqual(replacement);
    });

    it('should report an image that is not valid and keep the canvas clear', async () => {
        // Arrange
        const error = vi.spyOn(report, 'error').mockImplementation(() => undefined);
        const bad = { width: 200, height: 100, block: 64, pixel: 'rgba8', pixels: { r0: { c0: 'nope' } } };

        // Act
        const mounted = await mountPaint(bad);
        await expect.poll(() => error.mock.calls.some((call) => (call[1] as { code?: string } | undefined)?.code?.startsWith('SUI-IMAGE-') === true)).toBe(true);

        // Assert
        expect(pixel(mounted.element, 10, 10)).toEqual([0, 0, 0, 0]);
    });

    it('should size the canvas to a held image rather than to width and height', async () => {
        // Arrange
        const image = await solid(96, 48, [255, 0, 0, 255]);

        // Act
        const mounted = await mountPaint(image);
        await until(() => canvasOf(mounted.element).width === 96);

        // Assert
        expect(canvasOf(mounted.element).height).toBe(48);
        expect(mounted.store.get('$.app.paintWidth' as never)).toBe(96);
        expect(mounted.store.get('$.app.paintHeight' as never)).toBe(48);
    });

    it('should write nothing after it is unmounted', async () => {
        // Arrange
        const mounted = await mountPaint();
        const changed = record(mounted.element, 'changed');

        // Act
        stroke(mounted.element, 10, 190, 50);
        mounted.dispose();
        await wait(200);

        // Assert
        expect(changed.length).toBe(0);
        expect(JSON.stringify(mounted.store.get('$.data.signature' as never))).toBe('{}');
    });
});
