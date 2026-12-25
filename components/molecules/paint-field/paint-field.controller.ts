import { report } from '@punyts/core';
import type { ControllerContext } from '@punyts/stateui';
import { MAX_RASTER_SIDE, RASTER_KEYS, buildError, isClearImage, readRasterImage, streamCompressor } from '@punyts/stateui-app';
import type { BuildError, RasterImage } from '@punyts/stateui-app';
import { resolveColor } from '@punyts/stateui-2d/drawing/paint.js';
import { createField, createWaiters } from '../shared/field/field.js';
import { isMediaRecord, readMedia } from '../shared/field/files.js';
import { createPainter } from '@punyts/stateui-2d/paint/draw.js';
import type { Painter } from '@punyts/stateui-2d/paint/draw.js';
import { clampBrushSize, clampDimension, clampSizes, containBox } from '@punyts/stateui-2d/paint/size.js';
import { isPaintTool } from '@punyts/stateui-2d/paint/strokes.js';
import type { PaintTool } from '@punyts/stateui-2d/paint/strokes.js';
import { createRasterSync } from '@punyts/stateui-2d/raster/sync.js';
import { IMAGE_FILE_TYPES, mediaIdentity } from '@punyts/stateui-app/core';
import { readImageBitmap } from '@punyts/stateui-2d/drawing/images.js';

/** The width and height of a painting when the node gives none that can be used */
const DEFAULT_WIDTH = 480;
const DEFAULT_HEIGHT = 200;

/** The colours when `colors` gives none that can be used */
const DEFAULT_COLORS: readonly string[] = ['{color.text.base}'];

/** The tools when `tools` gives none that can be used */
const DEFAULT_TOOLS: readonly PaintTool[] = ['brush', 'eraser'];

/** The icon of each tool's button (Tabler names, each in the core icon list `src/icons/coreNames.ts`) */
const TOOL_ICONS: Readonly<Record<PaintTool, string>> = { brush: 'brush', eraser: 'eraser', line: 'line', rect: 'square', ellipse: 'oval', fill: 'bucket-droplet' };

/** The widest dot a size button shows, in pixels */
const MAX_DOT = 16;

/** The types a background file may have: the ones the file store holds as images (the `media` validator of the shape) */
const BACKGROUND_TYPES: readonly string[] = IMAGE_FILE_TYPES;

/** The colour under a background file, and in its place while it is read or when it cannot be read */
const FILE_BACKDROP = '#ffffff';

/** One button of the toolbar as the view draws it; `pressed` is the `aria-pressed` text */
interface ToolButton {
    label: string;
    icon: string;
    pressed: 'true' | 'false';
}

interface ColorButton {
    label: string;
    css: string;
    pressed: 'true' | 'false';
}

interface SizeButton {
    label: string;
    dot: number;
    pressed: 'true' | 'false';
}

interface CommandHost {
    commands?: Record<string, () => void>;
}

/** The pointer a stroke follows: the one that pressed on the canvas, until it is lifted */
interface Gesture {
    pointerId: number;
    canvas: HTMLCanvasElement;
}

const fill = (template: unknown, value: string): string => (typeof template === 'string' ? template : '{value}').replace('{value}', value);

/**
 * A painting field on the field base: a canvas on which a person paints with a pointer, using the painting engine of
 * `stateui-2d/src/paint/` (`createPainter`). The toolbar has a button per entry of `tools` (`brush`, `eraser`, `line`,
 * `rect`, `ellipse`, `fill`), of `colors` (literals or tokens, the first is the default) and of `sizes`, each with
 * `aria-pressed` for the current `tool`, `color` and `brushSize`, which are writable. The buttons and the commands
 * `undo`, `redo` and `clear` work the stroke log.
 *
 * The value is a raster image (`@punyts/stateui-app`'s `{ width, height, block, pixel, pixels }`), usually linked to its
 * state path (`"<-value": "$.data.order.signature"`). At the end of each stroke, undo, redo, clear and finished fill,
 * the field reads the painting's pixels back, diffs them against the pixels the value holds (`diffPixels`) and writes
 * only the blocks that changed, each as one change at `value.pixels.r<row>.c<col>`, in the image's encoding (a painting
 * that needs more than `gray8` or `rgb8` keeps is written again whole as `rgba8`); a value that is no image yet is
 * written whole, at `width` by `height` (at most `MAX_RASTER_SIDE`) in `rgba8`. A value that holds an image sets the
 * canvas's size and is decoded onto it when the field mounts. Blocks written from elsewhere (another person) under the
 * same header are decoded and patched in under the strokes, keeping undo and the writes under way; a new header or a
 * reset is decoded onto the canvas again, which starts a new undo history (all in `stateui-2d/src/raster/sync.ts`).
 * `changed` is raised with the keys of the blocks written (`{ blocks: ['r0.c1'] }`), never their pixels. A block that
 * cannot be encoded sets the error `internal`; one that cannot be decoded is reported (`SUI-IMAGE-*`, with the value's
 * state path) and left clear, and the other blocks still load.
 *
 * `required` fails while the value holds no image or only clear blocks. `background` (a colour, a token, or the
 * media record of an image read from the store by its state path (`readMedia`)) lies under the painting on its own canvas and is not part of the
 * image. In a form, `settle` waits for the writes under way, a stroke being drawn and a fill being written
 */
export default function controller(context: ControllerContext) {
    const { element, store, basePath } = context;
    const read = (name: string): unknown => store.get<unknown>(`${basePath}.${name}`);
    const valuePath = `${basePath}.value`;
    const imagePath = (): string => store.resolve(valuePath);
    let painter: Painter | undefined;
    let surface: HTMLCanvasElement | undefined;
    let gesture: Gesture | undefined;
    let disposed = false;
    /** The canvas under the painting that shows the background file */
    let backdrop: HTMLCanvasElement | undefined;
    /** The decoded background file, the state path and source of the record it is (or is being read), and the read under way */
    let picture: ImageBitmap | undefined;
    let pictureId: string | undefined;
    let reading: AbortController | undefined;

    const blocked = (): boolean => read('disabled') === true || read('readonly') === true || read('locked') === true;
    /** The image the value holds, or undefined */
    const heldImage = (): RasterImage | undefined => readRasterImage(store.get<unknown>(valuePath), imagePath()).image;
    /**
     * The painting's size: the image's the field holds or is loading (known without reading the grid again), else the
     * held image's, else `width` by `height` (each 1..`MAX_RASTER_SIDE`)
     */
    const size = (): { width: number; height: number } => {
        const known = sync.size();
        if (known !== undefined) return known;
        const image = heldImage();
        if (image !== undefined) return { width: image.width, height: image.height };
        return {
            width: Math.min(clampDimension(read('canvasWidth'), DEFAULT_WIDTH), MAX_RASTER_SIDE),
            height: Math.min(clampDimension(read('canvasHeight'), DEFAULT_HEIGHT), MAX_RASTER_SIDE)
        };
    };

    /** The usable tools of `tools`, in order, repeats left out; none usable gives the brush and the eraser */
    const tools = (): PaintTool[] => {
        const list = read('tools');
        const found: PaintTool[] = [];
        if (Array.isArray(list)) for (const entry of list) if (isPaintTool(entry) && !found.includes(entry)) found.push(entry);
        return found.length > 0 ? found : [...DEFAULT_TOOLS];
    };
    /** The usable colours of `colors` (a literal or a token), repeats left out */
    const colors = (): string[] => {
        const list = read('colors');
        const found: string[] = [];
        if (Array.isArray(list)) {
            for (const entry of list) {
                if (typeof entry !== 'string' || found.includes(entry)) continue;
                if (resolveColor(entry).kind === 'color') found.push(entry);
            }
        }
        return found.length > 0 ? found : [...DEFAULT_COLORS];
    };
    const sizes = (): number[] => clampSizes(read('sizes'));
    const currentTool = (): PaintTool => {
        const list = tools();
        const tool = read('tool');
        return isPaintTool(tool) && list.includes(tool) ? tool : (list[0] as PaintTool);
    };
    const currentColor = (): string => {
        const color = read('color');
        return typeof color === 'string' && color !== '' && resolveColor(color).kind === 'color' ? color : (colors()[0] as string);
    };
    const currentSize = (): number => {
        const value = read('brushSize');
        return (typeof value === 'number' && value > 0 ? clampBrushSize(value) : undefined) ?? (sizes()[0] as number);
    };

    const reported = new Set<string>();
    /**
     * Reports each entry of `tools` the engine lacks once, as a `SUI-STATE-INVALID` warning (the document check refuses
     * it with the same code, through the `eachOf` validator of the shape); the entry is left out
     */
    const reportTools = (): void => {
        const list = read('tools');
        const outside = new Set(Array.isArray(list) ? list.filter((entry) => !isPaintTool(entry)).map((entry) => (typeof entry === 'string' ? entry : JSON.stringify(entry))) : []);
        for (const entry of [...reported]) if (!outside.has(entry)) reported.delete(entry);
        for (const entry of outside) {
            if (reported.has(entry)) continue;
            reported.add(entry);
            report.warning(`paintField: the tool "${entry}" is not a painting tool, so it is left out`, { code: 'SUI-STATE-INVALID', path: basePath });
        }
    };

    /** Writes the button rows the view draws */
    const drawToolbar = (): void => {
        const labels = read('_tools');
        const tool = currentTool();
        const toolButtons: Record<string, ToolButton> = {};
        for (const name of tools()) {
            const label = typeof labels === 'object' && labels !== null && typeof (labels as Record<string, unknown>)[name] === 'string' ? ((labels as Record<string, unknown>)[name] as string) : name;
            toolButtons[name] = { label, icon: TOOL_ICONS[name], pressed: name === tool ? 'true' : 'false' };
        }
        const color = currentColor();
        const colorButtons: Record<string, ColorButton> = {};
        colors().forEach((entry, index) => {
            const resolved = resolveColor(entry);
            colorButtons[`c${index}`] = { label: fill(read('_color'), entry), css: resolved.kind === 'color' ? resolved.css : 'transparent', pressed: entry === color ? 'true' : 'false' };
        });
        const brush = currentSize();
        const sizeButtons: Record<string, SizeButton> = {};
        sizes().forEach((entry, index) => {
            sizeButtons[`s${index}`] = { label: fill(read('_size'), String(entry)), dot: Math.min(entry, MAX_DOT), pressed: entry === brush ? 'true' : 'false' };
        });
        store.set(`${basePath}.toolButtons`, toolButtons as never);
        store.set(`${basePath}.colorButtons`, colorButtons as never);
        store.set(`${basePath}.sizeButtons`, sizeButtons as never);
        reportTools();
    };

    /** The promises of `settle` (a form's submit): woken whenever a write, a load or a stroke ends */
    const waiters = createWaiters();
    /** The code of the last failed write, or an empty string */
    let failure = '';

    /** The keys of an image beside its raster keys (its title, alt text, source), kept when the image is written whole */
    const metadataOf = (value: unknown): Record<string, unknown> =>
        typeof value === 'object' && value !== null && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).filter(([key]) => !(RASTER_KEYS as readonly string[]).includes(key))) : {};

    const reportImage = (error: BuildError): void => {
        report.error(error.message, { code: error.code, path: basePath });
    };

    const sync = createRasterSync({
        value: () => store.get<unknown>(valuePath),
        path: imagePath,
        painter: () => ensurePainter(),
        setBlock: (path, value) => store.set(`${valuePath}.${path}`, value),
        setImage: (image) => store.set(valuePath, { ...metadataOf(store.get<unknown>(valuePath)), ...image } as never),
        compressor: streamCompressor,
        onError: reportImage,
        onWritten: (blocks) => raise(blocks),
        onWriteEnd: (error) => {
            if (error !== undefined) failure = 'internal';
            else if (failure === '') return;
            else failure = '';
            field.validate();
        },
        onSettled: () => waiters.wake()
    });
    const loading = (): boolean => sync.loading;

    const field = createField(context, 'value', {
        entryRule: () => {
            if (failure !== '') return failure;
            if (read('required') !== true) return '';
            const image = heldImage();
            return image === undefined || isClearImage(image) ? 'required' : '';
        },
        exclusive: true,
        deep: true,
        empty: () => ({}),
        settle: () => {
            if (disposed) return undefined;
            return sync.busy || gesture !== undefined || painter?.busy === true ? waiters.wait() : undefined;
        },
        //a reset (the command, or a form's) drops the stroke under way and any write begun, then loads the baseline value
        //it restores, even when that value is the one the field last wrote
        onReset: () => {
            gesture = undefined;
            failure = '';
            sync.invalidate();
            reloadQueued = true;
            onValue();
        }
    });

    /** Finds the canvas, sizes its bitmap and makes the painter for it; a new size makes a new, empty painting */
    const ensurePainter = (): Painter | undefined => {
        if (disposed) return undefined;
        surface ??= element.shadowRoot?.querySelector<HTMLCanvasElement>('canvas.canvas') ?? undefined;
        if (surface === undefined) return undefined;
        const { width, height } = size();
        if (painter !== undefined && painter.width === width && painter.height === height && surface.width === width && surface.height === height) return painter;
        painter?.dispose();
        painter = undefined;
        gesture = undefined;
        sync.invalidate();
        surface.width = width;
        surface.height = height;
        store.set(`${basePath}.paintWidth`, width);
        store.set(`${basePath}.paintHeight`, height);
        const canvas = surface;
        const context2d = canvas.getContext('2d', { willReadFrequently: true });
        if (context2d === null) return undefined;
        const view = canvas.ownerDocument.defaultView;
        painter = createPainter({
            context: context2d,
            width,
            height,
            read: (name) => view?.getComputedStyle(canvas).getPropertyValue(name)
        });
        return painter;
    };

    /** Writes the blocks that changed once any fill is written (see `createRasterSync`) */
    const write = (): void => {
        if (painter !== undefined && !disposed) sync.write(painter);
    };

    /** Raises `changed` with the keys of the blocks written */
    const raise = (blocks: string[]): void => {
        element.dispatchEvent(new CustomEvent('changed', { detail: { blocks }, bubbles: true, composed: true }));
    };

    /** Draws the decoded background file into a context of `width` by `height`, scaled to fit (`contain`) and centred */
    const drawPicture = (context2d: CanvasRenderingContext2D, width: number, height: number): void => {
        if (picture === undefined) return;
        const box = containBox(picture.width, picture.height, width, height);
        context2d.drawImage(picture, box.x, box.y, box.width, box.height);
    };

    /** Sizes the backdrop canvas to the painting and draws the background file on it (none: the CSS background shows) */
    const drawBackdrop = (): void => {
        if (disposed) return;
        backdrop ??= element.shadowRoot?.querySelector<HTMLCanvasElement>('canvas.backdrop') ?? undefined;
        if (backdrop === undefined) return;
        const { width, height } = size();
        if (backdrop.width !== width) backdrop.width = width;
        if (backdrop.height !== height) backdrop.height = height;
        const context2d = backdrop.getContext('2d');
        if (context2d === null) return;
        context2d.clearRect(0, 0, width, height);
        drawPicture(context2d, width, height);
    };

    /** Reports a background file that cannot be used, as `SUI-RUN-FILE` with the field's path */
    const reportFile = (reason: string): void => {
        const error = buildError('SUI-RUN-FILE', { component: 'paintField', path: basePath, reason, statePath: `${basePath}.background` });
        report.error(error.message, { code: 'SUI-RUN-FILE', path: basePath });
    };

    /**
     * Follows `background`: a new image file is read and decoded (the read of the one before is aborted), anything else
     * drops the picture. The backdrop is drawn again either way
     */
    const loadBackground = (): void => {
        if (disposed) return;
        const background = read('background');
        const recordPath = store.resolve(`${basePath}.background`);
        const id = isMediaRecord(background) && BACKGROUND_TYPES.includes(background.type) ? `${recordPath}#${mediaIdentity(background)}` : undefined;
        if (id === pictureId) {
            drawBackdrop();
            return;
        }
        reading?.abort();
        reading = undefined;
        picture?.close();
        picture = undefined;
        pictureId = id;
        drawBackdrop();
        if (id === undefined) return;
        const abort = new AbortController();
        reading = abort;
        // Read from the store by the path of the record (`readMedia`) and decoded, as `drawImage` reads its file on canvas
        void readImageBitmap((at, signal) => readMedia(element, store, at, signal), recordPath, abort.signal)
            .then(
                (bitmap) => {
                    if (abort.signal.aborted || disposed) {
                        bitmap.close();
                        return;
                    }
                    picture = bitmap;
                    drawBackdrop();
                },
                (error: { reason: string }) => {
                    if (abort.signal.aborted || disposed) return;
                    reportFile(error.reason);
                }
            )
            .finally(() => {
                if (reading === abort) reading = undefined;
            });
    };

    /** A write of `background` reaches the backdrop once, after the microtask: an object value is written key by key */
    let backgroundQueued = false;
    const onBackground = (): void => {
        if (backgroundQueued) return;
        backgroundQueued = true;
        queueMicrotask(() => {
            backgroundQueued = false;
            loadBackground();
        });
    };

    /** The painting changed: a failed write may be tried again, and the changed blocks are written */
    const changed = (): void => {
        write();
    };

    const finish = (): void => {
        if (gesture === undefined) return;
        const { canvas, pointerId } = gesture;
        gesture = undefined;
        const stroke = painter?.end();
        if (canvas.hasPointerCapture?.(pointerId)) canvas.releasePointerCapture(pointerId);
        if (stroke !== undefined) changed();
        waiters.wake();
    };

    const undo = (): void => {
        gesture = undefined;
        if (!loading() && ensurePainter()?.undo()) changed();
        waiters.wake();
    };
    const redo = (): void => {
        gesture = undefined;
        if (!loading() && ensurePainter()?.redo()) changed();
        waiters.wake();
    };
    /** Wipes the painting as one undoable entry; the blocks that held paint are written clear */
    const clear = (): void => {
        gesture = undefined;
        failure = '';
        store.set(`${basePath}.error`, '');
        if (!loading() && ensurePainter()?.clear()) changed();
        waiters.wake();
    };

    //the command object belongs to the field base: `clear` is replaced so it wipes the painting, `undo` and `redo` are added
    const host = element as Element & CommandHost;
    if (host.commands) {
        host.commands.clear = clear;
        host.commands.undo = undo;
        host.commands.redo = redo;
    }

    /**
     * A change of the value is taken once, after the microtask: the field's own writes are known, blocks written from
     * elsewhere are patched in, and a new image (or a reset) is loaded
     */
    let valueQueued = false;
    let reloadQueued = false;
    const onValue = (): void => {
        if (valueQueued) return;
        valueQueued = true;
        queueMicrotask(() => {
            valueQueued = false;
            if (disposed) return;
            if (reloadQueued) {
                reloadQueued = false;
                sync.load();
            } else sync.take();
            drawBackdrop();
        });
    };
    const onResize = (): void => {
        if (heldImage() !== undefined) return;
        ensurePainter();
        drawBackdrop();
    };

    const toolbarPaths = ['tools', 'colors', 'sizes', 'tool', 'color', 'brushSize', '_tools', '_color', '_size'].flatMap((name) => [`${basePath}.${name}`, `${basePath}.${name}.$all`]);
    const sizePaths = [`${basePath}.canvasWidth`, `${basePath}.canvasHeight`];
    const valuePaths = [valuePath, `${valuePath}.$all`];
    store.on(toolbarPaths, drawToolbar);
    store.on(valuePaths, onValue);
    store.on(sizePaths, onResize);
    const backgroundPaths = [`${basePath}.background`, `${basePath}.background.$all`];
    store.on(backgroundPaths, onBackground);
    drawToolbar();

    //the view is stamped after the controller runs: find the canvas once it is there
    const start = (attempts: number): void => {
        if (disposed) return;
        if (ensurePainter() === undefined && attempts > 0) queueMicrotask(() => start(attempts - 1));
        else {
            //a held image is decoded onto the canvas, and a value that is no image is reported (an empty one is not)
            sync.load();
            loadBackground();
        }
    };
    queueMicrotask(() => start(8));

    const fromKey = (event: Event): string | undefined => (event.currentTarget as HTMLElement | null)?.dataset.key;

    /** The point of a pointer event in canvas pixels: the canvas is drawn at its bitmap size and scaled by CSS */
    const pointOf = (canvas: HTMLCanvasElement, event: PointerEvent): { x: number; y: number } => {
        const box = canvas.getBoundingClientRect();
        const scaleX = box.width > 0 ? canvas.width / box.width : 1;
        const scaleY = box.height > 0 ? canvas.height / box.height : 1;
        return { x: (event.clientX - box.left) * scaleX, y: (event.clientY - box.top) * scaleY };
    };

    return {
        ...field,
        /**
         * The CSS colour behind the painting: `background` (a literal or a token), white under a background file, or the
         * field's surface token when it has none
         */
        backgroundOf: (background: unknown): string => {
            if (isMediaRecord(background)) return FILE_BACKDROP;
            const resolved = typeof background === 'string' ? resolveColor(background) : undefined;
            return resolved?.kind === 'color' ? resolved.css : 'var(--ui-paintfield-surface)';
        },
        onTool: (event: Event) => {
            const key = fromKey(event);
            if (blocked() || key === undefined || !isPaintTool(key)) return;
            store.set(`${basePath}.tool`, key);
        },
        onColor: (event: Event) => {
            const key = fromKey(event);
            const color = key === undefined ? undefined : colors()[Number(key.slice(1))];
            if (blocked() || color === undefined) return;
            store.set(`${basePath}.color`, color);
        },
        onSize: (event: Event) => {
            const key = fromKey(event);
            const brush = key === undefined ? undefined : sizes()[Number(key.slice(1))];
            if (blocked() || brush === undefined) return;
            store.set(`${basePath}.brushSize`, brush);
        },
        onUndo: () => {
            if (!blocked()) undo();
        },
        onRedo: () => {
            if (!blocked()) redo();
        },
        onClear: () => {
            if (!blocked()) clear();
        },
        onPointerDown: (event: PointerEvent) => {
            const canvas = event.currentTarget as HTMLCanvasElement | null;
            if (canvas === null || blocked() || loading() || !event.isPrimary || event.button !== 0) return;
            const engine = ensurePainter();
            if (engine === undefined) return;
            finish();
            if (!engine.begin({ tool: currentTool(), color: currentColor(), size: currentSize() }, pointOf(canvas, event))) return;
            event.preventDefault();
            gesture = { pointerId: event.pointerId, canvas };
            try {
                canvas.setPointerCapture(event.pointerId);
            } catch {
                //a synthetic pointer cannot be captured; the stroke still follows its events on the canvas
            }
        },
        onPointerMove: (event: PointerEvent) => {
            if (gesture === undefined || event.pointerId !== gesture.pointerId) return;
            if (blocked()) {
                gesture = undefined;
                painter?.cancel();
                waiters.wake();
                return;
            }
            const canvas = gesture.canvas;
            const events = typeof event.getCoalescedEvents === 'function' ? event.getCoalescedEvents() : [];
            const points = (events.length > 0 ? events : [event]).map((each) => pointOf(canvas, each));
            painter?.extend(...points);
        },
        onPointerUp: (event: PointerEvent) => {
            if (gesture === undefined || event.pointerId !== gesture.pointerId) return;
            finish();
        },
        onPointerCancel: (event: PointerEvent) => {
            if (gesture === undefined || event.pointerId !== gesture.pointerId) return;
            gesture = undefined;
            painter?.cancel();
            waiters.wake();
        },
        dispose: () => {
            disposed = true;
            gesture = undefined;
            sync.dispose();
            store.off(toolbarPaths, drawToolbar);
            store.off(valuePaths, onValue);
            store.off(sizePaths, onResize);
            store.off(backgroundPaths, onBackground);
            reading?.abort();
            reading = undefined;
            picture?.close();
            picture = undefined;
            painter?.dispose();
            painter = undefined;
            waiters.wake();
            field.dispose();
        }
    };
}
