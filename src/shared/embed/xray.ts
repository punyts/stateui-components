import type { LayoutBox, ScreenInfo } from '@punyts/stateui-app/document';

/** The layers an x-ray shows a screen in: its containers and parts, what they link to, or what they run */
export type XrayKind = 'layout' | 'data' | 'logic';

export const XRAY_KINDS: readonly XrayKind[] = ['layout', 'data', 'logic'];

/** A line under a node: what a link reads or writes, or what a handler runs; a unit's line opens the unit */
export interface XrayLine {
    readonly text: string;
    readonly unit: string;
    readonly hideText: boolean;
    readonly hideUnit: boolean;
}

/**
 * A node as the x-ray shows it. A container is focused by a press on it (`›`), a part opens in the inspector; each has
 * its lines in Data and Logic, or a note that it has none (`hideNoHandler`, `hideNoLink`), and is dimmed then.
 * `values.part` is its key, for the texts that name it
 */
export interface XrayNode {
    readonly path: string;
    readonly key: string;
    /** A container's layout, or a part's component */
    readonly note: string;
    /** Its key and note as one line, with ` ›` after a container's */
    readonly label: string;
    readonly container: boolean;
    /** Hide the press that focuses a container (on a part) and the one that opens a part (on a container) */
    readonly hideCard: boolean;
    readonly hidePart: boolean;
    readonly lines: Record<string, XrayLine>;
    readonly hideLines: boolean;
    readonly hideNoHandler: boolean;
    readonly hideNoLink: boolean;
    readonly dim: boolean;
    readonly hideRemove: boolean;
    /** What a + adds into: the container's layout and what it accepts */
    readonly layout: string;
    readonly accepts: readonly string[] | null;
    readonly values: { readonly part: string };
}

/** A child of the focused container: a container as a card with its own children, a part as a row */
export interface XrayItem extends XrayNode {
    readonly children: Record<string, XrayNode>;
    readonly hideChildren: boolean;
    readonly hideAdd: boolean;
}

/** A container from the root to the focus: each but the last focuses it */
export interface XrayCrumb {
    readonly path: string;
    readonly key: string;
    readonly hideLink: boolean;
    readonly hideNow: boolean;
}

/** A state path the screen uses (Data) or a logic unit it runs (Logic), as a chip */
export interface XrayChip {
    readonly path: string;
    readonly label: string;
    readonly hidePath: boolean;
    readonly hideUnit: boolean;
}

/**
 * The x-ray of a screen in one layer: the focused container itself (its fields and lines), the trail to it, its
 * children laid out as its layout lays them (`flow`, and `grow` in a row), and the screen's paths or units. Maps are
 * keyed `c0`, `r0`, `l0`, `p0`… in order
 */
export interface XrayView extends XrayNode {
    readonly kind: string;
    readonly flow: 'column' | 'row' | 'wrap';
    readonly grow: boolean;
    readonly crumbs: Record<string, XrayCrumb>;
    readonly items: Record<string, XrayItem>;
    readonly hideItems: boolean;
    readonly hideEmpty: boolean;
    readonly hideAdd: boolean;
    readonly chips: Record<string, XrayChip>;
    readonly hideChips: boolean;
}

/** A command list as one short line: `set $.data.x, navigate cart` */
function commandsText(commands: readonly Record<string, unknown>[]): string {
    return commands.map((command) => [command['command'], command['target'] ?? command['path'] ?? command['name']].filter((part) => typeof part === 'string' && part !== '').join(' ')).join(', ') || '—';
}

function boxAt(layout: LayoutBox, path: string): LayoutBox | undefined {
    if (layout.path === path) return layout;
    for (const child of layout.children) if (path === child.path || path.startsWith(`${child.path}.`)) return boxAt(child, path);
    return undefined;
}

/** The containers from the root down to a box, the box last */
function trailTo(layout: LayoutBox, path: string, out: LayoutBox[] = []): LayoutBox[] {
    out.push(layout);
    for (const child of layout.children) if (path === child.path || path.startsWith(`${child.path}.`)) return trailTo(child, path, out);
    return out;
}

interface Seen {
    readonly lines: readonly { readonly text: string; readonly unit: string }[];
    readonly has: boolean;
    readonly could: boolean;
}

/** What a layer shows of a box: its lines, whether it has any, and whether it could */
function seenIn(kind: XrayKind, box: LayoutBox, info: ScreenInfo): Seen {
    if (kind === 'logic') {
        const lines = [
            ...info.handlers.filter((each) => each.node === box.path).map((each) => ({ text: `${each.event} → ${commandsText(each.commands)}`, unit: '' })),
            ...info.pressed.filter((each) => each.node === box.path).map((each) => ({ text: `⚙ ${each.unit.slice(each.unit.indexOf('.') + 1)}`, unit: each.unit }))
        ];
        return { lines, has: lines.length > 0, could: box.events.length > 0 };
    }
    if (kind === 'data') {
        const lines = box.links.map((link) => ({ text: `${link.property} ${link.writes ? '⇄' : '←'} ${link.path}`, unit: '' }));
        return { lines, has: lines.length > 0, could: box.takesData };
    }
    return { lines: [], has: true, could: true };
}

/** Whether a layer shows a box: one with something of the layer or that could have it, or a container holding one */
function keepFor(kind: XrayKind, box: LayoutBox, info: ScreenInfo): boolean {
    if (kind === 'layout') return true;
    const seen = seenIn(kind, box, info);
    if (seen.has || (!box.container && seen.could)) return true;
    return box.container && box.children.some((child) => keepFor(kind, child, info));
}

const keyed = <T>(prefix: string, list: readonly T[]): Record<string, T> => Object.fromEntries(list.map((each, index) => [`${prefix}${index}`, each]));

/**
 * The x-ray of a screen in one layer, its `path` the container it shows. The focus is the container at `focus` while it is one, else the screen's root.
 * A container's own lines show only where it has some; a part with none of the layer says so. In Layout every node is
 * shown and each container has a +; in Data and Logic only what has something of the layer, could have it, or holds one
 */
export function xrayView(info: ScreenInfo, kind: XrayKind, focus: string): XrayView {
    const root = info.layout;
    const found = focus === '' ? undefined : boxAt(root, focus);
    const focused = found !== undefined && found.container ? found : root;
    const node = (box: LayoutBox, ownLines: boolean): XrayNode => {
        const seen = seenIn(kind, box, info);
        const shown = kind !== 'layout' && (ownLines ? seen.has : true);
        const none = kind !== 'layout' && !box.container && !seen.has;
        return {
            path: box.path,
            key: box.key,
            note: box.container ? box.layout ?? 'column' : box.component,
            label: box.container ? `${box.key} · ${box.layout ?? 'column'} ›` : `${box.key} · ${box.component}`,
            container: box.container,
            hideCard: !box.container,
            hidePart: box.container,
            lines: keyed('l', shown ? seen.lines.map((line) => ({ text: line.text, unit: line.unit, hideText: line.unit !== '', hideUnit: line.unit === '' })) : []),
            hideLines: !shown || !seen.has,
            hideNoHandler: !(none && kind === 'logic'),
            hideNoLink: !(none && kind === 'data'),
            dim: none,
            hideRemove: kind !== 'layout' || box === root,
            layout: box.layout ?? 'column',
            accepts: box.accepts ?? null,
            values: { part: box.key }
        };
    };
    const kept = (box: LayoutBox): LayoutBox[] => box.children.filter((child) => keepFor(kind, child, info));
    const items = kept(focused).map((child): XrayItem => {
        const children = child.container ? kept(child).map((each) => node(each, true)) : [];
        return {
            ...node(child, child.container),
            children: keyed('r', children),
            hideChildren: children.length === 0,
            hideAdd: kind !== 'layout' || !child.container
        };
    });
    const trail = trailTo(root, focused.path);
    const flow = focused.layout === 'row' ? 'row' : focused.layout === 'grid' ? 'wrap' : 'column';
    const chips: XrayChip[] = kind === 'data'
        ? info.paths.map((path) => ({ path: path.path, label: `${path.path} ${path.reads && path.writes ? '⇄' : path.writes ? '→' : '←'}`, hidePath: false, hideUnit: true }))
        : kind === 'logic'
            ? info.units.map((unit) => ({ path: `${unit.group}.${unit.name}`, label: `${unit.kind} ${unit.name} · ${unit.runs}`, hidePath: true, hideUnit: false }))
            : [];
    return {
        ...node(focused, true),
        kind,
        flow,
        grow: flow === 'row',
        crumbs: keyed('c', trail.map((box, index) => ({ path: box.path, key: box.key, hideLink: index === trail.length - 1, hideNow: index !== trail.length - 1 }))),
        items: keyed('r', items),
        hideItems: items.length === 0,
        hideEmpty: items.length > 0 || kind === 'layout',
        hideAdd: kind !== 'layout',
        chips: keyed('p', chips),
        hideChips: chips.length === 0
    };
}
