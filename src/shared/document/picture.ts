import type { Picture } from './folio.js';

/** The figures mounted now, by state path: each gives the picture it draws, for the document's export */
export const figurePictures = new Map<string, () => Promise<Picture | undefined>>();

/** How many device pixels each CSS pixel of a picture gets in the export */
const SCALE = 2;

/** The style properties an SVG's look takes from the theme, copied onto each element so the SVG draws alone */
const SVG_STYLE = ['fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-linecap', 'stroke-linejoin', 'opacity', 'fill-opacity', 'stroke-opacity', 'font-family', 'font-size', 'font-weight', 'font-style', 'text-anchor', 'dominant-baseline', 'stop-color', 'stop-opacity', 'visibility'];

/** The first svg, canvas or img at or below `root`, through open shadow roots, in document order */
function firstPicture(root: Element | ShadowRoot): Element | undefined {
    for (const element of Array.from(root.querySelectorAll('*'))) {
        if (element instanceof SVGSVGElement || element instanceof HTMLCanvasElement || element instanceof HTMLImageElement) return element;
        if (element.shadowRoot !== null) {
            const found = firstPicture(element.shadowRoot);
            if (found !== undefined) return found;
        }
    }
    return undefined;
}

const pngBytes = (canvas: HTMLCanvasElement): Promise<Uint8Array | undefined> =>
    new Promise((resolve) => {
        try {
            canvas.toBlob((blob) => {
                if (blob === null) resolve(undefined);
                else void blob.arrayBuffer().then((buffer) => resolve(new Uint8Array(buffer)), () => resolve(undefined));
            }, 'image/png');
        } catch {
            //a canvas that drew a picture from another origin cannot be read
            resolve(undefined);
        }
    });

const loaded = (image: HTMLImageElement): Promise<boolean> =>
    image.complete && image.naturalWidth > 0 ? Promise.resolve(true) : new Promise((resolve) => {
        image.addEventListener('load', () => resolve(true), { once: true });
        image.addEventListener('error', () => resolve(false), { once: true });
    });

/** Draws `source` (a picture of `width` by `height` CSS pixels) on a new canvas at the export scale */
async function drawn(source: CanvasImageSource, width: number, height: number): Promise<Uint8Array | undefined> {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * SCALE));
    canvas.height = Math.max(1, Math.round(height * SCALE));
    const context = canvas.getContext('2d');
    if (context === null) return undefined;
    context.drawImage(source, 0, 0, canvas.width, canvas.height);
    return pngBytes(canvas);
}

/** An SVG as it looks on the page: a copy with each element's computed look written on it, drawn to a canvas */
async function svgPicture(svg: SVGSVGElement, width: number, height: number): Promise<Uint8Array | undefined> {
    const copy = svg.cloneNode(true) as SVGSVGElement;
    const originals = [svg, ...Array.from(svg.querySelectorAll('*'))];
    const copies = [copy, ...Array.from(copy.querySelectorAll('*'))];
    originals.forEach((original, index) => {
        const target = copies[index];
        if (!(target instanceof Element)) return;
        const computed = getComputedStyle(original);
        const declarations = SVG_STYLE.map((name) => `${name}:${computed.getPropertyValue(name)}`).filter((line) => !line.endsWith(':'));
        target.setAttribute('style', declarations.join(';'));
    });
    copy.setAttribute('width', String(width));
    copy.setAttribute('height', String(height));
    copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    const markup = new XMLSerializer().serializeToString(copy);
    const url = URL.createObjectURL(new Blob([markup], { type: 'image/svg+xml' }));
    try {
        const image = new Image();
        image.src = url;
        if (!(await loaded(image))) return undefined;
        return await drawn(image, width, height);
    } finally {
        URL.revokeObjectURL(url);
    }
}

/**
 * The picture a figure draws: the first SVG, canvas or image inside `root`, as PNG bytes at twice its size on the page,
 * with its height over its width. An SVG is drawn with the theme's colours and fonts it shows; a picture that cannot be
 * read (another origin's image) gives undefined. Its size on the page is read once, when the export asks
 */
export async function pictureOf(root: Element | ShadowRoot): Promise<Picture | undefined> {
    const found = firstPicture(root);
    if (found === undefined) return undefined;
    const box = found.getBoundingClientRect();
    if (box.width <= 0 || box.height <= 0) return undefined;
    const aspect = box.height / box.width;
    let png: Uint8Array | undefined;
    if (found instanceof SVGSVGElement) png = await svgPicture(found, box.width, box.height);
    else if (found instanceof HTMLCanvasElement) png = await pngBytes(found);
    else if (found instanceof HTMLImageElement && (await loaded(found))) png = await drawn(found, box.width, box.height);
    return png === undefined ? undefined : { png, aspect };
}
