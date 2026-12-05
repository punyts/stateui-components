import type { ControllerContext } from '@punyts/stateui';
import { createPopover } from '../popover/popover.js';
import type { PopoverHandle } from '../popover/popover.js';

/** One item of a strip, by its key, with the width it takes on the line */
export interface ItemWidth {
    readonly key: string;
    readonly width: number;
    /** An item that never moves into the menu, such as a field in a toolbar: its room is taken first */
    readonly fixed?: boolean;
}

/**
 * The keys of the items that move into the "more" menu, in strip order: none when every item fits in `available`;
 * otherwise the room left beside the more button (`moreWidth`) is filled from the start, and every item from the first
 * one that does not fit on goes into the menu. `keep` (the current tab or item) and the fixed items are placed first,
 * so they never move
 */
export function planCollapse(items: readonly ItemWidth[], available: number, gap: number, moreWidth: number, keep?: string): string[] {
    const total = items.reduce((sum, item, index) => sum + item.width + (index > 0 ? gap : 0), 0);
    if (total <= available + 0.5) return [];
    const room = available - moreWidth - gap;
    const shown = new Set<string>();
    let used = 0;
    for (const item of items) {
        if (item.key !== keep && item.fixed !== true) continue;
        used += (shown.size > 0 ? gap : 0) + item.width;
        shown.add(item.key);
    }
    for (const item of items) {
        if (shown.has(item.key)) continue;
        const next = used + (shown.size > 0 ? gap : 0) + item.width;
        if (next > room + 0.5) break;
        shown.add(item.key);
        used = next;
    }
    return items.filter((item) => !shown.has(item.key)).map((item) => item.key);
}

/** The control a menu entry presses for an item: the item itself when it is a button or link, else the first one inside it */
function pressTarget(element: HTMLElement): HTMLElement {
    if (element.matches('button, a[href]')) return element;
    const host = element.localName === 'sui-node' ? (element.firstElementChild as HTMLElement | null) : element;
    if (host === null) return element;
    const inner = host.shadowRoot?.querySelector<HTMLElement>('button, a[href], [role=button], [role=menuitem]');
    return inner ?? host;
}

export interface CollapseOptions {
    readonly context: ControllerContext;
    /** Whether the strip collapses now: its `overflow` is `collapse` and it runs in a row */
    readonly active: () => boolean;
    /** The element whose inner width is the room for the items */
    readonly strip: () => HTMLElement | null;
    /** Every item in strip order, those in the menu included, by key; a fixed one never moves into the menu */
    readonly items: () => { key: string; element: HTMLElement; fixed?: boolean }[];
    /** The key that never moves into the menu (the current tab or item) */
    readonly keep?: () => string | undefined;
    /** The state paths whose change plans the strip again (its children, overflow, orientation) */
    readonly watched: string[];
}

export interface CollapseHandle {
    /** The view's handlers: the more button, its keys, a menu entry and the menu's keys */
    readonly handlers: {
        onMoreToggle: () => void;
        onMoreKeyDown: (event: KeyboardEvent) => void;
        onMoreItem: (event: Event) => void;
        onMoreMenuKeyDown: (event: KeyboardEvent) => void;
    };
    dispose(): void;
}

const ANCHOR = '--more';

/**
 * `overflow: collapse` for a strip of items: the runtime `collapsedKeys` (a list of keys) names the items that do not fit on
 * the line, which the view hides and lists in a menu behind the more button (`.more`, the menu `.more-menu`, its
 * entries `.more-item` with `data-key`). The controller measures, never stateui: on each resize of the host and change
 * of `watched` it shows every item, reads their widths in the next frame and writes `collapsedKeys`, so nothing is painted
 * in between. A menu entry presses the item it stands for, so the item's own press, selection and events run. The
 * runtime `moreOpen` is the menu's state; Escape and an outside press close it, and the arrows, Home and End move
 * through its entries
 */
export function createCollapse(options: CollapseOptions): CollapseHandle {
    const { element, store, basePath } = options.context;
    const collapsedPath = `${basePath}.collapsedKeys`;
    const openPath = `${basePath}.moreOpen`;
    const part = (selector: string): HTMLElement | null => element.shadowRoot?.querySelector<HTMLElement>(selector) ?? null;
    const collapsed = (): string[] => {
        const value = store.get<unknown>(collapsedPath);
        return Array.isArray(value) ? value.filter((key): key is string => typeof key === 'string') : [];
    };
    const write = (keys: string[]): void => {
        const now = collapsed();
        if (now.length === keys.length && now.every((key, index) => key === keys[index])) return;
        store.set(collapsedPath, keys);
    };
    const isOpen = (): boolean => (store.get<unknown>(openPath) as unknown) === true;
    const setOpen = (open: boolean): void => {
        if (isOpen() !== open) store.set(openPath, open);
    };

    let moreWidth = 0;
    const measure = (): void => {
        if (!options.active()) {
            write([]);
            setOpen(false);
            return;
        }
        // every item shows for the measure; stateui writes the DOM at once, and nothing paints before the plan below
        write([]);
        const strip = options.strip();
        if (strip === null) return;
        const style = getComputedStyle(strip);
        const available = strip.clientWidth - (parseFloat(style.paddingInlineStart) || 0) - (parseFloat(style.paddingInlineEnd) || 0);
        if (available <= 0) return;
        const gap = parseFloat(style.columnGap) || 0;
        const widths = options.items().map(({ key, element: item, fixed }) => ({ key, width: item.getBoundingClientRect().width, fixed }));
        const assumed = moreWidth > 0 ? moreWidth : parseFloat(style.blockSize) || 0;
        let keys = planCollapse(widths, available, gap, assumed, options.keep?.());
        write(keys);
        const more = part('.more');
        const drawn = more !== null && keys.length > 0 ? more.getBoundingClientRect().width : 0;
        if (drawn > 0 && Math.abs(drawn - assumed) > 0.5) {
            // the more button is wider than assumed the first time it shows: plan once more with its real width
            moreWidth = drawn;
            keys = planCollapse(widths, available, gap, drawn, options.keep?.());
            write(keys);
        }
        if (keys.length === 0) setOpen(false);
    };

    let frame = 0;
    const schedule = (): void => {
        if (frame !== 0) return;
        // the write of collapsedKeys must not land inside a resize observer callback (a resize loop)
        frame = requestAnimationFrame(() => {
            frame = 0;
            measure();
        });
    };
    let width = -1;
    const observer = new ResizeObserver((entries) => {
        const box = entries[entries.length - 1]?.contentRect;
        if (box === undefined || box.width <= 0 || box.width === width) return;
        width = box.width;
        schedule();
    });
    observer.observe(element);
    store.on(options.watched, schedule);
    schedule();

    let popover: PopoverHandle | undefined;
    let restoreFocus = true;
    let first: 'first' | 'last' = 'first';
    const entries = (): HTMLElement[] =>
        Array.from(element.shadowRoot?.querySelectorAll<HTMLElement>('.more-item') ?? []).filter((entry) => !entry.hidden);
    const popoverOf = (): PopoverHandle | undefined => {
        if (popover) return popover;
        const menu = part('.more-menu');
        const more = part('.more');
        if (!menu || !more) return undefined;
        popover = createPopover({
            element: menu,
            anchor: ANCHOR,
            placement: 'bottomEnd',
            inside: [more],
            onDismiss: (reason) => {
                restoreFocus = reason === 'escape';
                store.set(openPath, false);
            }
        });
        return popover;
    };
    let shown = false;
    const syncOpen = (): void => {
        const open = isOpen();
        if (open === shown) return;
        shown = open;
        if (open) {
            popoverOf()?.open();
            const list = entries();
            (first === 'last' ? list[list.length - 1] : list[0])?.focus();
            first = 'first';
            return;
        }
        popover?.close();
        if (restoreFocus) part('.more')?.focus();
        restoreFocus = true;
    };
    store.on(openPath, syncOpen);

    return {
        handlers: {
            onMoreToggle: () => setOpen(!isOpen()),
            onMoreKeyDown: (event: KeyboardEvent) => {
                if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
                event.preventDefault();
                first = event.key === 'ArrowUp' ? 'last' : 'first';
                setOpen(true);
            },
            onMoreItem: (event: Event) => {
                const key = (event.currentTarget as HTMLElement | null)?.dataset['key'];
                if (key === undefined) return;
                const item = options.items().find((candidate) => candidate.key === key);
                restoreFocus = false;
                setOpen(false);
                if (item !== undefined) pressTarget(item.element).click();
            },
            onMoreMenuKeyDown: (event: KeyboardEvent) => {
                const list = entries();
                if (list.length === 0) return;
                const current = list.findIndex((entry) => element.shadowRoot?.activeElement === entry);
                if (event.key === 'Tab') {
                    // Tab leaves the menu, which closes it without taking the focus back
                    restoreFocus = false;
                    setOpen(false);
                    return;
                }
                const next =
                    event.key === 'ArrowDown' ? (current + 1) % list.length
                    : event.key === 'ArrowUp' ? (current <= 0 ? list.length - 1 : current - 1)
                    : event.key === 'Home' ? 0
                    : event.key === 'End' ? list.length - 1
                    : -1;
                if (next === -1) return;
                event.preventDefault();
                list[next]?.focus();
            }
        },
        dispose: () => {
            observer.disconnect();
            if (frame !== 0) cancelAnimationFrame(frame);
            store.off(options.watched, schedule);
            store.off(openPath, syncOpen);
            popover?.dispose();
        }
    };
}
