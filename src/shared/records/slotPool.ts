import { isReported, report } from '@punyts/core';
import { RUNTIME_PATHS, applyLinks, disposeLinks, resolveRowLinks, runtimePath, storeLibrary } from '@punyts/stateui-app/core';
import type { Link, Node } from '@punyts/stateui-app/core';
import { isPlaceholderKey } from './placeholder.js';
import type { RecordIndex, RecordStore } from './recordIndex.js';
import type { SlotMeta } from './recordView.js';
import { MAX_SLOTS, poolSize, poolStart, readWindow } from './window.js';

/** What a slot pool is made from */
export interface SlotPoolOptions {
    store: RecordStore;
    /** The state path of the record view node (`$.app.…`); the slots, the window and the aliases derive from it */
    nodePath: string;
    /** The state path of the row template, a node */
    rowPath: string;
    /** The property of the node the slots are aliased at, so the view can repeat over them (`<nodePath>.slots`) */
    viewPath: string;
    /** The property of the node that receives the number of positions (`<nodePath>.count`) */
    countPath: string;
    index: RecordIndex;
    /** The rows drawn above and below the viewport, read when the pool is sized */
    overscan: () => number;
    /** Whether the record with that key is selected; a slot shows it as `slotSelected` */
    isSelected?: (key: string) => boolean;
    /**
     * Whether the records are paged (`total` is set): a position that has no record yet is then shown, as a pending slot
     * (`slotPending`) whose `row` links to the shared empty record, instead of being hidden
     */
    paged?: () => boolean;
    /**
     * What the component around the view knows about the record in a slot (a tree's level, expansion and place among its
     * siblings), asked for each slot a refresh points at a record; the slot shows it as `slotLevel`, `slotExpanded` (1 open,
     * 0 closed, -1 not expandable), `slotSetsize`, `slotPosinset` and `slotLabel`. A slot with no record, or an answer of
     * `undefined`, shows 0, -1, 0, 0 and the empty string
     */
    meta?: (key: string, position: number) => SlotMeta | undefined;
    /**
     * The vertical offset in pixels of the item at a position, for a view whose items differ in height (`recordGrid`); a slot
     * shows it as `slotOffset`, written on every refresh and by `syncOffsets`. Without it `slotOffset` stays 0
     */
    offset?: (position: number) => number;
    /** The category colour of the record with that key, `1` to `8` or empty; a slot shows it as `slotCategory` */
    category?: (key: string) => string;
    /** Called once after a refresh that found the pinned record gone, with the position it had */
    onPinLost?: (position: number) => void;
    /** Called at the end of every refresh, when the slots show their positions */
    onSettled?: () => void;
}

/** The record view's slot nodes; E5.23 writes the window, `invalidate` is for anything that changes what a position shows */
export interface SlotPool {
    /** Shows the records of the current window now, rebuilding the pool when the template changed */
    refresh(): void;
    /** Asks for a `refresh` in a microtask; any number of calls before it runs make one refresh */
    schedule(): void;
    /**
     * Marks every position as possibly changed, so the next refresh asks the index again, and schedules it. `reload`
     * also points each slot again when its record path is unchanged, for records that moved without a store event
     */
    invalidate(reload?: boolean): void;
    /** The number of slots now */
    size(): number;
    /** The state path of slot `i` (`$.runtime.nodes.app.….slots.<i>`) */
    slotPath(i: number): string;
    /**
     * Keeps the slot that shows the record with that key (`undefined` releases it). While the record is out of the window
     * its slot is not recycled, so the element in it keeps focus; the other slots then cover one position fewer. When the
     * record is deleted the pin is released and `onPinLost` is called
     */
    pin(key: string | undefined): void;
    /** The key of the pinned record */
    pinned(): string | undefined;
    /** The record that holds the single tab stop; with none, or when no slot shows it, the first visible position holds it */
    setTab(key: string | undefined): void;
    /** Writes `slotSelected` of every slot again, for a change of the selection */
    syncSelection(): void;
    /** Writes `slotOffset` of every slot that shows a position again, for a change of the offsets the `offset` option answers */
    syncOffsets(): void;
    /** Writes `slotCategory` of every slot again, for a change of the categories the `category` option answers */
    syncCategories(): void;
    /** The index of the slot that shows a position, or `undefined` */
    slotAt(position: number): number | undefined;
    /** The index of the slot that shows the record with that key, or `undefined` */
    slotOfKey(key: string): number | undefined;
    /** The key the slot shows, or `undefined` */
    keyOfSlot(i: number): string | undefined;
    /** The position the slot shows, or `undefined` when it shows none */
    positionOfSlot(i: number): number | undefined;
    /** Removes the listeners and every slot, link and alias the pool made */
    dispose(): void;
}

type Entry = Record<string, unknown>;

interface Slot {
    path: string;
    links: Link[];
    /** The position shown, or -1 for none */
    position: number;
    key: string | undefined;
    /** The record path `row` points at */
    target: string;
    selected: boolean;
    tab: boolean;
    /** Whether the slot shows a position that has no record yet (paged data) */
    pending: boolean;
    /** What was written to `slotOffset` */
    offset: number;
    /** What was written to `slotCategory` */
    category: string;
    /** What was written to `slotLevel`, `slotExpanded`, `slotSetsize`, `slotPosinset` and `slotLabel` */
    shown: ShownMeta;
}

interface ShownMeta {
    level: number;
    expanded: number;
    setsize: number;
    posinset: number;
    label: string;
}

/** A position of the window and the slot that shows it; `key` is the position's key when `read` says it was read */
interface Assigned {
    position: number;
    slot: Slot;
    read: boolean;
    key: string | undefined;
}

const NO_META: ShownMeta = { level: 0, expanded: -1, setsize: 0, posinset: 0, label: '' };

/** The `slotOrder` of a slot that shows no position: after every shown slot */
export const UNSHOWN_ORDER = Number.MAX_SAFE_INTEGER;

/** The category of the record views' reports: the pool's size, its window and the slots a refresh recycled */
const CATEGORY = 'stateui-components.records';

const isEntry = (value: unknown): value is Entry => value !== null && typeof value === 'object' && !Array.isArray(value);

/** The template with the value of every `_` property blanked: equal structures differ only in content, such as a translation */
function structureOf(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(structureOf);
    if (!isEntry(value)) return value;
    const copy: Entry = {};
    for (const [key, item] of Object.entries(value)) copy[key] = key.startsWith('_') ? null : structureOf(item);
    return copy;
}

/** The `_` properties of a tree, in the tree's nesting, for `apply` over the slots that hold the same structure */
function contentOf(value: unknown): Entry {
    const out: Entry = {};
    if (!isEntry(value)) return out;
    for (const [key, item] of Object.entries(value)) {
        if (key.startsWith('_')) {
            out[key] = JSON.parse(JSON.stringify(item)) as unknown;
        } else if (isEntry(item)) {
            const inner = contentOf(item);
            if (Object.keys(inner).length > 0) out[key] = inner;
        }
    }
    return out;
}

/** The store refuses to alias a path that holds data, so a property a link takes the place of is removed from the tree */
export function removeLinked(tree: Entry, nodePath: string, links: readonly Link[]): void {
    for (const link of links) {
        let holder: unknown = tree;
        for (const segment of link.statePath.slice(nodePath.length).split('.').filter(Boolean)) {
            holder = isEntry(holder) ? holder[segment] : undefined;
        }
        if (isEntry(holder)) delete holder[link.key];
    }
}

/**
 * The slot pool of a record view. It builds N slot nodes from the `row` template under the node's runtime branch
 * (`slots.<i>`), N being the visible rows of `window` plus the overscan on both sides (at most `MAX_SLOTS`). A record
 * keeps the slot that already shows it while its position stays in the window, also when N changes (a scroll offset
 * that is not a whole row shows one row more) or the record moves; a position whose record no slot shows takes slot
 * `p % N`, or the next free one. So a window move recycles only the slots whose record left the window, and a focused
 * element in a slot stays with its record.
 *
 * Recycling is one store link: `slots.<i>.row` is re-pointed at the record, and a write of `slots.<i>.slotIndex` gives
 * the position. `slotOrder` is the same position, or `UNSHOWN_ORDER` for a slot that shows none: the views repeat the
 * slots sorted by it, so the document holds the rows in the order shown and the empty slots after them. The template's `$row.x` links are rewritten once per slot to fixed `allowMissing` aliases under
 * `slots.<i>.row.x`, so they follow whatever `row` points at, a missing field reads as `undefined`, and a slot with no
 * record points at the shared empty record. Nothing is created or listened to when the window moves.
 *
 * A change to the template rebuilds the pool, except one that only changes `_` content (a language switch): that is
 * written into the existing slots. Writes to the window, the data and the template are coalesced into one refresh per
 * microtask
 */
export function createSlotPool(options: SlotPoolOptions): SlotPool {
    const { store, nodePath, rowPath, viewPath, countPath, index, overscan, isSelected, paged, meta, offset, category, onPinLost, onSettled } = options;
    const runtime = runtimePath(nodePath);
    const slotsPath = `${runtime}.slots`;
    const windowPath = `${runtime}.window`;
    let slots: Slot[] = [];
    let templateJson = '';
    let templateDirty = true;
    let dirty = true;
    let reload = false;
    let pending = false;
    let disposed = false;
    let shownCount = -1;
    let pinKey: string | undefined;
    let pinPosition = 0;
    let tabKey: string | undefined;

    const slotPath = (i: number): string => `${slotsPath}.${i}`;
    const rowLink = (path: string): string => `${path}.row`;

    /** The store creates no parents, so each missing object between `$.runtime.nodes` and the slots is written first */
    const ensure = (path: string): void => {
        const segments = path.split('.');
        for (let length = 3; length <= segments.length; length++) {
            const prefix = segments.slice(0, length).join('.');
            if (store.get<unknown>(prefix) === undefined) store.set(prefix, {});
        }
    };

    /**
     * The template's own links (to a node or `$.data` outside the row, applied to the template when the app mounted) as
     * links of the slot at `path` to the template's property: a read of the template leaves them out, so without them a
     * slot would never show their value or follow it, and linking through the template keeps any later target
     */
    const fromTemplate = new WeakSet<Link>();
    const templateLinks = (path: string): Link[] => {
        const template = store.resolve(rowPath);
        return store.aliases(template).filter((alias) => alias.startsWith(`${template}.`)).map((alias) => {
            const at = `${path}${alias.slice(template.length)}`;
            const cut = at.lastIndexOf('.');
            const link: Link = { statePath: at.slice(0, cut), key: at.slice(cut + 1), target: alias, allowMissing: true };
            fromTemplate.add(link);
            return link;
        });
    };

    const rewrite = (json: string, path: string): { tree: Entry; links: Link[] } => {
        const rewritten = resolveRowLinks(JSON.parse(json) as Node, rowLink(path), { path, library: storeLibrary(store) });
        const tree = rewritten.tree as unknown as Entry;
        const links = [...rewritten.links, ...templateLinks(path)];
        removeLinked(tree, path, links);
        return { tree, links };
    };

    /** The node of slot `i` as it starts, showing no position, and the links its `$row` fields take */
    const slotTree = (i: number): { path: string; tree: Entry; links: Link[] } => {
        const path = slotPath(i);
        const { tree, links } = rewrite(templateJson, path);
        tree['slotIndex'] = -1;
        tree['slotOrder'] = UNSHOWN_ORDER;
        tree['slotSelected'] = false;
        tree['slotTab'] = false;
        tree['slotPending'] = false;
        tree['slotOffset'] = 0;
        tree['slotCategory'] = '';
        tree['slotLevel'] = NO_META.level;
        tree['slotExpanded'] = NO_META.expanded;
        tree['slotSetsize'] = NO_META.setsize;
        tree['slotPosinset'] = NO_META.posinset;
        tree['slotLabel'] = NO_META.label;
        return { path, tree, links };
    };

    /** Points a slot node already in the store at the empty record and makes its links */
    const linkSlot = (path: string, links: Link[]): Slot => {
        store.link(rowLink(path), RUNTIME_PATHS.empty);
        //a first link notifies no one, and the slot's elements are already drawn: a template link starts at the empty record, so making it re-points it and redraws the property
        for (const link of links) if (fromTemplate.has(link)) store.link(`${link.statePath}.${link.key}`, RUNTIME_PATHS.empty);
        for (const error of applyLinks(store, links)) {
            report.error(error.message, { code: error.code, path });
        }
        return { path, links, position: -1, key: undefined, target: RUNTIME_PATHS.empty, selected: false, tab: false, pending: false, offset: 0, category: '', shown: NO_META };
    };

    const createSlot = (i: number): Slot => {
        const { path, tree, links } = slotTree(i);
        store.set(path, tree);
        return linkSlot(path, links);
    };

    /**
     * Makes the pool `wanted` slots in one write of the slots object. Adding slots one at a time makes the view's repeat
     * reconcile every slot for each one; one replace makes it reconcile once, keeping the element of each slot whose
     * index stays. The slots that were there lose their links first and show their positions again in the refresh
     */
    const rebuildAll = (wanted: number): void => {
        for (const slot of slots) {
            store.unlink(rowLink(slot.path));
            disposeLinks(store, slot.links);
        }
        const made = Array.from({ length: wanted }, (_, i) => slotTree(i));
        const all: Entry = {};
        for (const [i, { tree }] of made.entries()) all[String(i)] = tree;
        store.replace(slotsPath, all);
        slots = made.map(({ path, links }) => linkSlot(path, links));
        dirty = true;
    };

    const destroySlot = (slot: Slot): void => {
        store.unlink(rowLink(slot.path));
        disposeLinks(store, slot.links);
        store.delete(slot.path);
    };

    const destroyAll = (): void => {
        for (const slot of slots) destroySlot(slot);
        slots = [];
    };

    const point = (slot: Slot, target: string): void => {
        if (slot.target === target) return;
        if (!store.link(rowLink(slot.path), target)) {
            store.link(rowLink(slot.path), RUNTIME_PATHS.empty);
            slot.target = RUNTIME_PATHS.empty;
            return;
        }
        slot.target = target;
    };

    const place = (slot: Slot, position: number): void => {
        if (slot.position === position) return;
        slot.position = position;
        store.set(`${slot.path}.slotOrder`, position >= 0 ? position : UNSHOWN_ORDER);
        store.set(`${slot.path}.slotIndex`, position);
    };

    const mark = (slot: Slot): void => {
        const selected = slot.key !== undefined && slot.position >= 0 && isSelected !== undefined && isSelected(slot.key);
        if (slot.selected === selected) return;
        slot.selected = selected;
        store.set(`${slot.path}.slotSelected`, selected);
    };

    const markPending = (slot: Slot, pending: boolean): void => {
        if (slot.pending === pending) return;
        slot.pending = pending;
        store.set(`${slot.path}.slotPending`, pending);
    };

    const markOffset = (slot: Slot): void => {
        if (offset === undefined || slot.position < 0) return;
        const next = offset(slot.position);
        if (slot.offset === next) return;
        slot.offset = next;
        store.set(`${slot.path}.slotOffset`, next);
    };

    const markCategory = (slot: Slot): void => {
        if (category === undefined) return;
        const next = slot.key !== undefined && slot.position >= 0 ? category(slot.key) : '';
        if (slot.category === next) return;
        slot.category = next;
        store.set(`${slot.path}.slotCategory`, next);
    };

    const markMeta = (slot: Slot): void => {
        if (meta === undefined) return;
        const info = slot.key !== undefined && slot.position >= 0 ? meta(slot.key, slot.position) : undefined;
        const next: ShownMeta =
            info === undefined
                ? NO_META
                : {
                      level: info.level,
                      expanded: info.expanded === undefined ? NO_META.expanded : info.expanded ? 1 : 0,
                      setsize: info.setsize ?? NO_META.setsize,
                      posinset: info.posinset ?? NO_META.posinset,
                      label: info.label ?? NO_META.label
                  };
        const fields: [keyof ShownMeta, string][] = [
            ['level', 'slotLevel'],
            ['expanded', 'slotExpanded'],
            ['setsize', 'slotSetsize'],
            ['posinset', 'slotPosinset'],
            ['label', 'slotLabel']
        ];
        for (const [field, name] of fields) {
            if (slot.shown[field] !== next[field]) store.set<unknown>(`${slot.path}.${name}`, next[field]);
        }
        slot.shown = next;
    };

    const markTab = (first: number): void => {
        let stop = tabKey === undefined ? undefined : slots.find((slot) => slot.position >= 0 && slot.key === tabKey);
        stop ??= slots.find((slot) => slot.position === first);
        for (const slot of slots) {
            const tab = slot === stop;
            if (slot.tab === tab) continue;
            slot.tab = tab;
            store.set(`${slot.path}.slotTab`, tab);
        }
    };

    const syncTemplate = (): void => {
        templateDirty = false;
        const template = store.get<unknown>(rowPath);
        const json = isEntry(template) ? JSON.stringify(template) : '';
        if (json === templateJson) return;
        const previous = templateJson;
        templateJson = json;
        if (json === '') {
            destroyAll();
            return;
        }
        const sameStructure =
            previous !== '' && slots.length > 0 && JSON.stringify(structureOf(JSON.parse(previous))) === JSON.stringify(structureOf(JSON.parse(json)));
        if (sameStructure) {
            const content = contentOf(rewrite(json, slotPath(0)).tree);
            for (const slot of slots) store.apply(slot.path, JSON.parse(JSON.stringify(content)) as Entry);
            return;
        }
        if (isReported(CATEGORY)) report(CATEGORY, 'Rebuilt the slots of %s: the row template changed', [nodePath]);
        destroyAll();
        dirty = true;
    };

    /**
     * Which slot of `ring` shows each of the `span` positions from `start`. A slot that shows the record a position
     * holds keeps it, wherever that position falls in the ring, so a resized pool or a moved record does not rebind the
     * slot (and the element in it that has focus) to another record. The other positions take slot `position % span`
     * when it is free, and otherwise the next free slot. Unless every position may have changed (`dirty`), a slot that
     * already shows its position keeps it unread, so only the keys of positions new to the window are read
     */
    const assign = (ring: readonly Slot[], start: number, span: number, total: number): Assigned[] => {
        const end = Math.min(start + span, total);
        const chosen = new Map<number, Slot>();
        const keys = new Map<number, string | undefined>();
        const taken = new Set<Slot>();
        if (!dirty) {
            for (const slot of ring) {
                if (slot.position < start || slot.position >= end || chosen.has(slot.position)) continue;
                chosen.set(slot.position, slot);
                taken.add(slot);
            }
        }
        const byKey = new Map<string, Slot>();
        for (const slot of ring) {
            if (!taken.has(slot) && slot.key !== undefined && slot.position >= 0) byKey.set(slot.key, slot);
        }
        for (let position = start; position < end; position++) {
            if (chosen.has(position)) continue;
            const key = index.keyAt(position);
            keys.set(position, key);
            const slot = key === undefined ? undefined : byKey.get(key);
            if (slot === undefined || taken.has(slot)) continue;
            chosen.set(position, slot);
            taken.add(slot);
        }
        let next = 0;
        const out: Assigned[] = [];
        for (let position = start; position < start + span; position++) {
            let slot = chosen.get(position);
            if (slot === undefined) {
                const preferred = ring[position % span] as Slot;
                if (!taken.has(preferred)) {
                    slot = preferred;
                } else {
                    while (taken.has(ring[next] as Slot)) next++;
                    slot = ring[next] as Slot;
                }
                taken.add(slot);
            }
            out.push(keys.has(position) ? { position, slot, read: true, key: keys.get(position) } : { position, slot, read: false, key: undefined });
        }
        return out;
    };

    const refresh = (): void => {
        if (disposed) return;
        if (templateDirty) syncTemplate();
        const win = readWindow(store.get<unknown>(windowPath));
        const total = index.size();
        //no more slots than positions: an empty list's viewport would otherwise render a pool of hidden rows. A pool is
        //not made smaller for records that left, so a list that filters keeps its slots for the records coming back
        const wanted = templateJson === '' ? 0 : Math.min(poolSize(win.count, overscan(), MAX_SLOTS), Math.max(total, slots.length));
        if (wanted !== slots.length) {
            if (isReported(CATEGORY)) report(CATEGORY, 'Resized the slot pool of %s from %s to %s', [nodePath, slots.length, wanted]);
            ensure(slotsPath);
            //a pool that starts or more than doubles is made in one write; a pinned record keeps its slot, so not then
            if (wanted > slots.length && pinKey === undefined && wanted >= slots.length * 2) {
                rebuildAll(wanted);
            }
            while (slots.length > wanted) destroySlot(slots.pop() as Slot);
            while (slots.length < wanted) slots.push(createSlot(slots.length));
        }
        if (total !== shownCount) {
            shownCount = total;
            store.set(countPath, total);
        }
        const size = slots.length;
        let lost: number | undefined;
        let held: Slot | undefined;
        let ring: Slot[] = slots;
        let span = size;
        let start = poolStart(win.first, total, size, overscan());
        if (pinKey !== undefined) {
            const at = index.positionOf(pinKey);
            if (at === undefined) {
                lost = pinPosition;
                pinKey = undefined;
            } else {
                pinPosition = at;
                const slot = slots.find((candidate) => candidate.key === pinKey);
                if (slot !== undefined && size > 1 && (at < start || at >= start + size)) {
                    held = slot;
                    ring = slots.filter((candidate) => candidate !== slot);
                    span = size - 1;
                    start = poolStart(win.first, total, span, overscan());
                }
            }
        }
        if (held !== undefined && pinKey !== undefined) {
            point(held, index.pathOf(pinKey) ?? RUNTIME_PATHS.empty);
            place(held, pinPosition);
            markPending(held, false);
            mark(held);
            markMeta(held);
            markCategory(held);
        }
        let recycled = 0;
        for (const { position, slot, read, key: readKey } of assign(ring, start, span, total)) {
            if (position >= total) {
                point(slot, RUNTIME_PATHS.empty);
                slot.key = undefined;
                place(slot, -1);
                markPending(slot, false);
                mark(slot);
                markMeta(slot);
                markCategory(slot);
                continue;
            }
            if (!dirty && slot.position === position) continue;
            recycled += 1;
            const key = read ? readKey : index.keyAt(position);
            const target = key === undefined ? undefined : index.pathOf(key);
            slot.key = key;
            if (reload && target !== undefined && slot.target === target) {
                store.link(rowLink(slot.path), RUNTIME_PATHS.empty);
                slot.target = RUNTIME_PATHS.empty;
            }
            point(slot, target ?? RUNTIME_PATHS.empty);
            const pending = target === undefined && (paged?.() === true || (key !== undefined && isPlaceholderKey(key)));
            place(slot, target === undefined && !pending ? -1 : position);
            markPending(slot, pending);
            mark(slot);
            markMeta(slot);
            markCategory(slot);
        }
        for (const slot of slots) markOffset(slot);
        markTab(win.first);
        if (isReported(CATEGORY)) {
            report(CATEGORY, 'Showed %s: window %s+%s of %s, %s slots, %s recycled', [nodePath, win.first, win.count, total, size, recycled]);
        }
        dirty = false;
        reload = false;
        if (lost !== undefined) onPinLost?.(lost);
        onSettled?.();
    };

    const schedule = (): void => {
        if (pending || disposed) return;
        pending = true;
        queueMicrotask(() => {
            pending = false;
            refresh();
        });
    };

    const onWindow = (): void => schedule();
    const onTemplate = (): void => {
        templateDirty = true;
        schedule();
    };
    const windowPaths = [windowPath, `${windowPath}.$all`];
    const templatePaths = [rowPath, `${rowPath}.$all`];

    ensure(slotsPath);
    store.on(windowPaths, onWindow);
    store.on(templatePaths, onTemplate);
    //the controller runs while the node is being rendered, and removing the default of `slots` there would re-render the node, so the pool starts in the next microtask
    queueMicrotask(() => {
        if (disposed) return;
        if (store.get<unknown>(viewPath) !== undefined) store.delete(viewPath);
        store.link(viewPath, slotsPath);
        refresh();
    });

    return {
        refresh,
        schedule,
        invalidate(again = false) {
            dirty = true;
            reload = reload || again;
            schedule();
        },
        size: () => slots.length,
        slotPath,
        pin(key) {
            if (key === pinKey) return;
            pinKey = key;
            if (key !== undefined) {
                pinPosition = index.positionOf(key) ?? pinPosition;
                tabKey = key;
            }
            schedule();
        },
        pinned: () => pinKey,
        setTab(key) {
            if (key === tabKey) return;
            tabKey = key;
            schedule();
        },
        syncSelection() {
            for (const slot of slots) mark(slot);
        },
        syncOffsets() {
            for (const slot of slots) markOffset(slot);
        },
        syncCategories() {
            for (const slot of slots) markCategory(slot);
        },
        slotAt(position) {
            const at = slots.findIndex((slot) => slot.position === position);
            return at < 0 ? undefined : at;
        },
        slotOfKey(key) {
            const at = slots.findIndex((slot) => slot.position >= 0 && slot.key === key);
            return at < 0 ? undefined : at;
        },
        keyOfSlot: (i) => slots[i]?.key,
        positionOfSlot(i) {
            const position = slots[i]?.position;
            return position === undefined || position < 0 ? undefined : position;
        },
        dispose() {
            if (disposed) return;
            disposed = true;
            if (isReported(CATEGORY)) report(CATEGORY, 'Disposed the slot pool of %s: %s slots', [nodePath, slots.length]);
            store.off(windowPaths, onWindow);
            store.off(templatePaths, onTemplate);
            destroyAll();
            store.unlink(viewPath);
            store.delete(slotsPath);
        }
    };
}
