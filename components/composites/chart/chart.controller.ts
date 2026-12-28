import { report } from '@punyts/core';
import type { ControllerContext } from '@punyts/stateui';
import { buildScene } from '@punyts/stateui-2d/chart/chart.js';
import { formatOnce, readCategories, readEntries, readSeries, readValues } from '../shared/chart/data.js';
import { interactiveMarks, primitivePath, sceneToTree } from '@punyts/stateui-2d/chart/drawingTree.js';
import { createChartMotion } from '@punyts/stateui-2d/chart/motion.js';
import type { ChartMotion } from '@punyts/stateui-2d/chart/motion.js';
import { POINT_KEYS, pointAfter, tabStop } from '@punyts/stateui-2d/chart/navigate.js';
import { CHART_TYPES, px, seriesClass } from '@punyts/stateui-2d/chart/scene.js';
import type { ChartInput, ChartType, Point, Primitive, Scene, Sector } from '@punyts/stateui-2d/chart/scene.js';
import type { ViewBox } from '@punyts/stateui-2d/drawing/geometry.js';
import { createDrawingRenderer, drawingIssueError, isRendererKind } from '@punyts/stateui-2d/drawing/render.js';
import type { DrawingIssue, DrawingRenderer, RendererKind, ShapeEvent } from '@punyts/stateui-2d/drawing/render.js';
import type { CanvasDrawingRenderer } from '@punyts/stateui-2d/drawing/canvasRenderer.js';
import { createScheduler, isReducedMotion } from '@punyts/stateui-2d/drawing/scheduler.js';
import type { Scheduler } from '@punyts/stateui-2d/drawing/scheduler.js';
import type { ShapeTree } from '@punyts/stateui-2d/drawing/tree.js';
import { styleReader, timingOf } from '@punyts/stateui-2d/drawing/transition.js';
import '@punyts/stateui-2d/drawing/canvasRenderer.js';
import '@punyts/stateui-2d/drawing/svgRenderer.js';
import { createDataTable, tableModel } from '@punyts/stateui-2d/chart/table.js';
import type { DataTable } from '@punyts/stateui-2d/chart/table.js';
import { createPopover } from '../shared/popover/popover.js';
import type { PopoverHandle } from '../shared/popover/popover.js';
import { formatValue } from '../shared/format/format.js';
import { isUnrendered } from '../shared/records/viewport.js';
import { CURVES, joinPoints } from '../shared/spark/spark.js';
import { themedValue, watchThemed } from '../shared/themed/themed.js';
import type { Curve } from '../shared/spark/spark.js';

const text = (value: unknown, fallback = ''): string => (typeof value === 'string' && value !== '' ? value : fallback);
const TIP_ANCHOR = '--chart-point';
const finite = (value: unknown): number | undefined => (typeof value === 'number' && Number.isFinite(value) ? value : undefined);
/** The paths of the theme a mode, brand or motion switch writes (as the `drawing` watches them) */
const THEME_PATHS = ['$.theme.active', '$.theme.active.$all'];

/** The scene's `viewBox` (`0 0 <width> <height>`) as the box the renderer writes back unchanged */
const viewBoxOf = (value: string): ViewBox => {
    const [x = 0, y = 0, width = 0, height = 0] = value.split(' ').map(Number);
    return { x, y, width, height };
};

/** The look properties a theme may set (`grid`, `barCorners`, `curve`, `points`), read once per draw */
interface Look {
    readonly type: ChartType;
    readonly grid: string;
    readonly barCorners: string;
    readonly curve: Curve;
    readonly points: string;
    /** The theme's medium radius in pixels, for `barCorners: rounded` */
    readonly radius: number;
    readonly plot: Scene['plot'];
}

type Pair = readonly [number, number];
const pair = ([x, y]: Pair): string => `${px(x)} ${px(y)}`;
const CURVED_TYPES: readonly ChartType[] = ['line', 'area'];
const DOTTED_TYPES: readonly ChartType[] = ['line', 'area', 'radar'];

/** The points of a path of `M` and `L` commands, as the scene writes lines and areas, and whether it is closed */
function pathPoints(d: string): { points: Pair[]; closed: boolean } {
    const points: Pair[] = [];
    for (const match of d.matchAll(/[ML]\s*(-?[\d.]+(?:e[-+]?\d+)?)[\s,]+(-?[\d.]+(?:e[-+]?\d+)?)/gi)) points.push([Number(match[1]), Number(match[2])]);
    return { points, closed: /Z\s*$/i.test(d) };
}

/** A line's or area's `d` with its points joined by `curve`; an area (closed) is its top edge, then its bottom edge back */
function curvedPath(d: string, curve: Curve): string {
    const { points, closed } = pathPoints(d);
    if (points.length < 2) return d;
    if (!closed) return `M${pair(points[0] as Pair)}${joinPoints(points, curve)}`;
    const half = points.length / 2;
    if (!Number.isInteger(half)) return d;
    const upper = points.slice(0, half);
    const lower = points.slice(half);
    return `M${pair(upper[0] as Pair)}${joinPoints(upper, curve)} L${pair(lower[0] as Pair)}${joinPoints(lower, curve)} Z`;
}

/** A length token of the theme (`4px`, `0.25rem`) in pixels; 0 when it is not one */
function pixels(value: string | undefined): number {
    const match = /^(-?[\d.]+)(px|rem)?$/.exec(value ?? '');
    if (match === null) return 0;
    const number = Number(match[1]);
    return Number.isFinite(number) ? (match[2] === 'rem' ? number * 16 : number) : 0;
}

/** True when the look is every property's default, so the tree is drawn as the scene gives it */
const plainLook = (look: Look): boolean => look.grid === 'auto' && look.barCorners === 'square' && look.curve === 'straight' && look.points === 'shown';

/** The gridlines a look keeps, and for `both` on a bar, line or area chart a line across the plot at each category label */
function gridShapes(children: readonly ShapeTree[], axes: readonly ShapeTree[], look: Look): ShapeTree[] {
    if (look.grid === 'none') return [];
    if (look.grid === 'horizontal') return children.filter((shape) => !shape.key.startsWith('xgrid:') && !shape.key.startsWith('spoke:'));
    if (look.grid !== 'both' || !['bar', 'line', 'area'].includes(look.type)) return [...children];
    const across = axes
        .filter((shape) => shape.attrs?.class === 'tick x' && typeof shape.properties.x === 'number')
        .map((shape): ShapeTree => {
            const id = `xgrid:${shape.key.slice(shape.key.indexOf(':') + 1)}`;
            const x = shape.properties.x as number;
            return {
                kind: 'line',
                key: id,
                path: primitivePath({ id, layer: 'grid' }),
                properties: { stroke: '{color.border.base}', strokeWidth: 1, points: [[x, look.plot.top], [x, look.plot.bottom]] },
                children: [],
                attrs: { class: 'gridline' }
            };
        });
    return [...children, ...across];
}

/** A mark with the look: rounded bars, curved lines and areas, hidden dots */
function markShape(shape: ShapeTree, look: Look): ShapeTree {
    const kind = (shape.attrs?.class ?? '').split(' ')[0];
    if (kind === 'bar' && look.barCorners !== 'square') {
        const width = typeof shape.properties.width === 'number' ? shape.properties.width : 0;
        const height = typeof shape.properties.height === 'number' ? shape.properties.height : 0;
        const half = Math.max(0, Math.min(width, height) / 2);
        const radius = look.barCorners === 'pill' ? half : Math.min(look.radius, half);
        return { ...shape, properties: { ...shape.properties, radius: Number(px(radius)) } };
    }
    if ((kind === 'line' || kind === 'area') && look.curve !== 'straight' && CURVED_TYPES.includes(look.type) && typeof shape.properties.d === 'string') {
        return { ...shape, properties: { ...shape.properties, d: curvedPath(shape.properties.d, look.curve) } };
    }
    if (kind === 'dot' && look.points === 'hidden' && DOTTED_TYPES.includes(look.type)) return { ...shape, properties: { ...shape.properties, opacity: 0 } };
    return shape;
}

/** The tree with the look applied: the grid layer's lines, and the marks' corners, curves and dots. Pure */
function withLook(shapes: readonly ShapeTree[], look: Look): readonly ShapeTree[] {
    if (plainLook(look)) return shapes;
    const axes = shapes.find((layer) => layer.key === 'axes')?.children ?? [];
    return shapes.map((layer) => {
        if (layer.key === 'grid') return { ...layer, children: gridShapes(layer.children, axes, look) };
        if (layer.key === 'marks') return { ...layer, children: layer.children.map((shape) => markShape(shape, look)) };
        return layer;
    });
}

interface LegendItem {
    key: string;
    label: string;
    color: string;
    hidden: boolean;
}

/**
 * Draws the records through the SVG renderer of the drawing model (`createDrawingRenderer`, G2.2 of the graphics epic 2):
 * the scene (`buildScene`) becomes a shape tree (`sceneToTree`) that the renderer draws into an `svg` it adds to the
 * plot (the template parser makes every element HTML, so an `svg` in the view would not draw). The controller gives
 * that `svg` `role="group"`, labels it by `_title` and describes it by `_description`; the renderer writes only its
 * own attributes there, among them the `viewBox`, which the chart gives it as `0 0 <width> <height>`. The size comes
 * from a `ResizeObserver` on the plot; scales, ticks and marks come from `stateui-2d/src/chart/` (`scale.ts`,
 * `geometry.ts`, `donut.ts`), and labels from the shared formatter for `$.locale`. Series colours are the tokens
 * `color.data.categorical.1` to `8` in key order, written by the tree as paint; a donut colours its slices.
 *
 * Shapes have stable paths from the primitive ids, so a data change recomputes the scene and the renderer writes only the
 * attributes that differ: one changed value touches its own mark. A change of the series, of `type` or of `stacked`
 * clears the drawing and draws it again. Nothing reads layout: the size is the observer's, and the margins are estimated
 * from the label text.
 *
 * `type: "donut"` draws the first series as arcs with the total in the centre. The legend (`legend`: `bottom`, `end`,
 * `none`) lists the series (the slices of a donut); pressing an entry writes its key (a donut: the slice label) to or
 * from `hiddenSeries`, and the chart draws without it. Every bar, point and slice is a mark with `role="img"` and a name:
 * one is the tab stop, the arrow keys move between marks (Left and Right between categories, Up and Down between series,
 * Home and End to the ends), and hovering or focusing a mark shows its values in a tooltip drawn with the shared popover
 * code, anchored by custom properties on an element in the plot (an SVG mark cannot be a CSS anchor). A visually hidden
 * `table` with all the values follows the data.
 *
 * With `interactive` (G2.4 of the graphics epic 2) a click on a mark, or Enter or Space while it has focus, raises
 * `press` on the element with `detail: { key, series }`: the key of the mark's record (an array's index as a string, a
 * keyed map's key, as `readKeys` gives them) and the series key (a donut's slice: its record and the first series).
 * The chart raises it itself instead of making its shapes `interactive`, so the marks keep `role="img"`, their names
 * and the single tab stop. A hidden series draws no marks, so it has nothing to press. Without `interactive` a mark
 * raises nothing.
 *
 * `renderer: "canvas"` (G2.3 of the graphics epic 2) draws the same tree with the canvas renderer, for series of
 * thousands of points. Each mark is then an `interactive` shape with a hidden proxy `button` (its `role="img"`, name,
 * `data-point` and roving `tabindex` carried over), so the single tab stop, the arrow keys, the focus tooltip and Enter
 * and Space work on the proxies as on SVG marks; the proxy layer is the `group` labelled by `_title`. Hovering the
 * canvas shows the tooltip of the mark `hit()` finds under the pointer, and a click on the canvas or a proxy raises
 * `press` through the renderer's event. A browser that gives no canvas context reports one `SUI-RUN-DRAW` and keeps the
 * legend and the data table. Changing `renderer` swaps the renderer and draws again; the legend state stays in
 * `hiddenSeries`. The element carries `data-render="pending"` from a change until the renderer says the drawing is on
 * screen, then `"ready"`, with either renderer.
 *
 * With `transition` (`{ duration, easing }`, G2.4b of the graphics epic 2) a change of the records tweens the marks'
 * geometry (bar boxes, line and area points, slice angles) from where they are on screen to the new values, through
 * the shared scheduler of G1.8 (`createChartMotion` of `stateui-2d/src/chart/motion.ts`), in either renderer; a change
 * during a tween starts from the current geometry. Axes, ticks and gridlines are drawn at once. Any other redraw (the
 * series, `type`, `stacked`, the hidden series, a resize, a new renderer) jumps. With reduced motion
 * (`--ui-motion-duration-base` at 0, read on mount and after a theme switch) the marks jump and no frame is asked
 * for. `data-render` stays `pending` until a tween has arrived. Without `transition` nothing of this runs
 *
 * The looks a theme may set change the tree handed to the renderer (`withLook`), so both renderers draw them, a tween's
 * frames included: `grid` keeps the type's own gridlines (`auto`), adds a line at each category label (`both`), keeps only
 * the lines across (`horizontal`) or drops them (`none`); `barCorners` rounds bars by `--ui-radius-md` or to a pill;
 * `curve` joins a line's or area's points by a monotone cubic (`smooth`) or by steps; `points: hidden` draws the dots of a
 * line, area or radar at no opacity, so they keep their names, the tab stop and the tooltip, and the stylesheet shows an
 * SVG dot again under the pointer or keyboard focus. Every default draws the scene as it is
 */
export default function controller({ element, store, basePath }: ControllerContext) {
    const read = (name: string): unknown => store.get<unknown>(`${basePath}.${name}`);
    /** A look a theme may set: the node's own value, else the one on the host */
    const chosen = (name: string): string | undefined => themedValue(element, store, `${basePath}.${name}`, name);
    const recordsPath = `${basePath}.records`;
    const hiddenPath = `${basePath}.hiddenSeries`;
    const itemsPath = `${basePath}.legendItems`;
    const rendererPath = `${basePath}.renderer`;
    let disposed = false;
    let scheduled = false;
    let width = 0;
    let height = 0;
    let renderer: DrawingRenderer | undefined;
    /** The kind of `renderer`; undefined before the first one */
    let kind: RendererKind | undefined;
    /** The element that holds the marks and is the labelled `group`: the svg, or the canvas renderer's proxy layer */
    let group: Element | undefined;
    /** The canvas of a canvas renderer, for hover through `hit()` */
    let canvasElement: HTMLCanvasElement | undefined;
    let plotElement: HTMLElement | undefined;
    /** Bumped by every scheduled draw, so only the last draw marks the chart ready */
    let generation = 0;
    /** True once the plot's observer has reported, so a draw at the real size (or none, when hidden) is on its way */
    let sized = false;
    let viewBox: ViewBox = { x: 0, y: 0, width: 0, height: 0 };
    let dataTable: DataTable | undefined;
    let popover: PopoverHandle | undefined;
    let observer: ResizeObserver | undefined;
    let structure = '';
    let points = new Map<string, Point>();
    let ordered: Point[] = [];
    let active: string | undefined;
    let stop: { id: string; element: SVGElement } | undefined;
    let tipFor: string | undefined;
    let legendJson = '';
    /** The record key of each category position (a mark's `data-index`), from the last draw */
    let recordKeys: string[] = [];
    /** True when the records changed since the last draw, so the draw may tween */
    let recordsChanged = false;
    /** The scheduler and the marks' motion, made by the first draw with `transition` and dropped without it */
    let scheduler: Scheduler | undefined;
    let motion: ChartMotion | undefined;
    /** The look of the last draw, applied to every tree handed to the renderer (a tween's frames too) */
    let look: Look | undefined;
    /** Reduced motion as last read from the theme; undefined until read, and again after a theme switch */
    let reduced: boolean | undefined;

    const part = (selector: string): HTMLElement | null => element.shadowRoot?.querySelector<HTMLElement>(selector) ?? null;
    const rtl = (): boolean => getComputedStyle(element).direction === 'rtl';
    /** The element of the mark of a point id, as the renderer drew it */
    const markOf = (id: string): SVGElement | undefined => renderer?.elementOf(primitivePath({ id, layer: 'marks' })) as SVGElement | undefined;
    const readHidden = (): Set<string> => new Set((Array.isArray(read('hiddenSeries')) ? (read('hiddenSeries') as unknown[]) : []).filter((item): item is string => typeof item === 'string'));

    /** Moves the single tab stop to the point `id` (or the first point when it is gone); only the two marks involved are written */
    const syncStop = (): void => {
        if (renderer === undefined) return;
        const id = tabStop(ordered, active);
        const target = id === undefined ? undefined : markOf(id);
        if (stop === undefined ? target === undefined : stop.id === id && stop.element === target) return;
        if (stop !== undefined && stop.element.isConnected) stop.element.setAttribute('tabindex', '-1');
        stop = id === undefined || target === undefined ? undefined : { id, element: target };
        stop?.element.setAttribute('tabindex', '0');
    };

    const fillTip = (point: Point): void => {
        const tip = part('.tip');
        if (!tip) return;
        const document = tip.ownerDocument;
        const title = document.createElement('div');
        title.className = 'tip-title';
        title.textContent = point.title;
        const rows = point.rows.map((row) => {
            const line = document.createElement('div');
            line.className = row.current ? 'tip-row current' : 'tip-row';
            if (row.colour !== '') {
                const swatch = document.createElement('span');
                swatch.className = 'tip-swatch';
                swatch.dataset['color'] = row.colour;
                line.append(swatch);
            }
            const label = document.createElement('span');
            label.textContent = row.label;
            const value = document.createElement('span');
            value.className = 'tip-value';
            value.textContent = row.value;
            line.append(label, value);
            return line;
        });
        tip.replaceChildren(title, ...rows);
    };
    const showTip = (id: string): void => {
        const point = points.get(id);
        const anchor = part('.anchor');
        if (point === undefined || anchor === null || popover === undefined) return;
        anchor.style.setProperty('--sui-ax', `${px(point.x)}px`);
        anchor.style.setProperty('--sui-ay', `${px(point.y)}px`);
        fillTip(point);
        tipFor = id;
        popover.open();
    };
    const hideTip = (): void => {
        tipFor = undefined;
        popover?.close();
    };

    const legendOf = (input: ChartInput, hidden: ReadonlySet<string>): LegendItem[] =>
        input.type === 'heatmap'
            ? []
            : input.type === 'donut'
            ? input.categories.map((label, at) => ({ key: label, label, color: seriesClass(at), hidden: hidden.has(label) }))
            : input.series.map((entry, at) => ({ key: entry.key, label: entry.label, color: seriesClass(at), hidden: hidden.has(entry.key) }));

    /** Sets or removes a label attribute of the group, only when it differs */
    const labelGroup = (name: string, value: string | null): void => {
        if (group === undefined || group.getAttribute(name) === value) return;
        if (value === null) group.removeAttribute(name);
        else group.setAttribute(name, value);
    };
    const draw = (): void => {
        scheduled = false;
        if (disposed || renderer === undefined) return;
        const entries = readEntries(read('records'), text(read('sortBy')), read('sortDir') === 'desc' ? 'desc' : 'asc');
        const rows = entries.map(([, row]) => row);
        recordKeys = entries.map(([key]) => key);
        const specs = readSeries(read('series'));
        const type: ChartType = CHART_TYPES.find((candidate) => candidate === read('type')) ?? 'bar';
        const stacked = read('stacked') === true;
        const next = `${type}|${stacked}|${specs.map((spec) => `${spec.key}:${spec.field}`).join(',')}`;
        const restructured = next !== structure;
        if (restructured) {
            structure = next;
            renderer.update([]);
            stop = undefined;
        }
        const tween = recordsChanged && !restructured;
        recordsChanged = false;
        const digits = read('fractionDigits');
        const shareOptions = { format: text(read('format'), 'number'), currency: text(read('currency')), locale: text(store.get<unknown>('$.locale')) };
        const options = typeof digits === 'number' ? { ...shareOptions, fractionDigits: digits } : shareOptions;
        const hidden = readHidden();
        //a value is written in a mark's name, every tooltip row of its category and the data table: formatted once per draw
        const format = formatOnce((value) => formatValue(value, options));
        const xFormat = text(read('xFormat'), 'text');
        const categories = readCategories(rows, text(read('x'), 'x'));
        const input: ChartInput = {
            type,
            categories: type === 'scatter' || xFormat === 'text' ? categories : categories.map((category) => formatValue(category, { format: xFormat, locale: shareOptions.locale }) || category),
            yRange: { min: finite(read('min')), max: finite(read('max')) },
            xRange: { min: finite(read('xMin')), max: finite(read('xMax')) },
            series: specs.map((spec) => ({ key: spec.key, label: spec.label, values: readValues(rows, spec.field) })),
            stacked,
            width,
            height,
            format,
            percent: (share) => formatValue(share, { ...shareOptions, format: 'percent' }),
            formatX: (value) => formatValue(value, { format: 'number', locale: shareOptions.locale }),
            hidden,
            texts: { total: text(read('_total')), category: text(read('_category')), value: text(read('_value')), share: text(read('_share')) }
        };
        // written only when they change, so a changed value touches only its own marks
        labelGroup('aria-labelledby', text(read('_title')) === '' ? null : 'title');
        labelGroup('aria-describedby', text(read('_description')) === '' ? null : 'description');
        const scene = buildScene(input);
        viewBox = viewBoxOf(scene.viewBox);
        const barCorners = chosen('barCorners') ?? 'square';
        look = {
            type,
            grid: chosen('grid') ?? 'auto',
            barCorners,
            curve: CURVES.find((curve) => curve === chosen('curve')) ?? 'straight',
            points: chosen('points') ?? 'shown',
            radius: type === 'bar' && barCorners === 'rounded' ? pixels(styleReader(element)('--ui-radius-md')) : 0,
            plot: scene.plot
        };
        const { shapes } = sceneToTree(scene);
        show(moveMarks(shapes, scene.primitives, tween));
        ordered = [...scene.points];
        points = new Map(scene.points.map((point) => [point.id, point]));
        syncStop();
        if (tipFor !== undefined) {
            if (points.has(tipFor)) showTip(tipFor);
            else hideTip();
        }
        dataTable?.draw(text(read('_title')), tableModel(input));
        const items = legendOf(input, hidden);
        const json = JSON.stringify(items);
        if (json !== legendJson) {
            legendJson = json;
            store.set(itemsPath, Object.fromEntries(items.map((item, at) => [String(at), item])));
        }
        //a draw before the plot's observer has spoken is at no size, so only a later draw makes the chart ready
        const at = sized ? generation : -1;
        const drawn = renderer.drawn();
        void (scheduler === undefined ? drawn : drawn.then(() => scheduler?.settled())).then(() => {
            if (!disposed && at === generation) element.setAttribute('data-render', 'ready');
        });
    };

    /** Hands a tree to the renderer */
    const show = (tree: readonly ShapeTree[]): void => {
        if (renderer === undefined) return;
        const shapes = look === undefined ? tree : withLook(tree, look);
        if (kind === 'canvas') {
            renderer.update(interactiveMarks(shapes));
            //the chart draws inside a frame (the observer's or the scheduler's), so the canvas paints now instead of a
            //frame later, and the proxies are laid out once, at their places
            if (width > 0 && height > 0) (renderer as CanvasDrawingRenderer).paint();
        } else renderer.update(shapes);
    };

    /** True while motion is reduced: read on mount and after a theme switch, not on every draw */
    const reducedMotion = (): boolean => {
        reduced ??= isReducedMotion(styleReader(element));
        return reduced;
    };

    /** Stops the marks' motion and forgets it (`transition` removed, or the chart disposed) */
    const dropMotion = (): void => {
        scheduler?.dispose();
        scheduler = undefined;
        motion = undefined;
    };

    /**
     * The tree to draw now. Without `transition` it is the tree as it is, and no scheduler exists. With it, the marks
     * a records change (`tween`) moved start from where they are on screen, and every other draw jumps
     */
    const moveMarks = (shapes: readonly ShapeTree[], primitives: readonly Primitive[], tween: boolean): readonly ShapeTree[] => {
        const timing = timingOf(read('transition') as Parameters<typeof timingOf>[0], styleReader(element));
        if (timing === undefined) {
            if (scheduler !== undefined) dropMotion();
            return shapes;
        }
        if (scheduler === undefined) {
            scheduler = createScheduler({
                requestFrame: (callback) => requestAnimationFrame(callback),
                cancelFrame: (handle) => cancelAnimationFrame(handle),
                onFrame: () => {
                    if (!disposed && motion !== undefined) show(motion.current());
                }
            });
            motion = createChartMotion(scheduler);
        }
        scheduler.setReduced(reducedMotion());
        const sectors = new Map<string, Sector>();
        for (const primitive of primitives) if (primitive.sector !== undefined) sectors.set(primitivePath(primitive), primitive.sector);
        return (motion as ChartMotion).apply(shapes, sectors, tween && !scheduler.reduced ? timing : undefined);
    };

    /** A theme switch may change reduced motion: read again, and a running tween ends at once when it is now reduced */
    const onTheme = (): void => {
        reduced = undefined;
        if (scheduler === undefined || scheduler.idle) return;
        requestAnimationFrame(() => {
            if (!disposed) scheduler?.setReduced(reducedMotion());
        });
    };
    const onRecords = (): void => {
        recordsChanged = true;
        schedule();
    };
    const schedule = (): void => {
        if (disposed) return;
        generation += 1;
        element.setAttribute('data-render', 'pending');
        if (scheduled) return;
        scheduled = true;
        queueMicrotask(draw);
    };

    const recordPaths = (): string[] => [
        recordsPath,
        `${recordsPath}.$every`,
        ...[text(read('x'), 'x'), ...readSeries(read('series')).map((spec) => spec.field)].map((field) => `${recordsPath}.$every.${field}`)
    ];
    const propertyPaths = ['type', 'x', 'xFormat', 'sortBy', 'sortDir', 'min', 'max', 'xMin', 'xMax', 'series', 'series.$all', 'stacked', 'grid', 'barCorners', 'curve', 'points', 'format', 'currency', 'fractionDigits', 'hiddenSeries', 'hiddenSeries.$all', '_title', '_description', '_total', '_category', '_value', '_share']
        .map((name) => `${basePath}.${name}`)
        .concat('$.locale');
    let watchedRecords = recordPaths();
    const onShape = (): void => {
        store.off(watchedRecords, onRecords);
        watchedRecords = recordPaths();
        store.on(watchedRecords, onRecords);
        schedule();
    };
    store.on(watchedRecords, onRecords);
    store.on(propertyPaths, onShape);
    const lookStops = ['grid', 'barCorners', 'curve', 'points'].map((name) => watchThemed(element, store, `${basePath}.${name}`, name, onShape));
    store.on(THEME_PATHS, onTheme);
    element.setAttribute('data-render', 'pending');

    //the view is drawn once the controller has returned, so the SVG and the observer start in the next microtask
    const start = (attempts: number): void => {
        if (disposed) return;
        const plot = part('.plot');
        const tip = part('.tip');
        const data = part('.data');
        if (!plot || !tip || !data) {
            if (attempts > 0) queueMicrotask(() => start(attempts - 1));
            return;
        }
        plotElement = plot;
        ensureRenderer();
        store.on(rendererPath, ensureRenderer);
        dataTable = createDataTable(data);
        popover = createPopover({ element: tip, placement: 'top', anchor: TIP_ANCHOR, onDismiss: () => (tipFor = undefined) });
        observer = new ResizeObserver((entries) => {
            const first = !sized;
            sized = true;
            //a hidden chart (a section or tab not shown) keeps its last drawing instead of redrawing at no size and again when shown
            const shown = entries.filter((entry) => !isUnrendered(entry));
            if (shown.length === 0) {
                //one not shown from the start has no size to wait for: it is ready once the draw it has is on screen
                if (first) requestAnimationFrame(schedule);
                return;
            }
            for (const entry of shown) {
                width = entry.contentRect.width;
                height = entry.contentRect.height;
            }
            //the redraw can change the layout (the legend), so it waits for the next frame instead of looping inside the observer
            requestAnimationFrame(schedule);
        });
        observer.observe(plot);
        schedule();
    };
    queueMicrotask(() => start(8));

    /** Takes the listeners off the current renderer's elements, empties the renderer and disposes it */
    const dropRenderer = (): void => {
        if (group !== undefined) for (const [type, handler] of Object.entries(kind === 'canvas' ? proxyHandlers : handlers)) group.removeEventListener(type, handler as EventListener);
        if (canvasElement !== undefined) for (const [type, handler] of Object.entries(canvasHandlers)) canvasElement.removeEventListener(type, handler as EventListener);
        //every shape is removed first, so nothing is left in the element the renderer takes away
        motion?.stop();
        renderer?.update([]);
        renderer?.dispose();
        renderer = undefined;
        group = undefined;
        canvasElement = undefined;
        stop = undefined;
        structure = '';
    };

    /** Makes the renderer `renderer` names (`svg` by default), replacing one of the other kind, and draws again */
    const ensureRenderer = (): void => {
        const plot = plotElement;
        if (disposed || plot === undefined) return;
        const value = store.get<unknown>(rendererPath);
        const wanted: RendererKind = isRendererKind(value) ? value : 'svg';
        if (renderer !== undefined && kind === wanted) return;
        if (tipFor !== undefined) hideTip();
        dropRenderer();
        kind = wanted;
        renderer = createDrawingRenderer(plot, {
            renderer: wanted,
            path: basePath,
            get viewBox(): ViewBox {
                return viewBox;
            },
            reducedMotion: () => false,
            readProperty: () => undefined,
            onEvent: (event: ShapeEvent) => {
                //canvas: a click on the canvas or a proxy, or Enter or Space on a focused proxy, is a press of that mark
                if (event.name === 'press') press(renderer?.elementOf(event.shape) ?? null);
            },
            onIssue: (issue: DrawingIssue) => {
                const error = drawingIssueError(issue);
                report.error(error.message, { code: error.code, path: basePath });
            }
        });
        if (wanted === 'canvas') {
            const canvas = (renderer as CanvasDrawingRenderer).canvas;
            const layer = canvas.previousElementSibling;
            //first in the plot as the svg is, so the anchor and the tip follow them
            if (layer !== null) plot.prepend(layer, canvas);
            else plot.prepend(canvas);
            canvas.setAttribute('aria-hidden', 'true');
            for (const [type, handler] of Object.entries(canvasHandlers)) canvas.addEventListener(type, handler as EventListener);
            canvasElement = canvas;
            group = layer ?? undefined;
            if (group !== undefined) for (const [type, handler] of Object.entries(proxyHandlers)) group.addEventListener(type, handler as EventListener);
        } else {
            const svg = plot.querySelector<SVGSVGElement>(':scope > svg');
            if (svg !== null) {
                //first in the plot as before, so the anchor and the tip follow it
                plot.prepend(svg);
                for (const [type, handler] of Object.entries(handlers)) svg.addEventListener(type, handler as EventListener);
                group = svg;
            }
        }
        group?.setAttribute('role', 'group');
        if (text(read('_title')) !== '') group?.setAttribute('aria-labelledby', 'title');
        schedule();
    };

    const pointOf = (target: EventTarget | null): string | undefined => {
        const mark = target instanceof Element ? target.closest('[data-point]') : null;
        return mark?.getAttribute('data-point') ?? undefined;
    };

    /** Raises `press` for the mark `target` is in, when the chart is `interactive`; true when it raised one */
    const press = (target: EventTarget | null): boolean => {
        if (read('interactive') !== true) return false;
        const mark = target instanceof Element ? target.closest('[data-point]') : null;
        const series = mark?.getAttribute('data-series') ?? null;
        const index = mark?.getAttribute('data-index') ?? null;
        const key = index === null ? undefined : recordKeys[Number(index)];
        if (series === null || key === undefined) return false;
        element.dispatchEvent(new CustomEvent('press', { detail: { key, series }, bubbles: true, composed: true }));
        return true;
    };

    /** The mark under the pointer on the canvas (`hit()` at the pointer in drawing units), as a point id */
    const pointAt = (event: PointerEvent): string | undefined => {
        if (renderer === undefined || canvasElement === undefined) return undefined;
        const rect = canvasElement.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return undefined;
        const x = viewBox.x + ((event.clientX - rect.left) * viewBox.width) / rect.width;
        const y = viewBox.y + ((event.clientY - rect.top) * viewBox.height) / rect.height;
        return renderer.hit(x, y)?.attrs?.['data-point'];
    };
    /** Shows the tooltip of the focused mark when there is one, else hides it */
    const tipForFocus = (): void => {
        const focused = element.shadowRoot?.activeElement;
        if (focused instanceof Element && focused.hasAttribute('data-point')) showTip(focused.getAttribute('data-point') as string);
        else hideTip();
    };

    const handlers = {
        click: (event: MouseEvent) => {
            press(event.target);
        },
        pointerover: (event: PointerEvent) => {
            const id = pointOf(event.target);
            if (id !== undefined) showTip(id);
        },
        pointerout: (event: PointerEvent) => {
            if (pointOf(event.relatedTarget) !== undefined) return;
            tipForFocus();
        },
        focusin: (event: FocusEvent) => {
            const id = pointOf(event.target);
            if (id === undefined) return;
            active = id;
            syncStop();
            showTip(id);
        },
        focusout: (event: FocusEvent) => {
            if (pointOf(event.relatedTarget) === undefined) hideTip();
        },
        keydown: (event: KeyboardEvent) => {
            if ((event.key === 'Enter' || event.key === ' ') && !event.repeat && !event.altKey && !event.ctrlKey && !event.metaKey) {
                //Space would scroll the page and Enter could submit a form around the chart
                if (press(event.target)) event.preventDefault();
                return;
            }
            if (event.altKey || event.ctrlKey || event.metaKey || !(POINT_KEYS as readonly string[]).includes(event.key)) return;
            const from = pointOf(event.target);
            if (from === undefined) return;
            event.preventDefault();
            const next = pointAfter(ordered, from, event.key, { rtl: rtl(), ring: read('type') === 'donut' });
            if (next !== undefined) markOf(next)?.focus();
        }
    };

    /** The canvas: hovering shows the tooltip of the mark `hit()` finds under the pointer */
    const canvasHandlers = {
        pointermove: (event: PointerEvent) => {
            const id = pointAt(event);
            if (id === undefined) {
                if (tipFor !== undefined) tipForFocus();
            } else if (id !== tipFor) showTip(id);
        },
        pointerleave: () => tipForFocus()
    };
    /** The proxy layer: focus and the arrow keys as on SVG marks; Enter and Space are the renderer's press */
    const proxyHandlers = {
        focusin: handlers.focusin,
        focusout: handlers.focusout,
        keydown: (event: KeyboardEvent) => {
            if (event.key === 'Enter' || event.key === ' ') return;
            handlers.keydown(event);
        }
    };

    return {
        onLegend: (event: MouseEvent) => {
            const key = (event.currentTarget as HTMLElement | null)?.dataset['key'];
            if (key === undefined) return;
            const hidden = readHidden();
            if (!hidden.delete(key)) hidden.add(key);
            store.set(hiddenPath, [...hidden]);
        },
        dispose: () => {
            disposed = true;
            observer?.disconnect();
            store.off(watchedRecords, onRecords);
            store.off(propertyPaths, onShape);
            for (const stop of lookStops) stop();
            store.off(THEME_PATHS, onTheme);
            store.off(rendererPath, ensureRenderer);
            popover?.dispose();
            dataTable?.clear();
            dropRenderer();
            dropMotion();
        }
    };
}
