/** The drawing box of the view's svg (`viewBox="0 0 100 32"`, stretched to the element) and the room kept for the line's ends */
const WIDTH = 100;
const HEIGHT = 32;
const INSET = 2;
const BAR_GAP = 0.2;
const MIN_BAR = 0.5;
const DECIMALS = 2;

const px = (value: number): string => String(Number(value.toFixed(DECIMALS)));

export interface SparkBar {
    readonly x: string;
    readonly y: string;
    readonly width: string;
    readonly height: string;
    readonly negative: boolean;
}

export interface SparkMarker {
    /** A path of no length at the value; the view draws it as a dot with a round cap that the stretched box does not squash */
    readonly d: string;
}

export interface SparkShape {
    /** The path of the line through the values, left to right */
    readonly line: string;
    /** The line closed down to the bottom, for `type: "area"` */
    readonly area: string;
    /** A bar per value from the zero line, keyed `b0`, `b1`… (not integer-like, so the order holds) */
    readonly bars: Readonly<Record<string, SparkBar>>;
    /** The dots of `marker` on the line, keyed `m0`, `m1`… by the value's place */
    readonly markers: Readonly<Record<string, SparkMarker>>;
}

/** How a line joins its points: straight, a monotone cubic that never overshoots a value, or steps halfway between them */
export type Curve = 'straight' | 'smooth' | 'step';
export const CURVES: readonly Curve[] = ['straight', 'smooth', 'step'];

/** Which values a sparkline marks with a dot: none, the last, the first and last, or the lowest and highest */
export type Marker = 'none' | 'last' | 'ends' | 'extremes';
export const MARKERS: readonly Marker[] = ['none', 'last', 'ends', 'extremes'];

export interface SparkOptions {
    readonly curve?: Curve;
    readonly marker?: Marker;
}

type Pair = readonly [number, number];

/** The tangent at each point of a monotone cubic through the points (Fritsch and Carlson); the x values may run either way */
function tangents(points: readonly Pair[]): number[] {
    const slope = (a: Pair, b: Pair): number => (b[0] === a[0] ? 0 : (b[1] - a[1]) / (b[0] - a[0]));
    return points.map((point, at) => {
        const before = points[at - 1];
        const after = points[at + 1];
        if (before === undefined) return after === undefined ? 0 : slope(point, after);
        if (after === undefined) return slope(before, point);
        const s0 = slope(before, point);
        const s1 = slope(point, after);
        if (s0 * s1 <= 0) return 0;
        const h0 = point[0] - before[0];
        const h1 = after[0] - point[0];
        const p = (s0 * h1 + s1 * h0) / (h0 + h1 || 1);
        return 2 * Math.sign(s0) * Math.min(Math.abs(s0), Math.abs(s1), 0.5 * Math.abs(p));
    });
}

/**
 * The path segments that join `points` after the first by `curve`: `L` lines, `C` cubics of a monotone curve, or `L`
 * steps that change halfway between two points. Numbers are written with at most `DECIMALS` decimals
 */
export function joinPoints(points: readonly Pair[], curve: Curve): string {
    const slopes = curve === 'smooth' ? tangents(points) : [];
    let d = '';
    for (let at = 1; at < points.length; at++) {
        const [x0, y0] = points[at - 1] as Pair;
        const [x1, y1] = points[at] as Pair;
        if (curve === 'smooth') {
            const third = (x1 - x0) / 3;
            d += ` C${px(x0 + third)} ${px(y0 + (slopes[at - 1] ?? 0) * third)} ${px(x1 - third)} ${px(y1 - (slopes[at] ?? 0) * third)} ${px(x1)} ${px(y1)}`;
        } else if (curve === 'step') {
            const middle = (x0 + x1) / 2;
            d += ` L${px(middle)} ${px(y0)} L${px(middle)} ${px(y1)} L${px(x1)} ${px(y1)}`;
        } else d += ` L${px(x1)} ${px(y1)}`;
    }
    return d;
}

/** The places of the values `marker` marks, in order and once each */
function markedPlaces(values: readonly number[], marker: Marker): number[] {
    const last = values.length - 1;
    const places =
        marker === 'last' ? [last] : marker === 'ends' ? [0, last] : marker === 'extremes' ? [values.indexOf(Math.min(...values)), values.indexOf(Math.max(...values))] : [];
    return [...new Set(places)].sort((a, b) => a - b);
}

/** The numbers of a `values` list; anything that is not a finite number is left out */
export const sparkValues = (value: unknown): number[] =>
    Array.isArray(value) ? value.filter((entry): entry is number => typeof entry === 'number' && Number.isFinite(entry)) : [];

/**
 * The shapes of a sparkline in the 100 × 32 box. The line and area span the values' own range (a flat list sits in
 * the middle); the bars span the range with zero in it, so a bar grows up or down from zero
 */
export function sparkShape(values: readonly number[], options: SparkOptions = {}): SparkShape {
    if (values.length === 0) return { line: '', area: '', bars: {}, markers: {} };
    const low = Math.min(...values);
    const high = Math.max(...values);
    const y = (value: number, from: number, to: number): number => (to > from ? HEIGHT - INSET - ((value - from) / (to - from)) * (HEIGHT - INSET * 2) : HEIGHT / 2);
    const x = (at: number): number => (values.length === 1 ? WIDTH / 2 : (at / (values.length - 1)) * WIDTH);
    const points = values.map((value, at) => [x(at), y(value, low, high)] as const);
    const first = points[0] as Pair;
    const line = `M${px(first[0])} ${px(first[1])}${joinPoints(points, options.curve ?? 'straight')}`;
    const last = points[points.length - 1] as readonly [number, number];
    const area = `${line} L${px(last[0])} ${HEIGHT} L${px(first[0])} ${HEIGHT} Z`;
    const barLow = Math.min(low, 0);
    const barHigh = Math.max(high, 0);
    const zero = y(0, barLow, barHigh);
    const slot = WIDTH / values.length;
    const bars: Record<string, SparkBar> = {};
    values.forEach((value, at) => {
        const top = y(value, barLow, barHigh);
        bars[`b${at}`] = {
            x: px(at * slot + (slot * BAR_GAP) / 2),
            y: px(Math.min(top, zero)),
            width: px(slot * (1 - BAR_GAP)),
            height: px(Math.max(Math.abs(zero - top), MIN_BAR)),
            negative: value < 0
        };
    });
    const markers: Record<string, SparkMarker> = {};
    for (const at of markedPlaces(values, options.marker ?? 'none')) {
        const [left, top] = points[at] as Pair;
        markers[`m${at}`] = { d: `M${px(left)} ${px(top)} L${px(left)} ${px(top)}` };
    }
    return { line, area, bars, markers };
}

/** The `_summary` template with its placeholders filled; an unknown placeholder stays as written */
export const fillSummary = (template: string, fields: Readonly<Record<string, string>>): string => template.replace(/\{(\w+)\}/g, (whole, name: string) => fields[name] ?? whole);
