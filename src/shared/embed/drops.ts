import type { MarkRect, MeasuredNode } from './marks.js';

/**
 * Where a part dropped on the app inside lands (`embeddedApp`'s `drop`): the zones that tile its containers, each saying
 * where a part let go there goes, and the sections a drop can go in, outlined. A drawing over the app makes each zone an
 * interactive rect; the zone the pointer is over (`dropAt`) shows its line and its container.
 */

/**
 * What is dropped: a part (a component, or `move`, the path of a part moved) or records (a dataset, on a part that
 * shows them). `unit` is one pixel of the screen in the app's pixels (1 / the zoom it is shown at), so the outlines,
 * tags and lines keep their size on screen
 */
export interface DropAsked {
    readonly kind: 'part' | 'records';
    readonly move?: string;
    readonly unit: number;
}

/** A node of the screen that shows records, as `screenInfoOf` names it (`RecordsPart` of `@punyts/stateui-app/document`) */
export interface DropRecordsPart {
    readonly node: string;
    readonly key: string;
    readonly component: string;
    readonly [field: string]: unknown;
}

/** What `embeddedApp` exposes for its `drop` */
export interface Drops {
    /** The zones, inner containers after outer, each `{ key, x, y, width, height, target, flow, label }` and `before`, `after`, `innerX`, `innerY` or `part` */
    readonly dropZones: Record<string, unknown>[];
    /** The sections a drop can go in: `{ path, x, y, width, height, label }` */
    readonly dropSections: Record<string, unknown>[];
    /** The zone at `dropAt`: its container's box with the zone's label, none while no zone is pointed at */
    readonly dropTarget: Record<string, unknown>[];
    /** The zone at `dropAt`: the line where its part goes, none in an adhoc layout, for records, or with no zone */
    readonly dropLine: Record<string, unknown>[];
}

/** The thickness of a drop line, in pixels of the screen */
const LINE = 3;
const round = (value: number): number => Math.round(value * 100) / 100;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const lastKey = (path: string): string => path.slice(path.lastIndexOf('.') + 1);
const depth = (path: string): number => path.split('.').length;
const box = (rect: MarkRect): MarkRect => ({ x: rect.x, y: rect.y, width: rect.width, height: rect.height });

/** What `drop` asks for, or undefined for nothing dropped */
export function dropAsked(value: unknown): DropAsked | undefined {
    if (!isRecord(value) || (value['kind'] !== 'part' && value['kind'] !== 'records')) return undefined;
    const unit = typeof value['unit'] === 'number' && value['unit'] > 0 ? value['unit'] : 1;
    return { kind: value['kind'], unit, ...(typeof value['move'] === 'string' && value['move'] !== '' ? { move: value['move'] } : {}) };
}

/** True for a node that lays out children a part can go in: not the app node (its children are screens), not a region */
function takesParts(node: MeasuredNode, move: string | undefined): boolean {
    if (node.area === undefined || node.path === '$.app' || node.area.flow === 'region') return false;
    return move === undefined || (node.path !== move && !node.path.startsWith(`${move}.`));
}

/** The zones of one container: bands between its children in a row or a column, halves of each child in a grid, all of it otherwise */
function zonesOf(node: MeasuredNode, move: string | undefined, unit: number): Record<string, unknown>[] {
    const LINE_WIDTH = round(LINE * unit);
    const flow = node.area?.flow ?? 'column';
    const rect = node.rect;
    const base = { target: node.path, flow, label: lastKey(node.path) };
    const children = (node.children ?? []).filter((child) => child.path !== move && child.rect.width > 0 && child.rect.height > 0);
    if (flow === 'adhoc') {
        const inner = node.area?.rect ?? rect;
        return [{ ...box(rect), ...base, innerX: inner.x, innerY: inner.y }];
    }
    if (children.length === 0) return [{ ...box(rect), ...base, line: { x: rect.x + 4, y: rect.y + 4, width: Math.max(8, rect.width - 8), height: LINE_WIDTH } }];
    if (flow === 'grid') {
        const last = children[children.length - 1] as (typeof children)[number];
        const zones: Record<string, unknown>[] = [{ ...box(rect), ...base, after: lastKey(last.path), line: { x: last.rect.x + last.rect.width, y: last.rect.y, width: LINE_WIDTH, height: last.rect.height } }];
        for (const child of children) {
            const half = child.rect.width / 2;
            zones.push({ x: child.rect.x, y: child.rect.y, width: half, height: child.rect.height, ...base, before: lastKey(child.path), line: { x: child.rect.x - LINE_WIDTH, y: child.rect.y, width: LINE_WIDTH, height: child.rect.height } });
            zones.push({ x: child.rect.x + half, y: child.rect.y, width: half, height: child.rect.height, ...base, after: lastKey(child.path), line: { x: child.rect.x + child.rect.width, y: child.rect.y, width: LINE_WIDTH, height: child.rect.height } });
        }
        return zones;
    }
    // A row lays its children across, anything else down: each band runs from the middle of one child to the next's
    const across = flow === 'row';
    const start = across ? rect.x : rect.y;
    const end = across ? rect.x + rect.width : rect.y + rect.height;
    const middle = (child: (typeof children)[number]): number => (across ? child.rect.x + child.rect.width / 2 : child.rect.y + child.rect.height / 2);
    const band = (from: number, to: number): MarkRect => (across ? { x: from, y: rect.y, width: Math.max(0, to - from), height: rect.height } : { x: rect.x, y: from, width: rect.width, height: Math.max(0, to - from) });
    const zones: Record<string, unknown>[] = children.map((child, index) => {
        const from = index === 0 ? start : middle(children[index - 1] as (typeof children)[number]);
        const line = across ? { x: child.rect.x - LINE_WIDTH, y: child.rect.y, width: LINE_WIDTH, height: child.rect.height } : { x: child.rect.x, y: child.rect.y - LINE_WIDTH, width: child.rect.width, height: LINE_WIDTH };
        return { ...band(from, middle(child)), ...base, before: lastKey(child.path), line };
    });
    const last = children[children.length - 1] as (typeof children)[number];
    const line = across ? { x: last.rect.x + last.rect.width, y: last.rect.y, width: LINE_WIDTH, height: last.rect.height } : { x: last.rect.x, y: last.rect.y + last.rect.height, width: last.rect.width, height: LINE_WIDTH };
    zones.push({ ...band(middle(last), end), ...base, after: lastKey(last.path), line });
    return zones;
}

/**
 * The drops of what `drop` asks for over the nodes last measured: for a part, the zones of every container that takes
 * one (inner after outer, so an inner container's zones are over its parent's) and the containers as sections; for
 * records, the measured parts that show records, each one zone and one section. `dropAt` names the zone pointed at
 */
export function dropsOf(nodes: readonly MeasuredNode[], drop: unknown, records: readonly DropRecordsPart[], dropAt: unknown): Drops {
    const asked = dropAsked(drop);
    if (asked === undefined) return { dropZones: [], dropSections: [], dropTarget: [], dropLine: [] };
    const shown = nodes.filter((node) => node.rect.width > 0 && node.rect.height > 0);
    let zones: Record<string, unknown>[];
    let sections: Record<string, unknown>[];
    if (asked.kind === 'records') {
        const byPath = new Map(shown.map((node) => [node.path, node]));
        const parts = records.flatMap((part) => {
            const node = byPath.get(part.node);
            return node === undefined ? [] : [{ part, node }];
        });
        sections = parts.map(({ part, node }) => ({ path: node.path, ...box(node.rect), label: `${part.key} · ${part.component}` }));
        zones = parts.map(({ part, node }) => ({ ...box(node.rect), target: node.path, flow: 'records', label: part.key, part }));
    } else {
        const containers = shown.filter((node) => takesParts(node, asked.move)).sort((a, b) => depth(a.path) - depth(b.path));
        sections = containers.map((node) => ({ path: node.path, ...box(node.rect), label: `${lastKey(node.path)} · ${node.area?.flow ?? 'column'}` }));
        zones = containers.flatMap((node) => zonesOf(node, asked.move, asked.unit));
    }
    // Sections dashed and thin, the target solid; each tag on the line above its box
    const look = (width: number, dash: number[], size: number) => ({ strokeWidth: round(width * asked.unit), dash: dash.map((each) => round(each * asked.unit)), tagSize: round(size * asked.unit) });
    sections = sections.map((section) => ({ ...section, ...look(1, [4, 3], 11) }));
    const keyed: Record<string, unknown>[] = zones.map((zone, index) => ({ key: `z${index}`, ...zone }));
    const at = keyed.find((zone) => zone['key'] === dropAt);
    const target = at === undefined ? undefined : shown.find((node) => node.path === at['target']);
    const line = at !== undefined && isRecord(at['line']) ? at['line'] : undefined;
    return {
        dropZones: keyed.map(({ line: _line, ...zone }) => zone),
        dropSections: sections,
        dropTarget: at === undefined || target === undefined ? [] : [{ ...box(target.rect), label: at['label'], path: target.path, ...look(2, [], 12) }],
        dropLine: line === undefined ? [] : [line]
    };
}
