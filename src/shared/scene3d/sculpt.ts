import { SCULPT_BRUSHES, sculptDab } from '@punyts/stateui-app/core';
import type { CustomGeometry, JsonValue, SculptBrush } from '@punyts/stateui-app/core';

/** A brush's radius and amount when `edit.brush` sets none (the renderer spaces the dabs by the same radius) */
export const DEFAULT_BRUSH = { kind: 'raise' as SculptBrush, radius: 0.2, amount: 0.05 };

const isRecord = (value: JsonValue | undefined): value is Record<string, JsonValue> => value !== null && typeof value === 'object' && !Array.isArray(value);

const positive = (value: JsonValue | undefined, fallback: number): number => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback);
const nonNegative = (value: JsonValue | undefined, fallback: number): number => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback);

/**
 * A mesh's `custom` geometry after a stroke of its sculpt brush (docs/design/stateui-mesh-editor.md, V7): one
 * `sculptDab` of the logic engine for each point of the stroke, with `edit.brush`'s `kind` (raise, lower, smooth or
 * pinch), `radius` and `amount`. Undefined when the geometry is not a custom one
 */
export function sculptStroke(geometry: JsonValue | undefined, brush: JsonValue | undefined, points: readonly (readonly [number, number, number])[]): JsonValue | undefined {
    if (!isRecord(geometry) || geometry.kind !== 'custom' || !Array.isArray(geometry.vertices) || !Array.isArray(geometry.faces)) return undefined;
    const given = isRecord(brush) ? brush : {};
    const kind = (SCULPT_BRUSHES as readonly JsonValue[]).includes(given.kind ?? null) ? (given.kind as SculptBrush) : DEFAULT_BRUSH.kind;
    const radius = positive(given.radius, DEFAULT_BRUSH.radius);
    const amount = nonNegative(given.amount, DEFAULT_BRUSH.amount);
    let shaped = geometry as unknown as CustomGeometry;
    for (const at of points) shaped = sculptDab(shaped, { at: [at[0], at[1], at[2]], radius, amount, brush: kind });
    return shaped as unknown as JsonValue;
}
