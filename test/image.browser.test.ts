import { report } from '@punyts/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { libraryFromCatalog, mountApp, streamCompressor } from '@punyts/stateui-app';
import { clearImage, encodeImage } from '@punyts/stateui-app/core';
import type { RasterImage } from '@punyts/stateui-app/core';
import type { AppDocument } from '@punyts/stateui-app';
import type { Catalog } from '@punyts/stateui-app/build';
import catalog from '../.test-build/real/components/catalog.json';
import { mountComponent } from './harness/mountComponent.js';

const svg = (colour: string): string =>
    `data:image/svg+xml;utf8,%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20width=%272%27%20height=%272%27%3E%3Crect%20width=%272%27%20height=%272%27%20fill=%27${colour}%27/%3E%3C/svg%3E`;
const RED = svg('red');
const BLUE = svg('blue');

const imgOf = (element: Element): HTMLImageElement | null => element.shadowRoot?.querySelector('img') ?? null;
const findImage = (root: ParentNode): HTMLImageElement | null => {
    for (const candidate of Array.from(root.querySelectorAll('*'))) {
        if (candidate.localName === 'ui-image') return imgOf(candidate);
        const inner = candidate.shadowRoot ? findImage(candidate.shadowRoot) : null;
        if (inner) return inner;
    }
    return null;
};
const ratioOf = (element: Element): string => getComputedStyle(element).aspectRatio.replace(/\s/g, '');

describe('image in Chromium', () => {
    afterEach(() => {
        mountComponent.unmountAll();
    });

    it('should render the picture with its alt text as the accessible name', () => {
        // Act
        const mounted = mountComponent('image', { src: RED, _alt: 'Company logo' });

        // Assert
        const img = imgOf(mounted.element);
        expect(img?.getAttribute('src')).toBe(RED);
        expect(img?.getAttribute('alt')).toBe('Company logo');
    });

    it('should be a button named by its alt that raises press on a click, Enter and Space only while interactive', () => {
        // Arrange
        const mounted = mountComponent('image', { src: RED, _alt: 'All your apps', interactive: true, backdrop: false });
        const presses: Event[] = [];
        mounted.element.addEventListener('press', (event) => presses.push(event));
        const frame = mounted.element.shadowRoot?.querySelector('.frame') as HTMLElement;

        // Act
        frame.click();
        frame.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        frame.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
        frame.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
        mounted.store.set('$.app.interactive', false);
        frame.click();

        // Assert
        expect(presses).toHaveLength(3);
        expect(frame.getAttribute('role')).toBeNull();
        mounted.store.set('$.app.interactive', true);
        expect(frame.getAttribute('role')).toBe('button');
        expect(frame.getAttribute('aria-label')).toBe('All your apps');
        expect(imgOf(mounted.element)?.getAttribute('alt')).toBe('');
        expect(getComputedStyle(mounted.element).backgroundColor).toBe('rgba(0, 0, 0, 0)');
    });

    it('should draw an empty alt when the image is decorative', () => {
        // Act
        const mounted = mountComponent('image', { src: RED, _alt: 'Ignored', decorative: true });

        // Assert
        expect(imgOf(mounted.element)?.getAttribute('alt')).toBe('');
    });

    it('should draw an empty alt when decorative is switched on at runtime', () => {
        // Arrange
        const mounted = mountComponent('image', { src: RED, _alt: 'Logo' });

        // Act
        mounted.store.set('$.app.decorative', true);

        // Assert
        expect(imgOf(mounted.element)?.getAttribute('alt')).toBe('');
    });

    it('should update the shown picture and the alt text when state is written', () => {
        // Arrange
        const mounted = mountComponent('image', { src: RED, _alt: 'Before' });

        // Act
        mounted.store.set('$.app.src', BLUE);
        mounted.store.set('$.app._alt', 'After');

        // Assert
        expect(imgOf(mounted.element)?.getAttribute('src')).toBe(BLUE);
        expect(imgOf(mounted.element)?.getAttribute('alt')).toBe('After');
    });

    it('should show a src that arrives from $.data through a link', () => {
        // Arrange
        const host = document.body.appendChild(document.createElement('div'));
        mountComponent('image', { _alt: 'Registers the library' });
        const source = {
            locale: 'en',
            data: { photo: RED },
            app: { component: 'image', '<-src': '$.data.photo', _alt: 'Photo' }
        } as unknown as AppDocument;
        const app = mountApp(host, source, libraryFromCatalog(catalog as unknown as Catalog));
        const image = (): HTMLImageElement | null => findImage(host);
        const before = image()?.getAttribute('src');

        // Act
        app.store?.set('$.data.photo', BLUE);

        // Assert
        expect(before).toBe(RED);
        expect(image()?.getAttribute('src')).toBe(BLUE);
        app.dispose();
        host.remove();
    });

    it('should draw no picture while src is empty', () => {
        // Act
        const mounted = mountComponent('image', { _alt: 'Nothing yet' });

        // Assert
        expect(imgOf(mounted.element)).toBeNull();
    });

    it('should give ratio 4:3 a computed aspect ratio of 4 to 3', () => {
        // Act
        const mounted = mountComponent('image', { src: RED, _alt: 'x', ratio: '4:3' });

        // Assert
        expect(ratioOf(mounted.element)).toBe('4/3');
    });

    it.each([
        ['1:1', '1/1'],
        ['16:9', '16/9'],
        ['auto', 'auto']
    ])('should compute the aspect ratio of ratio %s', (ratio, expected) => {
        // Act
        const mounted = mountComponent('image', { src: RED, _alt: 'x', ratio });

        // Assert
        expect(ratioOf(mounted.element)).toBe(expected);
    });

    it('should change the computed border radius to the matching token for each radius', () => {
        // Arrange
        const mounted = mountComponent('image', { src: RED, _alt: 'x' });
        const tokens: Record<string, string> = { none: '0px', sm: '4px', md: '6px', lg: '12px' };

        for (const [name, expected] of Object.entries(tokens)) {
            // Act
            mounted.store.set('$.app.radius', name);

            // Assert
            expect(getComputedStyle(mounted.element).borderTopLeftRadius).toBe(expected);
        }
        mounted.store.set('$.app.radius', 'full');
        expect(Number.parseFloat(getComputedStyle(mounted.element).borderTopLeftRadius)).toBeGreaterThan(1000);
    });

    it('should follow a write to the radius token', () => {
        // Arrange
        const mounted = mountComponent('image', { src: RED, _alt: 'x', radius: 'md' });
        const before = getComputedStyle(mounted.element).borderTopLeftRadius;

        // Act
        mounted.store.set('$.theme.tokens.radius.md', '20px');

        // Assert
        expect(before).toBe('6px');
        expect(getComputedStyle(mounted.element).borderTopLeftRadius).toBe('20px');
    });

    it('should fit the picture by cover and then by contain', () => {
        // Arrange
        const mounted = mountComponent('image', { src: RED, _alt: 'x' });
        const img = imgOf(mounted.element) as HTMLImageElement;
        const cover = getComputedStyle(img).objectFit;

        // Act
        mounted.store.set('$.app.fit', 'contain');

        // Assert
        expect(cover).toBe('cover');
        expect(getComputedStyle(img).objectFit).toBe('contain');
    });

    it('should change the placeholder colour through tokens in the dark mode', () => {
        // Arrange
        const mounted = mountComponent('image', { _alt: 'x' }, { mode: 'light' });
        const light = getComputedStyle(mounted.element).backgroundColor;

        // Act
        mounted.setTheme('mode', 'dark');

        // Assert
        expect(getComputedStyle(mounted.element).backgroundColor).not.toBe(light);
    });

    it('should mount in German and keep the author alt text', () => {
        // Act
        const mounted = mountComponent('image', { src: RED, _alt: 'Logo' }, { locale: 'de' });

        // Assert
        expect(mounted.store.get('$.locale')).toBe('de');
        expect(imgOf(mounted.element)?.getAttribute('alt')).toBe('Logo');
    });
});

/** The canvas a raster image is drawn on */
const rasterOf = (element: Element): HTMLCanvasElement | null => element.shadowRoot?.querySelector('canvas.raster') ?? null;
/** The RGBA of one pixel of the raster canvas */
const rasterPixel = (element: Element, x: number, y: number): number[] => {
    const canvas = rasterOf(element) as HTMLCanvasElement;
    return [...(canvas.getContext('2d') as CanvasRenderingContext2D).getImageData(x, y, 1, 1).data];
};
/** Waits until the condition holds (blocks are painted a row per animation frame), failing after two seconds */
async function until(condition: () => boolean): Promise<void> {
    const end = Date.now() + 2000;
    while (!condition()) {
        if (Date.now() > end) throw new Error('The condition did not hold in time');
        await new Promise((resolve) => setTimeout(resolve, 10));
    }
}
/** An image of width by height pixels: red on the left half and blue on the right */
async function halves(width: number, height: number): Promise<RasterImage> {
    const pixels = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) pixels.set(x < width / 2 ? [255, 0, 0, 255] : [0, 0, 255, 255], (y * width + x) * 4);
    }
    return encodeImage(pixels, width, height, streamCompressor);
}

describe('image raster in Chromium', () => {
    afterEach(() => {
        mountComponent.unmountAll();
        vi.restoreAllMocks();
    });

    it('should draw a linked raster image on a canvas of its size, in place of src', async () => {
        // Arrange
        const image = await halves(150, 70);

        // Act
        const mounted = mountComponent('image', { src: RED, _alt: 'Sketch', '<-raster': '$.data.sketch' }, { data: { sketch: image } });
        await until(() => rasterOf(mounted.element) !== null && rasterPixel(mounted.element, 149, 69)[3] === 255);

        // Assert
        const canvas = rasterOf(mounted.element) as HTMLCanvasElement;
        expect([canvas.width, canvas.height]).toEqual([150, 70]);
        expect(canvas.getAttribute('role')).toBe('img');
        expect(canvas.getAttribute('aria-label')).toBe('Sketch');
        expect(imgOf(mounted.element)).toBeNull();
        expect(rasterPixel(mounted.element, 10, 10)).toEqual([255, 0, 0, 255]);
        expect(rasterPixel(mounted.element, 140, 60)).toEqual([0, 0, 255, 255]);
    });

    it('should paint a block written to state without painting the others again', async () => {
        // Arrange
        const mounted = mountComponent('image', { _alt: 'Sketch', '<-raster': '$.data.sketch' }, { data: { sketch: clearImage(128, 128) } });
        await until(() => rasterOf(mounted.element) !== null);
        const canvas = rasterOf(mounted.element) as HTMLCanvasElement;
        const context = canvas.getContext('2d') as CanvasRenderingContext2D;
        await new Promise((resolve) => setTimeout(resolve, 50));
        context.fillStyle = '#00ff00';
        context.fillRect(0, 0, 1, 1);

        // Act
        mounted.store.set('$.data.sketch.pixels.r1.c1' as never, '#ff0000ff' as never);
        await until(() => rasterPixel(mounted.element, 100, 100)[3] === 255);

        // Assert: the marker in block r0.c0 was not painted over
        expect(rasterPixel(mounted.element, 100, 100)).toEqual([255, 0, 0, 255]);
        expect(rasterPixel(mounted.element, 0, 0)).toEqual([0, 255, 0, 255]);
        expect(rasterPixel(mounted.element, 10, 100)).toEqual([0, 0, 0, 0]);
    });

    it('should go back to src when the raster is removed', async () => {
        // Arrange
        const mounted = mountComponent('image', { _alt: 'Sketch', src: RED, '<-raster': '$.data.sketch' }, { data: { sketch: clearImage(64, 64) } });
        await until(() => rasterOf(mounted.element) !== null);

        // Act
        mounted.store.set('$.data.sketch' as never, null as never);
        await until(() => rasterOf(mounted.element) === null);

        // Assert
        expect(imgOf(mounted.element)?.getAttribute('src')).toBe(RED);
    });

    it('should report a raster value that is not an image with its state path and paint nothing', async () => {
        // Arrange
        const error = vi.spyOn(report, 'error').mockImplementation(() => undefined);

        // Act
        mountComponent('image', { _alt: 'Sketch', '<-raster': '$.data.sketch' }, { data: { sketch: { width: 10 } } });
        await until(() => error.mock.calls.length > 0);

        // Assert
        expect(error.mock.calls[0]?.[1]).toMatchObject({ code: 'SUI-IMAGE-SHAPE', path: '$.app' });
        expect(String(error.mock.calls[0]?.[0])).toContain('$.data.sketch');
    });
});
