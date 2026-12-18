/** A box in the app's own pixels */
export interface MarkRect {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}

/** A node of the app inside as the host measures it (`InspectedNode` of `@punyts/stateui-app`) */
export interface MeasuredNode {
    readonly path: string;
    readonly component: string;
    readonly rect: MarkRect;
    readonly area?: {
        readonly rect: MarkRect;
        readonly flow?: string;
        readonly gap?: { readonly row: number; readonly column: number };
        readonly columns?: readonly number[];
        readonly rows?: readonly number[];
    };
    readonly children?: readonly { readonly path: string; readonly rect: MarkRect }[];
}

/** What `embeddedApp` exposes for its `marks` */
export interface Marked {
    /** Each mark whose node is measured: its own fields, then the node's box (`boxRecord`) */
    readonly marked: Record<string, unknown>[];
    /** The gaps and grid cells of the marks that ask for `layout`: `{ path, piece, x, y, width, height }`, piece `gap` or `cell` */
    readonly markedLayout: Record<string, unknown>[];
}

/** The record of a measured node in `boxes`: its box, its content box and how it lays out its children */
export function boxRecord(node: MeasuredNode): Record<string, unknown> {
    // An area with nothing in it measures no box; the node's own box stands for it
    const area = node.area?.rect;
    const inner = area !== undefined && area.width > 0 && area.height > 0 ? area : node.rect;
    return {
        path: node.path,
        component: node.component,
        x: node.rect.x,
        y: node.rect.y,
        width: node.rect.width,
        height: node.rect.height,
        innerX: inner.x,
        innerY: inner.y,
        innerWidth: inner.width,
        innerHeight: inner.height,
        flow: node.area?.flow ?? 'none'
    };
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** A piece of a layout, left out when too thin to see */
function piece(path: string, kind: 'gap' | 'cell', rect: MarkRect): Record<string, unknown>[] {
    return rect.width > 0.5 && rect.height > 0.5 ? [{ path, piece: kind, x: rect.x, y: rect.y, width: rect.width, height: rect.height }] : [];
}

/**
 * The gaps of a node's layout and, in a grid, every cell, filled or not: in a row or column only the gaps between
 * neighbours on one line (a wrapped row starts a new line)
 */
export function layoutPieces(node: MeasuredNode): Record<string, unknown>[] {
    const area = node.area;
    if (area === undefined) return [];
    const { rect } = area;
    const gap = area.gap ?? { row: 0, column: 0 };
    const pieces: Record<string, unknown>[] = [];
    if (area.flow === 'grid' && area.columns !== undefined) {
        const heights = area.rows !== undefined && area.rows.length > 0 ? area.rows : [rect.height];
        let y = rect.y;
        heights.forEach((height, row) => {
            if (row > 0) pieces.push(...piece(node.path, 'gap', { x: rect.x, y: y - gap.row, width: rect.width, height: gap.row }));
            let x = rect.x;
            (area.columns ?? []).forEach((width, column) => {
                if (column > 0 && row === 0) pieces.push(...piece(node.path, 'gap', { x: x - gap.column, y: rect.y, width: gap.column, height: rect.height }));
                pieces.push(...piece(node.path, 'cell', { x, y, width, height }));
                x += width + gap.column;
            });
            y += height + gap.row;
        });
        return pieces;
    }
    if (area.flow !== 'row' && area.flow !== 'column') return pieces;
    const across = area.flow === 'row';
    const items = (node.children ?? []).map((child) => child.rect).sort((a, b) => (across ? a.x - b.x : a.y - b.y));
    for (let index = 1; index < items.length; index++) {
        const a = items[index - 1];
        const b = items[index];
        if (across && (b.y >= a.y + a.height || a.y >= b.y + b.height)) continue;
        if (!across && (b.x >= a.x + a.width || a.x >= b.x + b.width)) continue;
        const top = Math.min(a.y, b.y);
        const left = Math.min(a.x, b.x);
        pieces.push(
            ...piece(
                node.path,
                'gap',
                across
                    ? { x: a.x + a.width, y: top, width: b.x - a.x - a.width, height: Math.max(a.y + a.height, b.y + b.height) - top }
                    : { x: left, y: a.y + a.height, width: Math.max(a.x + a.width, b.x + b.width) - left, height: b.y - a.y - a.height }
            )
        );
    }
    return pieces;
}

/**
 * The marks over the measured nodes: each mark (a record with a `path`) whose node is on screen, with its own fields
 * and the node's box, and for a mark with `layout: true` the gaps and cells of the node's layout. A mark whose node is
 * not measured is left out
 */
export function markedOf(nodes: readonly MeasuredNode[], marks: unknown): Marked {
    const byPath = new Map(nodes.map((node) => [node.path, node]));
    const marked: Record<string, unknown>[] = [];
    const markedLayout: Record<string, unknown>[] = [];
    for (const mark of Array.isArray(marks) ? marks : []) {
        if (!isRecord(mark) || typeof mark['path'] !== 'string') continue;
        const node = byPath.get(mark['path']);
        if (node === undefined) continue;
        marked.push({ ...mark, ...boxRecord(node) });
        if (mark['layout'] === true) markedLayout.push(...layoutPieces(node));
    }
    return { marked, markedLayout };
}
