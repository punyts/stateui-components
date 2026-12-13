import type { ControllerContext } from '@punyts/stateui';
import { runtimePath } from '@punyts/stateui-app/core';
import { MAX_COLUMNS, MAX_ROWS, addressOf, areaOf, columnName, parseAddress, parseRange, rangeText, rowKey, rowOfKey } from '../shared/sheet/address.js';
import type { Area, Cell, SelectionKind } from '../shared/sheet/address.js';
import { computeSheet } from '../shared/sheet/calc.js';
import type { CellValue, Computed, SheetCell } from '../shared/sheet/calc.js';
import { displayOf } from '../shared/sheet/display.js';
import { fillLine } from '../shared/sheet/fill.js';
import { moveFormula } from '../shared/sheet/formula.js';
import { reshape } from '../shared/sheet/shape.js';
import { cleanStyle, defaultDecimals, effectiveStyle, patchStyle, patchedKeys } from '../shared/sheet/style.js';
import type { SheetStyle } from '../shared/sheet/style.js';

type Entry = Record<string, unknown>;

interface CommandHost {
    commands?: Record<string, (value?: unknown) => void>;
}

/** The runtime properties other nodes link to by node reference (`#sheet.input`) */
const EXPOSED = ['active', 'range', 'selection', 'editing', 'input', 'style', 'values', 'canUndo', 'canRedo'] as const;
/** How many edits undo can take back */
const HISTORY = 100;
const MAPS = ['cells', 'columns', 'rows'] as const;
const COUNTS = ['columnCount', 'rowCount'] as const;

/** What the history keeps of the sheet's content: its three maps and its size */
interface Content {
    maps: Record<(typeof MAPS)[number], Record<string, unknown>>;
    counts: Record<(typeof COUNTS)[number], unknown>;
}
/** One edit as the entries it changed, before and after; an entry that did not exist is null */
interface Step {
    before: Content;
    after: Content;
}
const MIN_WIDTH = 32;
const MAX_WIDTH = 640;
const MIN_HEIGHT = 20;
const MAX_HEIGHT = 320;
/** How many rows Page Up and Page Down move */
const PAGE = 10;
/** The style the toolbar sees for a key the cell does not set */
const SHOWN_DEFAULTS: Readonly<SheetStyle> = {
    bold: false,
    italic: false,
    underline: false,
    strike: false,
    wrap: false,
    align: '',
    valign: 'middle',
    size: 'md',
    color: 'default',
    fill: 'none',
    format: 'general',
    border: 'none'
};

const isEntry = (value: unknown): value is Entry => value !== null && typeof value === 'object' && !Array.isArray(value);
const plain = <T>(value: T): T => (value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T));
const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));
const same = (a: unknown, b: unknown): boolean => (typeof a === 'object' && a !== null ? JSON.stringify(a) === JSON.stringify(b) : a === b);
const inputText = (value: unknown): string => (typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '');

/**
 * A spreadsheet. Its cells hold inputs (numbers, texts, or `=` and an expression of `@punyts/expression` whose
 * references `A1` and `A1:B3` read cell values) and styles; its columns and rows hold widths, heights and styles. It
 * draws the grid itself, keeps the selection, edits in place and recalculates every formula after a change.
 *
 * It exposes the active cell (`active`), the selection (`range`, `selection`), the active cell's `input` and
 * effective `style`, and every computed value (`values`). A field linked to `#sheet.input` edits the active cell,
 * which takes the text on `enter` or when the selection moves; a write to a key of `#sheet.style` formats the
 * selection, so toolbar controls link straight to it. It reads no layout but its own headers' widths when a resize
 * drag starts
 */
export default function controller({ element, store, basePath }: ControllerContext) {
    const host = element as Element & CommandHost;
    const runtime = runtimePath(basePath);
    const read = (name: string): unknown => store.get<unknown>(`${basePath}.${name}`);
    const segments = runtime.split('.');
    for (let length = 3; length <= segments.length; length++) {
        const prefix = segments.slice(0, length).join('.');
        if (store.get<unknown>(prefix) === undefined) store.set(prefix, {});
    }
    for (const map of ['cells', 'columns', 'rows']) if (!isEntry(read(map))) store.set(`${basePath}.${map}`, {});

    let disposed = false;
    /** True while the controller writes its own runtime state, so its listeners ignore the write */
    let own = false;
    const write = (name: string, value: unknown): void => {
        if (same(store.get<unknown>(`${basePath}.${name}`), value)) return;
        own = true;
        try {
            store.set(`${basePath}.${name}`, value);
        } finally {
            own = false;
        }
    };

    const columnCount = (): number => clamp(Math.trunc(Number(read('columnCount')) || 12), 1, MAX_COLUMNS);
    const rowCount = (): number => clamp(Math.trunc(Number(read('rowCount')) || 50), 1, MAX_ROWS);
    const editable = (): boolean => read('editable') !== false;
    const cells = (): Record<string, Entry> => (isEntry(read('cells')) ? (read('cells') as Record<string, Entry>) : {});
    const entryOf = (map: 'columns' | 'rows', key: string): Entry => {
        const entries = read(map);
        const entry = isEntry(entries) ? entries[key] : undefined;
        return isEntry(entry) ? entry : {};
    };
    const cellOf = (address: string): Entry => {
        const cell = cells()[address];
        return isEntry(cell) ? cell : {};
    };
    const styleAt = (cell: Cell): SheetStyle =>
        effectiveStyle(entryOf('columns', columnName(cell.column))['style'], entryOf('rows', rowKey(cell.row))['style'], cellOf(addressOf(cell))['style']);

    // ---- selection
    let anchor: Cell = { column: 0, row: 0 };
    let focus: Cell = { column: 0, row: 0 };
    let kind: SelectionKind = 'cells';
    const fit = (cell: Cell): Cell => ({ column: clamp(cell.column, 0, columnCount() - 1), row: clamp(cell.row, 0, rowCount() - 1) });
    const area = (): Area => {
        const box = areaOf(anchor, focus);
        if (kind === 'rows' || kind === 'all') {
            box.left = 0;
            box.right = columnCount() - 1;
        }
        if (kind === 'columns' || kind === 'all') {
            box.top = 0;
            box.bottom = rowCount() - 1;
        }
        return box;
    };
    {
        const restored = parseRange(inputText(read('range')), columnCount(), rowCount());
        const active = parseAddress(inputText(read('active')));
        if (restored !== undefined) {
            kind = restored.kind;
            anchor = restored.from;
            focus = restored.to;
        }
        if (active !== undefined && active.column < columnCount() && active.row < rowCount()) {
            if (restored === undefined) anchor = focus = active;
        }
    }

    // ---- input of the active cell
    /** True when `input` was written by another node since the sheet last wrote it: it waits to be entered */
    let dirty = false;
    const activeAddress = (): string => addressOf(anchor);

    const raise = (address: string): void => {
        element.dispatchEvent(new CustomEvent('change', { detail: { address }, bubbles: true, composed: true }));
    };

    // ---- history: each edit made here, as the entries it changed, so undo leaves edits made elsewhere alone
    const undoSteps: Step[] = [];
    const redoSteps: Step[] = [];
    /** The content before the edit under way, taken at its first write; the edit is recorded once its writes are done */
    let pending: Content | undefined;
    /** True while undo or redo writes, so the writes are not recorded as an edit */
    let restoring = false;
    const contentNow = (): Content => ({
        maps: {
            cells: isEntry(read('cells')) ? plain(read('cells') as Entry) : {},
            columns: isEntry(read('columns')) ? plain(read('columns') as Entry) : {},
            rows: isEntry(read('rows')) ? plain(read('rows') as Entry) : {}
        },
        counts: { columnCount: read('columnCount'), rowCount: read('rowCount') }
    });
    const publishHistory = (): void => {
        write('canUndo', undoSteps.length > 0);
        write('canRedo', redoSteps.length > 0);
    };
    const difference = (from: Content, to: Content): Step | undefined => {
        const empty = (): Content => ({ maps: { cells: {}, columns: {}, rows: {} }, counts: { columnCount: undefined, rowCount: undefined } });
        const before = empty();
        const after = empty();
        let changed = false;
        for (const map of MAPS) {
            for (const key of new Set([...Object.keys(from.maps[map]), ...Object.keys(to.maps[map])])) {
                if (same(from.maps[map][key], to.maps[map][key])) continue;
                before.maps[map][key] = from.maps[map][key] ?? null;
                after.maps[map][key] = to.maps[map][key] ?? null;
                changed = true;
            }
        }
        for (const count of COUNTS) {
            if (same(from.counts[count], to.counts[count])) continue;
            before.counts[count] = from.counts[count] ?? null;
            after.counts[count] = to.counts[count] ?? null;
            changed = true;
        }
        return changed ? { before, after } : undefined;
    };
    /** Records the edit under way, if it changed anything */
    const settle = (): void => {
        if (pending === undefined) return;
        const step = difference(pending, contentNow());
        pending = undefined;
        if (step === undefined) return;
        undoSteps.push(step);
        if (undoSteps.length > HISTORY) undoSteps.shift();
        redoSteps.length = 0;
        publishHistory();
    };
    /** Called before every write of content: the first write of an edit takes the content as it was */
    const checkpoint = (): void => {
        if (restoring || pending !== undefined) return;
        pending = contentNow();
        queueMicrotask(settle);
    };
    const apply = (content: Content): void => {
        restoring = true;
        try {
            for (const map of MAPS) {
                for (const [key, value] of Object.entries(content.maps[map])) {
                    if (value === null) store.delete(`${basePath}.${map}.${key}`);
                    else store.set(`${basePath}.${map}.${key}`, plain(value));
                }
            }
            for (const count of COUNTS) {
                const value = content.counts[count];
                if (value === null) store.delete(`${basePath}.${count}`);
                else if (value !== undefined) store.set(`${basePath}.${count}`, value);
            }
        } finally {
            restoring = false;
        }
    };
    /** Takes back the last edit (or puts back the last one taken back); what the cell editor holds is dropped first */
    const travel = (back: boolean): void => {
        if (!editable()) return;
        dirty = false;
        closeEditor(false);
        settle();
        const step = (back ? undoSteps : redoSteps).pop();
        if (step === undefined) return;
        apply(back ? step.before : step.after);
        (back ? redoSteps : undoSteps).push(step);
        publishHistory();
        queueRefresh();
    };

    /** Writes a cell's input; an empty input on a cell with no style removes the cell */
    const writeInput = (address: string, input: string): void => {
        if (!editable()) return;
        const cell = cellOf(address);
        if (inputText(cell['input']) === input) return;
        checkpoint();
        if (input === '' && !isEntry(cell['style'])) store.delete(`${basePath}.cells.${address}`);
        else if (Object.keys(cell).length === 0) store.set(`${basePath}.cells.${address}`, { input });
        else store.set(`${basePath}.cells.${address}.input`, input);
        raise(address);
    };

    const enterDirty = (): void => {
        if (!dirty) return;
        dirty = false;
        writeInput(activeAddress(), inputText(read('input')));
    };

    // ---- the drawn grid
    const root = (): HTMLElement | null => element.shadowRoot?.querySelector<HTMLElement>('.sheet') ?? null;
    let built: { columns: number; rows: number; headers: boolean; root: HTMLElement } | undefined;
    let cellElements: HTMLElement[][] = [];
    let rowElements: HTMLElement[] = [];
    let columnHeads: HTMLElement[] = [];
    let rowHeads: HTMLElement[] = [];
    let painted: string[][] = [];
    let marked: HTMLElement[] = [];
    let editor: HTMLInputElement | undefined;
    let computed: Computed = { values: {}, errors: new Set() };

    const locale = (): string => element.closest('[lang]')?.getAttribute('lang') || document.documentElement.lang || 'en';

    const build = (): boolean => {
        const container = root();
        if (container === null) return false;
        const columns = columnCount();
        const rows = rowCount();
        const headers = read('headers') !== false;
        if (built !== undefined && built.root === container && built.columns === columns && built.rows === rows && built.headers === headers) return true;
        // a rebuild replaces every cell: what the editor holds is entered first
        closeEditor(true);
        editor = undefined;
        const doc = container.ownerDocument;
        const fragment = doc.createDocumentFragment();
        columnHeads = [];
        rowHeads = [];
        if (headers) {
            const head = doc.createElement('div');
            head.className = 'row head';
            head.setAttribute('role', 'row');
            const corner = doc.createElement('div');
            corner.className = 'corner';
            corner.dataset['corner'] = '';
            head.append(corner);
            for (let column = 0; column < columns; column++) {
                const name = columnName(column);
                const cell = doc.createElement('div');
                cell.className = 'colhead';
                cell.setAttribute('role', 'columnheader');
                cell.dataset['column'] = String(column);
                cell.textContent = name;
                const handle = doc.createElement('span');
                handle.className = 'resize';
                handle.dataset['resizeColumn'] = String(column);
                handle.setAttribute('aria-hidden', 'true');
                cell.append(handle);
                head.append(cell);
                columnHeads.push(cell);
            }
            fragment.append(head);
        }
        cellElements = [];
        rowElements = [];
        painted = [];
        for (let row = 0; row < rows; row++) {
            const line = doc.createElement('div');
            line.className = 'row';
            line.setAttribute('role', 'row');
            if (headers) {
                const index = doc.createElement('div');
                index.className = 'rowhead';
                index.setAttribute('role', 'rowheader');
                index.dataset['row'] = String(row);
                index.textContent = String(row + 1);
                const handle = doc.createElement('span');
                handle.className = 'resize';
                handle.dataset['resizeRow'] = String(row);
                handle.setAttribute('aria-hidden', 'true');
                index.append(handle);
                line.append(index);
                rowHeads.push(index);
            }
            const lineCells: HTMLElement[] = [];
            for (let column = 0; column < columns; column++) {
                const cell = doc.createElement('div');
                cell.className = 'cell';
                cell.setAttribute('role', 'gridcell');
                cell.dataset['cell'] = `${column},${row}`;
                line.append(cell);
                lineCells.push(cell);
            }
            cellElements.push(lineCells);
            painted.push(new Array<string>(columns).fill(''));
            rowElements.push(line);
            fragment.append(line);
        }
        container.replaceChildren(fragment);
        container.toggleAttribute('data-headers', headers);
        built = { columns, rows, headers, root: container };
        marked = [];
        return true;
    };

    /** The grid tracks and row heights from the columns' widths and the rows' heights */
    const sizeTracks = (override?: { column?: number; row?: number; size: number }): void => {
        const container = root();
        if (container === null || built === undefined) return;
        const tracks: string[] = built.headers ? ['var(--sheet-index-width)'] : [];
        for (let column = 0; column < built.columns; column++) {
            const width = override?.column === column ? override.size : Number(entryOf('columns', columnName(column))['width']);
            tracks.push(Number.isFinite(width) && width > 0 ? `${clamp(width, MIN_WIDTH, MAX_WIDTH)}px` : 'var(--sheet-column-width)');
        }
        container.style.setProperty('--sheet-columns', tracks.join(' '));
        rowElements.forEach((line, row) => {
            const height = override?.row === row ? override.size : Number(entryOf('rows', rowKey(row))['height']);
            if (Number.isFinite(height) && height > 0) line.style.setProperty('--sheet-row-height', `${clamp(height, MIN_HEIGHT, MAX_HEIGHT)}px`);
            else line.style.removeProperty('--sheet-row-height');
        });
    };

    const autoAlign = (value: CellValue, style: SheetStyle): string => {
        if (style.align !== undefined) return style.align;
        if (typeof value === 'boolean') return 'center';
        if (typeof value === 'number' && style.format !== 'text') return 'end';
        return 'start';
    };

    const ATTRIBUTES = ['bold', 'italic', 'underline', 'strike', 'wrap'] as const;

    const paintCells = (): void => {
        if (built === undefined) return;
        const where = locale();
        const currency = inputText(read('currency')) || 'USD';
        for (let row = 0; row < built.rows; row++) {
            for (let column = 0; column < built.columns; column++) {
                const place = { column, row };
                const address = addressOf(place);
                const value = computed.values[address] ?? null;
                const style = styleAt(place);
                const error = computed.errors.has(address);
                const shown = error ? String(value) : displayOf(value, style, where, currency);
                const signature = `${shown}\u0000${JSON.stringify(style)}\u0000${error ? 1 : 0}\u0000${typeof value}`;
                const rowPainted = painted[row] as string[];
                if (rowPainted[column] === signature) continue;
                const cell = (cellElements[row] as HTMLElement[])[column] as HTMLElement;
                // the cell being edited keeps its editor, focus and caret; it is painted once the editor closes
                if (editor !== undefined && editor.parentElement === cell) continue;
                rowPainted[column] = signature;
                cell.textContent = shown;
                for (const flag of ATTRIBUTES) cell.toggleAttribute(`data-${flag}`, style[flag] === true);
                cell.dataset['align'] = autoAlign(value, style);
                const set = (name: string, item: string | undefined): void => {
                    if (item === undefined) delete cell.dataset[name];
                    else cell.dataset[name] = item;
                };
                set('valign', style.valign);
                set('size', style.size);
                set('color', style.color);
                set('fill', style.fill);
                set('border', style.border);
                cell.toggleAttribute('data-error', error);
            }
        }
    };

    const paintSelection = (): void => {
        if (built === undefined) return;
        for (const item of marked) {
            item.removeAttribute('data-selected');
            item.removeAttribute('data-active');
            item.removeAttribute('aria-selected');
        }
        marked = [];
        const box = area();
        const single = box.top === box.bottom && box.left === box.right;
        for (let row = box.top; row <= Math.min(box.bottom, built.rows - 1); row++) {
            const line = cellElements[row];
            if (line === undefined) continue;
            for (let column = box.left; column <= Math.min(box.right, built.columns - 1); column++) {
                const cell = line[column] as HTMLElement;
                if (!single) cell.setAttribute('data-selected', '');
                cell.setAttribute('aria-selected', 'true');
                marked.push(cell);
            }
        }
        for (let column = box.left; column <= box.right; column++) {
            const head = columnHeads[column];
            if (head === undefined) continue;
            head.setAttribute('data-selected', kind === 'columns' || kind === 'all' ? 'whole' : '');
            marked.push(head);
        }
        for (let row = box.top; row <= box.bottom; row++) {
            const head = rowHeads[row];
            if (head === undefined) continue;
            head.setAttribute('data-selected', kind === 'rows' || kind === 'all' ? 'whole' : '');
            marked.push(head);
        }
        const active = cellElements[anchor.row]?.[anchor.column];
        if (active !== undefined) {
            active.setAttribute('data-active', '');
            active.setAttribute('aria-selected', 'true');
            marked.push(active);
        }
        placeFillHandle(box);
    };

    const reveal = (cell: Cell): void => {
        cellElements[cell.row]?.[cell.column]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    };

    // ---- runtime state
    let shownStyle: SheetStyle = {};
    const publishActive = (): void => {
        const box = area();
        write('active', activeAddress());
        write('range', rangeText(kind, box));
        write('selection', {
            kind,
            from: addressOf({ column: box.left, row: box.top }),
            to: addressOf({ column: box.right, row: box.bottom })
        });
        if (!dirty) write('input', inputText(cellOf(activeAddress())['input']));
        const style = styleAt(anchor);
        shownStyle = { ...SHOWN_DEFAULTS, ...style, decimals: style.decimals ?? defaultDecimals(style.format) };
        write('style', shownStyle);
    };

    const recompute = (): void => {
        const plainCells = plain(cells()) as Record<string, SheetCell>;
        computed = computeSheet(plainCells, columnCount(), rowCount());
        write('values', computed.values);
    };

    let queued = false;
    const refresh = (): void => {
        if (disposed) return;
        if (!build()) {
            // the view is not drawn yet: try once it is
            queueMicrotask(refresh);
            return;
        }
        recompute();
        publishHistory();
        sizeTracks();
        paintCells();
        paintSelection();
        publishActive();
    };
    const queueRefresh = (): void => {
        if (queued) return;
        queued = true;
        queueMicrotask(() => {
            queued = false;
            refresh();
        });
    };

    const select = (next: { kind: SelectionKind; anchor: Cell; focus: Cell }, show = true): void => {
        closeEditor(true);
        enterDirty();
        kind = next.kind;
        anchor = fit(next.anchor);
        focus = fit(next.focus);
        paintSelection();
        publishActive();
        if (show) reveal(kind === 'columns' ? { column: focus.column, row: anchor.row } : kind === 'rows' ? { column: anchor.column, row: focus.row } : focus);
    };

    // ---- editing in place
    const openEditor = (initial?: string): void => {
        if (!editable() || built === undefined) return;
        const cell = cellElements[anchor.row]?.[anchor.column];
        if (cell === undefined) return;
        enterDirty();
        if (editor === undefined) {
            editor = cell.ownerDocument.createElement('input');
            editor.className = 'editor';
            editor.type = 'text';
            editor.setAttribute('aria-label', activeAddress());
            editor.addEventListener('input', () => {
                own = true;
                try {
                    store.set(`${basePath}.input`, editor?.value ?? '');
                } finally {
                    own = false;
                }
            });
        }
        editor.value = initial ?? inputText(cellOf(activeAddress())['input']);
        cell.append(editor);
        write('input', editor.value);
        write('editing', true);
        editor.focus();
        editor.setSelectionRange(editor.value.length, editor.value.length);
    };

    /** Takes the editor away, writing its text to the active cell unless `keep` is false */
    function closeEditor(keep: boolean): void {
        if (editor === undefined || editor.parentElement === null) return;
        const value = editor.value;
        editor.remove();
        write('editing', false);
        if (keep) writeInput(activeAddress(), value);
        else write('input', inputText(cellOf(activeAddress())['input']));
        dirty = false;
        // the cell it covered was left unpainted while it was open
        queueRefresh();
        root()?.focus({ preventScroll: true });
    }

    const step = (columns: number, rows: number, extend: boolean): void => {
        if (extend) {
            const next = fit({ column: focus.column + columns, row: focus.row + rows });
            select({ kind, anchor, focus: next });
            return;
        }
        const next = fit({ column: anchor.column + columns, row: anchor.row + rows });
        select({ kind: 'cells', anchor: next, focus: next });
    };

    // ---- formatting and content commands
    const formatSelection = (patch: Readonly<Record<string, unknown>>): void => {
        if (!editable()) return;
        const keys = patchedKeys(patch);
        if (keys.length === 0) return;
        const current = styleAt(anchor);
        const box = area();
        const dropFromCells = (inside: (cell: Cell) => boolean): void => {
            for (const [address, cell] of Object.entries(cells())) {
                const place = parseAddress(address);
                if (place === undefined || !inside(place) || !isEntry(cell) || !isEntry(cell['style'])) continue;
                const style: Entry = { ...cleanStyle(cell['style']) };
                for (const key of keys) delete style[key];
                setStyle(`${basePath}.cells.${address}`, cell, style);
            }
        };
        if (kind === 'columns' || kind === 'all') {
            for (let column = box.left; column <= box.right; column++) {
                const key = columnName(column);
                const entry = entryOf('columns', key);
                setStyle(`${basePath}.columns.${key}`, entry, patchStyle(cleanStyle(entry['style']), patch, current) as Entry);
            }
            dropFromCells((cell) => cell.column >= box.left && cell.column <= box.right);
            if (kind === 'columns') {
                // a row's style wins over a column's, so where a styled row crosses the columns the cells take the patch
                for (const [key, entry] of Object.entries(isEntry(read('rows')) ? (read('rows') as Record<string, Entry>) : {})) {
                    const row = rowOfKey(key);
                    if (row === undefined || !isEntry(entry) || !isEntry(entry['style'])) continue;
                    if (!keys.some((name) => name in (entry['style'] as Entry))) continue;
                    for (let column = box.left; column <= box.right; column++) {
                        const address = addressOf({ column, row });
                        const cell = cellOf(address);
                        setStyle(`${basePath}.cells.${address}`, cell, patchStyle(cleanStyle(cell['style']), patch, current) as Entry);
                    }
                }
            }
            if (kind === 'all') {
                for (const [key, entry] of Object.entries(isEntry(read('rows')) ? (read('rows') as Record<string, Entry>) : {})) {
                    if (!isEntry(entry) || !isEntry(entry['style'])) continue;
                    const style: Entry = { ...cleanStyle(entry['style']) };
                    for (const name of keys) delete style[name];
                    setStyle(`${basePath}.rows.${key}`, entry, style);
                }
            }
        } else if (kind === 'rows') {
            for (let row = box.top; row <= box.bottom; row++) {
                const key = rowKey(row);
                const entry = entryOf('rows', key);
                setStyle(`${basePath}.rows.${key}`, entry, patchStyle(cleanStyle(entry['style']), patch, current) as Entry);
            }
            dropFromCells((cell) => cell.row >= box.top && cell.row <= box.bottom);
        } else {
            for (let row = box.top; row <= box.bottom; row++) {
                for (let column = box.left; column <= box.right; column++) {
                    const address = addressOf({ column, row });
                    const cell = cellOf(address);
                    setStyle(`${basePath}.cells.${address}`, cell, patchStyle(cleanStyle(cell['style']), patch, current) as Entry);
                }
            }
        }
        queueRefresh();
    };

    /** Writes an entry's style; an entry left empty is removed */
    function setStyle(path: string, entry: Entry, style: Entry): void {
        const empty = Object.keys(style).length === 0;
        if (empty && !isEntry(entry['style'])) return;
        checkpoint();
        const rest = Object.keys(entry).filter((key) => key !== 'style');
        const meaningful = rest.some((key) => !(key === 'input' && entry[key] === ''));
        if (empty && !meaningful) {
            if (Object.keys(entry).length > 0) store.delete(path);
            return;
        }
        if (Object.keys(entry).length === 0) store.set(path, path.includes('.cells.') ? { input: '', style } : { style });
        else if (empty) store.delete(`${path}.style`);
        else store.set(`${path}.style`, style);
    }

    const clearFormat = (): void => {
        if (!editable()) return;
        const box = area();
        if (kind === 'columns' || kind === 'all') {
            for (let column = box.left; column <= box.right; column++) {
                const key = columnName(column);
                setStyle(`${basePath}.columns.${key}`, entryOf('columns', key), {});
            }
        }
        if (kind === 'rows' || kind === 'all') {
            for (let row = box.top; row <= box.bottom; row++) setStyle(`${basePath}.rows.${rowKey(row)}`, entryOf('rows', rowKey(row)), {});
        }
        for (const [address, cell] of Object.entries(cells())) {
            const place = parseAddress(address);
            if (place !== undefined && place.row >= box.top && place.row <= box.bottom && place.column >= box.left && place.column <= box.right && isEntry(cell)) {
                setStyle(`${basePath}.cells.${address}`, cell, {});
            }
        }
        queueRefresh();
    };

    const clearInputs = (): void => {
        if (!editable()) return;
        const box = area();
        for (const [address, cell] of Object.entries(cells())) {
            const place = parseAddress(address);
            if (place === undefined || place.row < box.top || place.row > box.bottom || place.column < box.left || place.column > box.right) continue;
            if (inputText(isEntry(cell) ? cell['input'] : '') !== '') writeInput(address, '');
        }
        dirty = false;
    };

    const change = (axis: 'rows' | 'columns', insert: boolean): void => {
        if (!editable()) return;
        closeEditor(true);
        enterDirty();
        const box = area();
        const at = axis === 'rows' ? box.top : box.left;
        const count = axis === 'rows' ? box.bottom - box.top + 1 : box.right - box.left + 1;
        const limit = axis === 'rows' ? MAX_ROWS : MAX_COLUMNS;
        const countName = axis === 'rows' ? 'rowCount' : 'columnCount';
        const size = axis === 'rows' ? rowCount() : columnCount();
        if (!insert && count >= size) return;
        // a full sheet takes no more: inserting would push cells past its last row or column
        if (insert && size + count > limit) return;
        const content = {
            cells: plain(cells()),
            columns: plain(isEntry(read('columns')) ? (read('columns') as Record<string, Entry>) : {}),
            rows: plain(isEntry(read('rows')) ? (read('rows') as Record<string, Entry>) : {})
        };
        const next = reshape(content, axis, at, insert ? count : -count, insert ? size + count : size);
        checkpoint();
        store.set(`${basePath}.cells`, next.cells);
        store.set(`${basePath}.columns`, next.columns);
        store.set(`${basePath}.rows`, next.rows);
        if (insert) store.set(`${basePath}.${countName}`, size + count);
        queueRefresh();
    };

    // ---- copy and paste: the selection's inputs as tab-separated text. A paste of what this sheet copied also takes
    // the cells' own styles and moves each formula's relative references by the distance pasted
    interface Clip {
        text: string;
        origin: Cell;
        styles: unknown[][];
        /** True for a cut: its formulas are pasted as they were, pointing at the same cells */
        cut: boolean;
    }
    let clip: Clip | undefined;
    const copyArea = (cut: boolean): Clip => {
        const box = area();
        const lastRow = Math.min(box.bottom, maxUsed('row', box));
        const lastColumn = Math.min(box.right, maxUsed('column', box));
        const lines: string[] = [];
        const styles: unknown[][] = [];
        for (let row = box.top; row <= lastRow; row++) {
            const items: string[] = [];
            const line: unknown[] = [];
            for (let column = box.left; column <= lastColumn; column++) {
                const cell = cellOf(addressOf({ column, row }));
                items.push(inputText(cell['input']).replace(/[\t\n\r]/g, ' '));
                line.push(plain(cell['style']));
            }
            lines.push(items.join('\t'));
            styles.push(line);
        }
        return { text: lines.join('\n'), origin: { column: box.left, row: box.top }, styles, cut };
    };
    /** The last row or column holding an input inside the area, so copying whole columns copies only what is used */
    const maxUsed = (axis: 'row' | 'column', box: Area): number => {
        let last = axis === 'row' ? box.top : box.left;
        for (const [address, cell] of Object.entries(cells())) {
            const place = parseAddress(address);
            if (place === undefined || inputText(isEntry(cell) ? cell['input'] : '') === '') continue;
            if (place.row < box.top || place.row > box.bottom || place.column < box.left || place.column > box.right) continue;
            last = Math.max(last, place[axis]);
        }
        return last;
    };
    const paste = (text: string): void => {
        if (!editable()) return;
        // a value typed in a formula bar is entered before the paste, so it cannot write over a pasted cell
        enterDirty();
        const normal = text.replace(/\r\n?/g, '\n').replace(/\n$/, '');
        const copied = clip !== undefined && clip.text === normal ? clip : undefined;
        const lines = normal.split('\n');
        lines.forEach((line, rowOffset) => {
            line.split('\t').forEach((item, columnOffset) => {
                const place = { column: anchor.column + columnOffset, row: anchor.row + rowOffset };
                if (place.column >= columnCount() || place.row >= rowCount()) return;
                const address = addressOf(place);
                if (copied === undefined) {
                    writeInput(address, item);
                    return;
                }
                writeInput(address, copied.cut ? item : moveFormula(item, anchor.column - copied.origin.column, anchor.row - copied.origin.row));
                const style = copied.styles[rowOffset]?.[columnOffset];
                setStyle(`${basePath}.cells.${address}`, cellOf(address), isEntry(style) ? (plain(style) as Entry) : {});
            });
        });
        if (copied !== undefined) queueRefresh();
        const last = fit({ column: anchor.column + Math.max(...lines.map((line) => line.split('\t').length)) - 1, row: anchor.row + lines.length - 1 });
        select({ kind: 'cells', anchor, focus: last }, false);
    };

    // ---- fill: the selection's inputs and cell styles carried over a larger area, formulas moved, numbers continued
    const fillArea = (source: Area, target: Area): void => {
        if (!editable()) return;
        closeEditor(true);
        enterDirty();
        const down = target.top < source.top || target.bottom > source.bottom;
        const start = down ? source.top : source.left;
        const end = down ? source.bottom : source.right;
        for (let line = down ? source.left : source.top; line <= (down ? source.right : source.bottom); line++) {
            const at = (index: number): Cell => (down ? { column: line, row: index } : { column: index, row: line });
            const inputs: string[] = [];
            const styles: unknown[] = [];
            for (let index = start; index <= end; index++) {
                const cell = cellOf(addressOf(at(index)));
                inputs.push(inputText(cell['input']));
                styles.push(plain(cell['style']));
            }
            const positions: number[] = [];
            for (let index = down ? target.top : target.left; index <= (down ? target.bottom : target.right); index++) {
                if (index < start || index > end) positions.push(index - start);
            }
            const filled = fillLine(inputs, positions, (input, distance) => moveFormula(input, down ? 0 : distance, down ? distance : 0));
            positions.forEach((position, index) => {
                const address = addressOf(at(start + position));
                writeInput(address, filled[index] as string);
                const style = styles[((position % inputs.length) + inputs.length) % inputs.length];
                setStyle(`${basePath}.cells.${address}`, cellOf(address), isEntry(style) ? (plain(style) as Entry) : {});
            });
        }
        queueRefresh();
    };
    /** Fills the selection down (or right) from its first row (column); a selection one row high fills from the row above */
    const fillFrom = (direction: 'down' | 'right'): void => {
        const box = area();
        if (direction === 'down') {
            if (box.top === box.bottom && box.top === 0) return;
            const from = box.top === box.bottom ? box.top - 1 : box.top;
            fillArea({ ...box, top: from, bottom: from }, { ...box, top: from });
        } else {
            if (box.left === box.right && box.left === 0) return;
            const from = box.left === box.right ? box.left - 1 : box.left;
            fillArea({ ...box, left: from, right: from }, { ...box, left: from });
        }
    };

    // the fill handle at the selection's corner: a drag past the selection fills along the side it went furthest
    let filling = false;
    let fillTarget: Area | undefined;
    let fillHandle: HTMLElement | undefined;
    let previewed: HTMLElement[] = [];
    const fillTargetFor = (cell: Cell): Area => {
        const box = area();
        const below = cell.row - box.bottom;
        const above = box.top - cell.row;
        const after = cell.column - box.right;
        const before = box.left - cell.column;
        const vertical = Math.max(below, above, 0);
        const horizontal = Math.max(after, before, 0);
        if (vertical === 0 && horizontal === 0) return box;
        if (vertical >= horizontal) return below > 0 ? { ...box, bottom: cell.row } : { ...box, top: cell.row };
        return after > 0 ? { ...box, right: cell.column } : { ...box, left: cell.column };
    };
    const paintFillTarget = (target: Area | undefined): void => {
        for (const item of previewed) item.removeAttribute('data-fill-target');
        previewed = [];
        if (target === undefined) return;
        for (let row = target.top; row <= target.bottom; row++) {
            for (let column = target.left; column <= target.right; column++) {
                const cell = cellElements[row]?.[column];
                if (cell === undefined) continue;
                cell.setAttribute('data-fill-target', '');
                previewed.push(cell);
            }
        }
    };
    const placeFillHandle = (box: Area): void => {
        fillHandle?.remove();
        if (!editable() || kind !== 'cells') return;
        const corner = cellElements[box.bottom]?.[box.right];
        if (corner === undefined) return;
        if (fillHandle === undefined) {
            fillHandle = corner.ownerDocument.createElement('span');
            fillHandle.className = 'handle';
            fillHandle.dataset['fillHandle'] = '';
            fillHandle.setAttribute('aria-hidden', 'true');
        }
        corner.append(fillHandle);
    };
    const endFill = (): void => {
        if (!filling) return;
        filling = false;
        const target = fillTarget;
        fillTarget = undefined;
        paintFillTarget(undefined);
        const box = area();
        if (target === undefined || (target.top === box.top && target.bottom === box.bottom && target.left === box.left && target.right === box.right)) return;
        fillArea(box, target);
        select({ kind: 'cells', anchor: { column: target.left, row: target.top }, focus: { column: target.right, row: target.bottom } }, false);
    };

    // ---- pointer
    let dragging: SelectionKind | undefined;
    const placeOf = (target: EventTarget | null): { kind: SelectionKind | 'corner'; cell: Cell } | undefined => {
        if (!(target instanceof Element)) return undefined;
        const found = target.closest<HTMLElement>('[data-cell], [data-column], [data-row], [data-corner]');
        if (found === null) return undefined;
        if (found.dataset['cell'] !== undefined) {
            const [column, row] = found.dataset['cell'].split(',').map(Number);
            return { kind: 'cells', cell: { column: column as number, row: row as number } };
        }
        if (found.dataset['column'] !== undefined) return { kind: 'columns', cell: { column: Number(found.dataset['column']), row: 0 } };
        if (found.dataset['row'] !== undefined) return { kind: 'rows', cell: { column: 0, row: Number(found.dataset['row']) } };
        return { kind: 'corner', cell: { column: 0, row: 0 } };
    };

    const startResize = (handle: HTMLElement, event: PointerEvent): void => {
        const column = handle.dataset['resizeColumn'];
        const row = handle.dataset['resizeRow'];
        const head = handle.parentElement;
        if (head === null || !editable()) return;
        const box = head.getBoundingClientRect();
        const start = column !== undefined ? box.width : box.height;
        const origin = column !== undefined ? event.clientX : event.clientY;
        const rtl = getComputedStyle(element).direction === 'rtl';
        let size = start;
        handle.setPointerCapture(event.pointerId);
        const move = (next: PointerEvent): void => {
            const delta = column !== undefined ? (next.clientX - origin) * (rtl ? -1 : 1) : next.clientY - origin;
            size = column !== undefined ? clamp(Math.round(start + delta), MIN_WIDTH, MAX_WIDTH) : clamp(Math.round(start + delta), MIN_HEIGHT, MAX_HEIGHT);
            sizeTracks(column !== undefined ? { column: Number(column), size } : { row: Number(row), size });
        };
        const end = (): void => {
            handle.removeEventListener('pointermove', move);
            handle.removeEventListener('pointerup', end);
            handle.removeEventListener('pointercancel', end);
            if (size === start) return;
            checkpoint();
            if (column !== undefined) {
                const key = columnName(Number(column));
                const entry = entryOf('columns', key);
                if (Object.keys(entry).length === 0) store.set(`${basePath}.columns.${key}`, { width: size });
                else store.set(`${basePath}.columns.${key}.width`, size);
            } else {
                const key = rowKey(Number(row));
                const entry = entryOf('rows', key);
                if (Object.keys(entry).length === 0) store.set(`${basePath}.rows.${key}`, { height: size });
                else store.set(`${basePath}.rows.${key}.height`, size);
            }
        };
        handle.addEventListener('pointermove', move);
        handle.addEventListener('pointerup', end);
        handle.addEventListener('pointercancel', end);
    };

    const onPointerUp = (): void => {
        dragging = undefined;
        endFill();
    };
    window.addEventListener('pointerup', onPointerUp);

    const onPointerDown = (event: PointerEvent): void => {
        if (event.button !== 0) return;
        const target = event.target as Element | null;
        if (target === editor) return;
        if (target instanceof HTMLElement && target.dataset['fillHandle'] !== undefined) {
            event.preventDefault();
            closeEditor(true);
            enterDirty();
            filling = true;
            fillTarget = area();
            return;
        }
        if (target instanceof HTMLElement && target.classList.contains('resize')) {
            event.preventDefault();
            startResize(target, event);
            return;
        }
        const place = placeOf(target);
        if (place === undefined) return;
        event.preventDefault();
        root()?.focus({ preventScroll: true });
        if (place.kind === 'corner') {
            select({ kind: 'all', anchor: { column: 0, row: 0 }, focus: { column: columnCount() - 1, row: rowCount() - 1 } }, false);
            return;
        }
        const extend = event.shiftKey && place.kind === kind;
        if (place.kind === 'cells') {
            select({ kind: 'cells', anchor: extend ? anchor : place.cell, focus: place.cell }, false);
        } else if (place.kind === 'columns') {
            const at = { column: place.cell.column, row: 0 };
            select({ kind: 'columns', anchor: extend ? anchor : at, focus: at }, false);
        } else {
            const at = { column: 0, row: place.cell.row };
            select({ kind: 'rows', anchor: extend ? anchor : at, focus: at }, false);
        }
        dragging = place.kind;
    };

    const onPointerOver = (event: PointerEvent): void => {
        if (filling && (event.buttons & 1) !== 0) {
            const place = placeOf(event.target);
            if (place?.kind !== 'cells') return;
            fillTarget = fillTargetFor(place.cell);
            paintFillTarget(fillTarget);
            return;
        }
        if (dragging === undefined || (event.buttons & 1) === 0) return;
        const place = placeOf(event.target);
        if (place === undefined || place.kind !== dragging) return;
        const next = dragging === 'columns' ? { column: place.cell.column, row: 0 } : dragging === 'rows' ? { column: 0, row: place.cell.row } : place.cell;
        if (next.column === focus.column && next.row === focus.row) return;
        select({ kind: dragging, anchor, focus: next }, false);
    };

    const onDoubleClick = (event: MouseEvent): void => {
        const place = placeOf(event.target);
        if (place?.kind === 'cells' && event.target !== editor) openEditor();
    };

    // ---- keys
    const onEditorKey = (event: KeyboardEvent): void => {
        if (event.key === 'Enter') {
            event.preventDefault();
            closeEditor(true);
            step(0, event.shiftKey ? -1 : 1, false);
        } else if (event.key === 'Tab') {
            event.preventDefault();
            closeEditor(true);
            step(event.shiftKey ? -1 : 1, 0, false);
        } else if (event.key === 'Escape') {
            event.preventDefault();
            closeEditor(false);
        }
    };

    const onKeyDown = (event: KeyboardEvent): void => {
        if (editor !== undefined && event.target === editor) {
            onEditorKey(event);
            return;
        }
        const command = event.ctrlKey || event.metaKey;
        const key = event.key;
        const handled = (): void => event.preventDefault();
        if (command) {
            const lower = key.toLowerCase();
            if (lower === 'a') {
                handled();
                select({ kind: 'all', anchor: { column: 0, row: 0 }, focus: { column: columnCount() - 1, row: rowCount() - 1 } }, false);
            } else if (lower === 'z' || lower === 'y') {
                handled();
                travel(lower === 'z' && !event.shiftKey);
            } else if (lower === 'd' || lower === 'r') {
                handled();
                fillFrom(lower === 'd' ? 'down' : 'right');
            } else if (lower === 'b' || lower === 'i' || lower === 'u') {
                handled();
                formatSelection({ [lower === 'b' ? 'bold' : lower === 'i' ? 'italic' : 'underline']: 'toggle' });
            } else if (key === 'Home') {
                handled();
                select({ kind: 'cells', anchor: { column: 0, row: 0 }, focus: { column: 0, row: 0 } });
            }
            return;
        }
        switch (key) {
            case 'ArrowUp':
                handled();
                return step(0, -1, event.shiftKey);
            case 'ArrowDown':
                handled();
                return step(0, 1, event.shiftKey);
            case 'ArrowLeft':
            case 'ArrowRight': {
                handled();
                const rtl = getComputedStyle(element).direction === 'rtl';
                return step((key === 'ArrowRight') !== rtl ? 1 : -1, 0, event.shiftKey);
            }
            case 'Tab':
                handled();
                return step(event.shiftKey ? -1 : 1, 0, false);
            case 'Home':
                handled();
                return step(-anchor.column, 0, false);
            case 'End':
                handled();
                return step(columnCount() - 1 - anchor.column, 0, false);
            case 'PageUp':
                handled();
                return step(0, -PAGE, event.shiftKey);
            case 'PageDown':
                handled();
                return step(0, PAGE, event.shiftKey);
            case 'Enter':
            case 'F2':
                handled();
                return openEditor();
            case 'Delete':
            case 'Backspace':
                handled();
                return clearInputs();
            case 'Escape':
                handled();
                return select({ kind: 'cells', anchor, focus: anchor }, false);
            default:
                if (key.length === 1 && !event.altKey && editable()) {
                    handled();
                    openEditor(key);
                }
        }
    };

    const onCopy = (event: ClipboardEvent): void => {
        if (editor !== undefined && event.target === editor) return;
        event.preventDefault();
        clip = copyArea(false);
        event.clipboardData?.setData('text/plain', clip.text);
    };
    const onCut = (event: ClipboardEvent): void => {
        if (editor !== undefined && event.target === editor) return;
        event.preventDefault();
        clip = copyArea(editable());
        event.clipboardData?.setData('text/plain', clip.text);
        if (!editable()) return;
        clearInputs();
        const box = area();
        for (const [address, cell] of Object.entries(cells())) {
            const place = parseAddress(address);
            if (place === undefined || !isEntry(cell) || place.row < box.top || place.row > box.bottom || place.column < box.left || place.column > box.right) continue;
            setStyle(`${basePath}.cells.${address}`, cell, {});
        }
        queueRefresh();
    };
    const onPaste = (event: ClipboardEvent): void => {
        if (editor !== undefined && event.target === editor) return;
        event.preventDefault();
        paste(event.clipboardData?.getData('text/plain') ?? '');
    };

    // ---- listeners
    const onInput = (): void => {
        if (own) return;
        const now = inputText(read('input'));
        dirty = now !== inputText(cellOf(activeAddress())['input']);
        if (editor !== undefined && editor.parentElement !== null && editor.value !== now) editor.value = now;
    };
    const onStyle = (): void => {
        if (own) return;
        const now = isEntry(read('style')) ? (plain(read('style')) as Entry) : {};
        const patch: Entry = {};
        for (const [key, value] of Object.entries(now)) if (!same((shownStyle as Entry)[key], value)) patch[key] = value;
        if (Object.keys(patch).length === 0) return;
        formatSelection(patch);
        if (!editable()) queueRefresh();
    };
    const content = [`${basePath}.cells`, `${basePath}.cells.$all`, `${basePath}.columns`, `${basePath}.columns.$all`, `${basePath}.rows`, `${basePath}.rows.$all`];
    const shape = [`${basePath}.columnCount`, `${basePath}.rowCount`, `${basePath}.headers`, `${basePath}.currency`];
    store.on(content, queueRefresh);
    store.on(shape, queueRefresh);
    store.on([`${basePath}.input`], onInput);
    store.on([`${basePath}.style`, `${basePath}.style.$all`], onStyle);

    const expose = (): void => {
        for (const name of EXPOSED) store.link(`${runtime}.${name}`, `${basePath}.${name}`);
    };
    expose();
    queueMicrotask(() => {
        if (!disposed) expose();
    });
    refresh();

    host.commands = {
        enter: () => {
            if (editor !== undefined && editor.parentElement !== null) closeEditor(true);
            else {
                dirty = true;
                enterDirty();
            }
        },
        cancel: () => {
            dirty = false;
            closeEditor(false);
            write('input', inputText(cellOf(activeAddress())['input']));
        },
        select: (value) => {
            const range = typeof value === 'string' ? parseRange(value, columnCount(), rowCount()) : undefined;
            if (range !== undefined) select({ kind: range.kind, anchor: range.from, focus: range.to });
        },
        format: (value) => {
            if (isEntry(value)) formatSelection(value);
        },
        clearFormat,
        clear: clearInputs,
        insertRows: () => change('rows', true),
        deleteRows: () => change('rows', false),
        insertColumns: () => change('columns', true),
        deleteColumns: () => change('columns', false),
        undoEdit: () => travel(true),
        redoEdit: () => travel(false),
        fill: (value) => {
            if (value === 'down' || value === 'right') fillFrom(value);
        },
        focus: () => root()?.focus()
    };

    return {
        onPointerDown,
        onPointerOver,
        onDoubleClick,
        onKeyDown,
        onCopy,
        onCut,
        onPaste,
        dispose: () => {
            disposed = true;
            store.off(content, queueRefresh);
            store.off(shape, queueRefresh);
            store.off([`${basePath}.input`], onInput);
            store.off([`${basePath}.style`, `${basePath}.style.$all`], onStyle);
            for (const name of EXPOSED) store.unlink(`${runtime}.${name}`);
            window.removeEventListener('pointerup', onPointerUp);
            delete host.commands;
        }
    };
}
