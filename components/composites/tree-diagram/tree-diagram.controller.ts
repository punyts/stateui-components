import { report } from '@punyts/core';
import { applyLinks, disposeLinks, resolveRowLinks, runtimePath, storeLibrary } from '@punyts/stateui-app/core';
import type { Link, Node } from '@punyts/stateui-app/core';
import type { ControllerContext } from '@punyts/stateui';
import { fitScale, layoutTree, settleRoom } from '@punyts/stateui-2d/diagram/layoutTree.js';
import type { LayoutTreeOptions, RoomHistory, TreeLinkIn, TreeNodeIn } from '@punyts/stateui-2d/diagram/layoutTree.js';
import { removeLinked } from '../shared/records/slotPool.js';
import { themedValue, watchThemed } from '../shared/themed/themed.js';
import { isUnrendered } from '../shared/records/viewport.js';

/** A card as the view draws it, under `cards.<name>`; `node.main` is the card template drawn for its record */
interface Card {
    id: string;
    parent: string | null;
    wrap: boolean;
    /** The record's own place (`xField`, `yField`) and how its edge from the parent is drawn (`edgeField`) */
    given: { x?: number; y?: number };
    edge: string;
    /** The record's own size (`widthField`, `heightField`), the least the card takes; 0 for none */
    w: number;
    h: number;
    /** The store path of the record, which the card's `row` points at */
    record: string;
    level: number;
    x: number;
    y: number;
    side: number;
    placed: boolean;
    selected: boolean;
    tab: boolean;
}

interface Edge {
    from: string;
    to: string;
    kind: string;
    path: string;
    label: string;
    at?: { x: number; y: number };
    edge?: string;
}

/** The gaps of each `spacing`, in pixels: between leaves, between groups, and between a card and its children's column */
const SPACING: Readonly<Record<string, Required<Pick<LayoutTreeOptions, 'rowGap' | 'groupGap' | 'columnGap'>>>> = {
    sm: { rowGap: 6, groupGap: 18, columnGap: 48 },
    md: { rowGap: 10, groupGap: 28, columnGap: 72 },
    lg: { rowGap: 14, groupGap: 36, columnGap: 96 }
};

/** The card drawn when the diagram has no `card` template: the record's `label` above its `note` */
const DEFAULT_CARD: Node = {
    component: 'card',
    padding: 'sm',
    children: {
        label: { component: 'text', textRole: 'label', '<-_text': '$row.label' },
        note: { component: 'text', textRole: 'caption', '<-_text': '$row.note' }
    }
} as unknown as Node;

/** Elements inside a card that act on a press themselves, so a press on them does not select the card */
const CONTROLS = 'button, a[href], input, select, textarea, [role="button"], [role="menuitem"], [contenteditable]';

const SAFE_KEY = /^[A-Za-z_][A-Za-z0-9_]*$/;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

const textOf = (value: unknown): string => (typeof value === 'string' ? value : typeof value === 'number' && Number.isFinite(value) ? String(value) : '');

/**
 * A tree of cards laid out by the component's own function, `layoutTree` (`$.components.treeDiagram.functions.layoutTree`,
 * in `stateui-2d/src/diagram/layoutTree.ts`). Each record of `nodes` (an array, or an object keyed by id) is drawn with the
 * consumer's `card` template (a row template: `$row` is the record), or a label-and-note card without one. The cards
 * live in the runtime map `cards`, each with its template copy at `cards.<name>.node.main` and that copy's `row` linked to
 * the record, so the template's `$row` links and its `on` commands reach the record as a list row's do. The cards are
 * drawn unplaced (hidden), measured, laid out and placed; the edges go to the runtime map `edges` as SVG path data. A
 * record's `wrapField` lets it share a block of leaves (`leafBlock`), its `widthField` and `heightField` give the least
 * size its card takes. `links` are the edges across the tree
 * ({ from, to, kind, label }), drawn faintly and lit when one of their ends is selected, or always (`linksShown`).
 *
 * A press on a card selects it (`selected`, the event `select` with { id, box }), a press on the selected card lets it
 * go ({ id: '' }), as a press between the cards does; a press on a control inside the card (a button, a link, a field)
 * is the card's own. A double press or Enter raises `open` with { id, box }. `box` is the card's place in the diagram
 * ({ x, y, width, height }), for a viewport's `lookAt`. The cards are a tree for the keyboard: one tab stop, the arrows move along the tree, Space selects.
 * The layout runs again when the records, the links, the template or the options change and when a card's size changes;
 * a layout of a new size or a new set of cards raises `layout` with { width, height }. With `fit: "width"` (the default)
 * a diagram wider than the component is drawn scaled down to its width (`scale`, from a `ResizeObserver` on the
 * host); `fit: "none"` keeps it at full size and the component scrolls. `width`, `height` and `box` stay unscaled.
 * The layout's outputs (`width`, `height`, `edges`) are watched: a write over the diagram's node that drops them (an
 * instance laid over the definition after mount) places the cards again.
 * A parent loop leaves its cards out, reported once as `SUI-RUN-BINDING`
 */
export default function controller({ element, store, basePath }: ControllerContext) {
    const runtime = runtimePath(basePath);
    const nodesPath = `${basePath}.nodes`;
    const linksPath = `${basePath}.links`;
    const selectedPath = `${basePath}.selected`;
    const cardPath = `${basePath}.card`;
    const cardsPath = `${runtime}.cards`;
    const edgesPath = `${basePath}.edges`;
    const fieldNames = ['key', 'parentField', 'wrapField', 'xField', 'yField', 'edgeField', 'widthField', 'heightField'] as const;
    const optionPaths = ['twoSided', 'columns', 'spacing', 'leafBlock', 'blockGap', 'linksShown'].map((name) => `${basePath}.${name}`);
    const fitPath = `${basePath}.fit`;
    const scalePath = `${basePath}.scale`;
    const outputPaths = [`${basePath}.width`, `${basePath}.height`, edgesPath];
    let disposed = false;
    let scheduled = false;
    let cards = new Map<string, Card>();
    const links = new Map<string, Link[]>();
    let templateJson = '';
    let edges: Edge[] = [];
    let sizes = new Map<string, { width: number; height: number }>();
    /** The size and card count of the last layout raised */
    let laidOut = '';
    let observer: ResizeObserver | undefined;
    let hostObserver: ResizeObserver | undefined;
    /** The host's content width (0 until it is measured) and the one before, so a scrollbar that comes and goes is ignored */
    const rooms: RoomHistory = { room: 0, before: 0 };
    /** The size of the last layout written, so a write that drops it is seen */
    let written: { width: number; height: number } | undefined;
    let reportedLoop = '';
    let tabId = '';
    const names = new Map<string, string>();

    //the store creates no parents, so each missing object between `$.runtime.nodes` and the diagram's branch is written first
    const segments = runtime.split('.');
    for (let length = 3; length <= segments.length; length++) {
        const prefix = segments.slice(0, length).join('.');
        if (store.get<unknown>(prefix) === undefined) store.set(prefix, {});
    }
    store.set(cardsPath, {});
    // The view reads `cards` through an alias of the runtime map, made before it is drawn: `cards` is not a property,
    // so nothing but an earlier mount's alias stands there
    store.unlink(`${basePath}.cards`);
    store.link(`${basePath}.cards`, cardsPath);

    const text = (name: string, fallback: string): string => {
        const value = store.get<unknown>(`${basePath}.${name}`);
        return typeof value === 'string' && value !== '' ? value : fallback;
    };
    const selected = (): string => textOf(store.get<unknown>(selectedPath));
    /** The runtime key of a card: never integer-like, since `cards` is an ordered map */
    const nameOf = (id: string): string => {
        const known = names.get(id);
        if (known !== undefined) return known;
        const name = SAFE_KEY.test(id) ? `k_${id}` : `u${names.size}`;
        names.set(id, name);
        return name;
    };
    const cardBase = (id: string): string => `${cardsPath}.${nameOf(id)}`;
    const setIfChanged = (path: string, value: unknown): void => {
        if (store.get<unknown>(path) !== value) store.set(path, value);
    };

    /** The cards of the records, in their order; a record without an id is left out */
    const readCards = (): Map<string, Card> => {
        const records = store.get<unknown>(nodesPath);
        const at = store.resolve(nodesPath);
        const key = text('key', 'id');
        const parentField = text('parentField', 'parent');
        const wrapField = text('wrapField', '');
        const [xField, yField, edgeField, widthField, heightField] = (['xField', 'yField', 'edgeField', 'widthField', 'heightField'] as const).map((name) => text(name, ''));
        const number = (record: Record<string, unknown>, field: string): number | undefined => (field !== '' && typeof record[field] === 'number' && Number.isFinite(record[field]) ? (record[field] as number) : undefined);
        const entries: [string, unknown, string][] = Array.isArray(records)
            ? (records as unknown[]).map((record, index) => [textOf(isRecord(record) ? record[key] : undefined), record, `${at}.${index}`])
            : isRecord(records)
              ? Object.entries(records).map(([id, record]) => [id, record, `${at}.${id}`])
              : [];
        const found = new Map<string, Card>();
        const choice = selected();
        for (const [id, record, path] of entries) {
            if (id === '' || found.has(id) || !isRecord(record)) continue;
            const parent = textOf(record[parentField]);
            const x = number(record, xField);
            const y = number(record, yField);
            const given = x !== undefined && y !== undefined ? { x, y } : {};
            found.set(id, { id, parent: parent === '' ? null : parent, wrap: wrapField !== '' && record[wrapField] === true, given, edge: edgeField === '' ? '' : textOf(record[edgeField]), w: number(record, widthField) ?? 0, h: number(record, heightField) ?? 0, record: path, level: 1, x: 0, y: 0, side: 1, placed: false, selected: id === choice, tab: false });
        }
        for (const card of found.values()) {
            let level = 1;
            const seen = new Set([card.id]);
            for (let parent = card.parent; parent !== null && !seen.has(parent); parent = found.get(parent)?.parent ?? null) {
                if (!found.has(parent)) break;
                seen.add(parent);
                level++;
            }
            card.level = level;
        }
        return found;
    };

    const readLinks = (): (TreeLinkIn & { label: string })[] => {
        const value = store.get<unknown>(linksPath);
        if (!Array.isArray(value)) return [];
        return (value as unknown[]).flatMap((link) => {
            if (!isRecord(link) || typeof link['from'] !== 'string' || typeof link['to'] !== 'string') return [];
            return [{ from: link['from'], to: link['to'], ...(typeof link['kind'] === 'string' && { kind: link['kind'] }), label: textOf(link['label']) }];
        });
    };

    const template = (): string => {
        const value = store.get<unknown>(cardPath);
        return JSON.stringify(isRecord(value) && typeof value['component'] === 'string' ? value : DEFAULT_CARD);
    };

    const cardElements = (): HTMLElement[] => Array.from(element.shadowRoot?.querySelectorAll<HTMLElement>('.card') ?? []);
    const cardElement = (id: string): HTMLElement | undefined => cardElements().find((card) => card.dataset['id'] === id);

    /** Takes a card's links away; its entry goes with the map */
    const unlinkCard = (id: string): void => {
        store.unlink(`${cardBase(id)}.node.main.row`);
        disposeLinks(store, links.get(id) ?? []);
        links.delete(id);
    };

    /**
     * Writes the cards in one write of the map, each with its template copy not yet drawn (`ready: false`), then each
     * copy's `row` link to its record and its own links, and only then `ready`, so a copy starts with its data. One write
     * of the map, not one per card: each write to it runs the view's repeat over every card drawn
     */
    const addCards = (next: Map<string, Card>): void => {
        const written: Record<string, unknown> = {};
        const made: [Card, string, Link[]][] = [];
        for (const card of next.values()) {
            const nodePath = `${cardBase(card.id)}.node.main`;
            const rewritten = resolveRowLinks(JSON.parse(templateJson) as Node, `${nodePath}.row`, { path: nodePath, library: storeLibrary(store) });
            const tree = rewritten.tree as unknown as Record<string, unknown>;
            removeLinked(tree, nodePath, rewritten.links);
            const { record: _record, given: _given, edge: _edge, ...shown } = card;
            written[nameOf(card.id)] = { ...shown, ready: false, node: { main: tree } };
            made.push([card, nodePath, rewritten.links]);
        }
        store.set(cardsPath, written);
        for (const [card, nodePath, cardLinks] of made) {
            store.link(`${nodePath}.row`, card.record, { allowMissing: true });
            for (const error of applyLinks(store, cardLinks)) report.error(error.message, { code: error.code, path: basePath });
            links.set(card.id, cardLinks);
        }
        for (const card of next.values()) store.set(`${cardBase(card.id)}.ready`, true);
    };

    /** Writes the cards: every card again when the ids, their order or the template changed, else each changed field */
    const writeCards = (next: Map<string, Card>): void => {
        const json = template();
        const same = json === templateJson && next.size === cards.size && [...next.keys()].every((id, at) => [...cards.keys()][at] === id);
        if (!same) {
            for (const id of cards.keys()) unlinkCard(id);
            templateJson = json;
            addCards(next);
        } else {
            for (const [id, card] of next) {
                const before = cards.get(id) as Card;
                if (before.record !== card.record) store.link(`${cardBase(id)}.node.main.row`, card.record, { allowMissing: true });
                for (const field of ['selected', 'level', 'w', 'h'] as const) setIfChanged(`${cardBase(id)}.${field}`, card[field]);
                Object.assign(card, { x: before.x, y: before.y, side: before.side, placed: before.placed });
            }
        }
        cards = next;
        markTab();
        observe();
    };

    /** One card holds the tab stop: the last one focused, else the selected one, else the first */
    const markTab = (): void => {
        const stop = cards.has(tabId) ? tabId : cards.has(selected()) ? selected() : ([...cards.keys()][0] ?? '');
        for (const [id, card] of cards) {
            card.tab = id === stop;
            setIfChanged(`${cardBase(id)}.tab`, card.tab);
        }
    };

    const isLit = (edge: Edge, choice: string): boolean =>
        edge.kind !== 'tree' && (text('linksShown', 'selected') === 'always' || (choice !== '' && (edge.from === choice || edge.to === choice)));

    /** Measures the drawn cards, lays them out with `layoutTree`, and places them and the edges */
    const place = (): void => {
        // The outputs are rewritten below: until then a write of one does not mean they were dropped
        written = undefined;
        sizes = new Map();
        for (const card of cardElements()) {
            const id = card.dataset['id'];
            // The used size, unscaled and rounded up: `offsetWidth` rounds to the nearest pixel, and a card half a pixel
            // wider than its place makes the diagram overflow
            const style = getComputedStyle(card);
            if (id !== undefined) sizes.set(id, { width: Math.ceil(parseFloat(style.width) || 0), height: Math.ceil(parseFloat(style.height) || 0) });
        }
        const nodes: TreeNodeIn[] = [...cards.values()].map((card) => ({ id: card.id, parent: card.parent, wrap: card.wrap, ...card.given, ...(sizes.get(card.id) ?? { width: 0, height: 0 }) }));
        const spacing = SPACING[text('spacing', 'md')] ?? SPACING['md'];
        const columns = store.get<unknown>(`${basePath}.columns`);
        const leafBlock = store.get<unknown>(`${basePath}.leafBlock`);
        const blockGap = store.get<unknown>(`${basePath}.blockGap`);
        const style = themedValue(element, store, `${basePath}.edgeStyle`, 'edgeStyle') ?? 'curve';
        const bus = style === 'bus';
        const straight = style === 'straight';
        const given = readLinks();
        const layout = layoutTree({
            nodes,
            links: given,
            options: {
                ...spacing,
                twoSided: store.get<unknown>(`${basePath}.twoSided`) === true,
                columns: typeof columns === 'number' ? columns : 0,
                leafBlock: typeof leafBlock === 'number' ? leafBlock : 0,
                blockGap: typeof blockGap === 'number' ? blockGap : 0,
                edgeStyle: bus || straight ? style : 'curve'
            }
        });
        const placed = new Set(layout.nodes.map((node) => node.id));
        const left = [...cards.keys()].filter((id) => !placed.has(id));
        const loop = left.join('\u0000');
        if (loop !== '' && loop !== reportedLoop) {
            report.warning('treeDiagram: some cards are their own ancestors, so they are not shown', { code: 'SUI-RUN-BINDING', path: basePath, count: left.length });
        }
        reportedLoop = loop;
        for (const node of layout.nodes) {
            const card = cards.get(node.id);
            if (card === undefined) continue;
            Object.assign(card, { x: node.x, y: node.y, side: node.side, placed: true });
            const base = cardBase(node.id);
            setIfChanged(`${base}.x`, node.x);
            setIfChanged(`${base}.y`, node.y);
            setIfChanged(`${base}.side`, node.side);
            setIfChanged(`${base}.placed`, true);
        }
        const labels = new Map(given.map((link) => [`${link.from}\u0000${link.to}\u0000${link.kind ?? 'link'}`, link.label]));
        // A card's `edgeField` of 'none' draws no edge from its parent, 'lit' draws it in the selected colour
        edges = layout.edges
            .map((edge) => ({ ...edge, label: labels.get(`${edge.from}\u0000${edge.to}\u0000${edge.kind}`) ?? '', edge: edge.kind === 'tree' ? (cards.get(edge.to)?.edge ?? '') : '' }))
            .filter((edge) => edge.edge !== 'none');
        const choice = selected();
        const map: Record<string, unknown> = {};
        const labelled = new Set<string>();
        edges.forEach((edge, index) => {
            const head = !bus && !straight ? null : edge.kind !== 'tree' ? 'url(#head-link)' : edge.edge === 'lit' ? 'url(#head-lit)' : 'url(#head-tree)';
            // A bus link's label once per place: the links of one source share their trunk
            const place = edge.at === undefined || edge.label === '' ? '' : `${edge.at.x},${edge.at.y},${edge.label}`;
            const shown = place !== '' && !labelled.has(place);
            if (shown) labelled.add(place);
            map[`e${index}`] = { ...edge, head, lit: isLit(edge, choice), shown, x: edge.at?.x ?? 0, y: edge.at?.y ?? 0 };
        });
        store.set(edgesPath, map);
        setIfChanged(`${basePath}.width`, layout.width);
        setIfChanged(`${basePath}.height`, layout.height);
        written = { width: layout.width, height: layout.height };
        rescale();
        // A new size or a new set of cards is a new layout: a viewport around the diagram can fit it now
        const laid = `${layout.width}x${layout.height}x${layout.nodes.length}`;
        if (laid !== laidOut) {
            laidOut = laid;
            element.dispatchEvent(new CustomEvent('layout', { detail: { width: layout.width, height: layout.height }, bubbles: true, composed: true }));
        }
    };

    /** The scale the diagram is drawn at: it fits the host's width unless `fit` is `none` */
    const rescale = (): void => {
        const width = store.get<unknown>(`${basePath}.width`);
        const fitting = text('fit', 'width') !== 'none';
        // A fitting host keeps the room of its scrollbar, so the scrollbar a taller drawing brings does not change the width it fits
        if (fitting) (element as HTMLElement).style.setProperty('scrollbar-gutter', 'stable');
        else (element as HTMLElement).style.removeProperty('scrollbar-gutter');
        setIfChanged(scalePath, !fitting || typeof width !== 'number' ? 1 : fitScale(width, rooms.room));
    };

    /** Places the cards again when a write over the node dropped the layout's outputs, which the view sizes the diagram by */
    const onOutputs = (): void => {
        if (written === undefined || scheduled || disposed) return;
        const edgesNow = store.get<unknown>(edgesPath);
        const intact = store.get<unknown>(`${basePath}.width`) === written.width && store.get<unknown>(`${basePath}.height`) === written.height && isRecord(edgesNow);
        if (!intact) schedule();
    };

    const show = (): void => {
        writeCards(readCards());
        place();
    };
    const refresh = (): void => {
        scheduled = false;
        if (!disposed) show();
    };
    const schedule = (): void => {
        if (scheduled || disposed) return;
        scheduled = true;
        queueMicrotask(refresh);
    };

    /** A card whose size changes (a font that loads, a label that wraps) moves the others */
    const observe = (): void => {
        if (typeof ResizeObserver === 'undefined') return;
        observer?.disconnect();
        observer = new ResizeObserver(() => {
            if (!disposed) place();
        });
        for (const card of cardElements()) observer.observe(card);
    };

    const onSelected = (): void => {
        const choice = selected();
        for (const [id, card] of cards) {
            card.selected = id === choice;
            setIfChanged(`${cardBase(id)}.selected`, card.selected);
        }
        edges.forEach((edge, index) => setIfChanged(`${edgesPath}.e${index}.lit`, isLit(edge, choice)));
        markTab();
    };

    const recordPaths = (): string[] => [nodesPath, `${nodesPath}.$every`, ...fieldNames.map((name) => `${nodesPath}.$every.${text(name, '')}`).filter((path) => !path.endsWith('.'))];
    let watched = recordPaths();
    const onFields = (): void => {
        store.off(watched, schedule);
        watched = recordPaths();
        store.on(watched, schedule);
        schedule();
    };
    const fieldPaths = fieldNames.map((name) => `${basePath}.${name}`);
    const linkPaths = [linksPath, `${linksPath}.$every`];
    store.on(watched, schedule);
    store.on(fieldPaths, onFields);
    store.on(linkPaths, schedule);
    store.on(optionPaths, schedule);
    const stopEdgeStyle = watchThemed(element, store, `${basePath}.edgeStyle`, 'edgeStyle', schedule);
    store.on([cardPath], schedule);
    store.on([selectedPath], onSelected);
    store.on([fitPath, scalePath], rescale);
    store.on(outputPaths, onOutputs);

    /** The host's width, which a diagram that fits is scaled to */
    if (typeof ResizeObserver !== 'undefined') {
        hostObserver = new ResizeObserver((entries) => {
            for (const entry of entries) {
                if (disposed || isUnrendered(entry)) continue;
                settleRoom(rooms, Math.floor(entry.contentRect.width));
                rescale();
            }
        });
        hostObserver.observe(element);
    }

    /** The card's place in the diagram, for a viewport's `lookAt` */
    const boxOf = (id: string): { x: number; y: number; width: number; height: number } => {
        const card = cards.get(id);
        const size = sizes.get(id) ?? { width: 0, height: 0 };
        return { x: card?.x ?? 0, y: card?.y ?? 0, ...size };
    };
    const raise = (name: string, id: string): void => {
        element.dispatchEvent(new CustomEvent(name, { detail: { id, box: boxOf(id) }, bubbles: true, composed: true }));
    };
    /** The card an event passed through, and whether it passed through a control of the card first */
    const cardOf = (event: Event): { id: string; control: boolean } | undefined => {
        let control = false;
        for (const target of event.composedPath()) {
            if (target === element) return undefined;
            if (!(target instanceof HTMLElement)) continue;
            if (target.classList.contains('card') && target.dataset['id'] !== undefined && target.getRootNode() === element.shadowRoot) return { id: target.dataset['id'], control };
            if (target.matches(CONTROLS)) control = true;
        }
        return undefined;
    };
    const toggle = (id: string): void => {
        const next = selected() === id ? '' : id;
        store.set(selectedPath, next);
        raise('select', next);
    };
    const focus = (id: string | undefined): void => {
        if (id === undefined) return;
        tabId = id;
        markTab();
        cardElement(id)?.focus();
    };
    /** The card the arrow key leads to: up and down in the records' order, out to the first child and in to the parent */
    const step = (id: string, key: string): string | undefined => {
        const ids = [...cards.keys()].filter((each) => cards.get(each)?.placed === true);
        const at = ids.indexOf(id);
        const card = cards.get(id) as Card;
        if (key === 'ArrowDown') return ids[at + 1];
        if (key === 'ArrowUp') return ids[at - 1];
        if (key === 'Home') return ids[0];
        if (key === 'End') return ids[ids.length - 1];
        const way = key === 'ArrowRight' ? 1 : -1;
        if (card.parent === null) return ids.find((each) => cards.get(each)?.parent === id && cards.get(each)?.side === way);
        if (card.side === way) return ids.find((each) => cards.get(each)?.parent === id);
        return card.parent;
    };

    schedule();

    return {
        onClick: (event: MouseEvent) => {
            const pressed = cardOf(event);
            if (pressed === undefined) {
                //a press on the diagram between the cards lets the selected card go
                if (selected() !== '' && event.detail <= 1) toggle(selected());
                return;
            }
            if (pressed.control || event.detail > 1) return;
            tabId = pressed.id;
            toggle(pressed.id);
        },
        onDoubleClick: (event: MouseEvent) => {
            const pressed = cardOf(event);
            if (pressed !== undefined && !pressed.control) raise('open', pressed.id);
        },
        onKeyDown: (event: KeyboardEvent) => {
            if (event.altKey || event.ctrlKey || event.metaKey) return;
            const pressed = cardOf(event);
            if (pressed === undefined || pressed.control) return;
            if (event.key === 'Enter') raise('open', pressed.id);
            else if (event.key === ' ') toggle(pressed.id);
            else if (['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) focus(step(pressed.id, event.key));
            else return;
            event.preventDefault();
        },
        dispose: () => {
            disposed = true;
            observer?.disconnect();
            hostObserver?.disconnect();
            store.off(watched, schedule);
            store.off(fieldPaths, onFields);
            store.off(linkPaths, schedule);
            store.off(optionPaths, schedule);
            stopEdgeStyle();
            store.off([cardPath], schedule);
            store.off([selectedPath], onSelected);
            store.off([fitPath, scalePath], rescale);
            store.off(outputPaths, onOutputs);
            for (const id of cards.keys()) unlinkCard(id);
            store.set(cardsPath, {});
            store.unlink(`${basePath}.cards`);
        }
    };
}
