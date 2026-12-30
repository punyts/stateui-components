import type { ControllerContext } from '@punyts/stateui';
import { runtimePath } from '@punyts/stateui-app/core';
import { MAX_COLUMNS, MAX_ROWS, addressOf, areaOf, columnName, parseAddress, parseRange, rangeText, rowKey, rowOfKey } from '../shared/sheet/address.js';
import type { Area, Cell, SelectionKind } from '../shared/sheet/address.js';
import { computeWorkbook, matcher } from '../shared/sheet/calc.js';
import type { CellValue, Computed, SheetCell, WorkbookPage } from '../shared/sheet/calc.js';
import { ACCESS_PATH, mayWrite } from '../shared/access.js';
import { VALUE_TESTS, formatOf, formulaChecks, highlightsOf, shiftFormats, shiftRange } from '../shared/sheet/conditional.js';
import type { Highlight } from '../shared/sheet/conditional.js';
import { parseCsv, writeCsv } from '../shared/sheet/csv.js';
import { displayOf } from '../shared/sheet/display.js';
import { fillLine } from '../shared/sheet/fill.js';
import { isFormula, isSheetName, moveFormula, renameSheetReferences, sameSheet, shiftFormula } from '../shared/sheet/formula.js';
import { OFFICE_EPOCH_DAYS, OFFICE_ERRORS, hexOfColor, officeConditionalFormats, officeFormula, officeNumberFormat } from '../shared/sheet/office.js';
import { reshape } from '../shared/sheet/shape.js';
import { firstRecordRow, freeRecordKey, keyChanges, shiftSourceColumns, shownKeys, sourceOf, sourcedInputs, sourcedPlace, valueOfInput } from '../shared/sheet/source.js';
import type { SheetSource } from '../shared/sheet/source.js';
import { BORDER_COMMANDS, BORDER_SIDES, borderWrites } from '../shared/sheet/border.js';
import type { BorderCommand } from '../shared/sheet/border.js';
import { cleanStyle, defaultDecimals, effectiveStyle, patchStyle, patchedKeys } from '../shared/sheet/style.js';
import type { SheetStyle } from '../shared/sheet/style.js';
import { currentRegion, sortOrder } from '../shared/sheet/table.js';
import { cellInputOf, sheetStyleOf } from '../shared/sheet/workbook.js';
import { readSpreadsheet, writeSpreadsheet } from '@punyts/stateui-folio';
import type { FolioSheet, FolioSheetCell, FolioSheetStyle } from '@punyts/stateui-folio';

type Entry = Record<string, unknown>;

interface CommandHost {
    commands?: Record<string, (value?: unknown) => void>;
}

/** The runtime properties other nodes link to by node reference (`#sheet.input`) */
const EXPOSED = ['canEdit', 'viewOnly', 'locked', 'active', 'range', 'selection', 'editing', 'input', 'style', 'values', 'canUndo', 'canRedo', 'filteredRows', 'wholeRows', 'wholeColumns', 'sheetTabs', 'sheetName', 'sheetCount', 'shownSheet', 'singleSheet', 'rangeRecords', 'rangeSeries', 'rangeX'] as const;
/** The start of a sheet's key (`s1`), so no sheet key is integer-like */
const SHEET_KEY_PREFIX = 's';
/** The most rows and columns that may be frozen */
const MAX_FROZEN_ROWS = 20;
const MAX_FROZEN_COLUMNS = 10;
/** The largest file `import` reads */
const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
/** The points of each text size in an exported workbook */
const POINTS: Readonly<Record<string, number>> = { sm: 9, md: 11, lg: 14 };
/** How many edits undo can take back */
const HISTORY = 100;
const MAPS = ['cells', 'columns', 'rows'] as const;

/** What the history keeps of the workbook: every sheet's page by key */
type Content = Record<string, Entry>;
/**
 * What an edit changed on one sheet: the whole page when the sheet came or went (null where it was not), else each
 * property it changed and, in the cells, columns and rows, each entry; a property or entry that was not there is null
 */
type PageChange = { whole: Entry } | { part: Entry } | null;
/** One edit as what it changed on each sheet, before and after */
interface Step {
    before: Record<string, PageChange>;
    after: Record<string, PageChange>;
    /** The record fields the edit wrote, by state path, with their values before and after */
    fields?: { path: string; before: unknown; after: unknown }[];
}
const MIN_WIDTH = 32;
const MAX_WIDTH = 640;
const MIN_HEIGHT = 20;
const MAX_HEIGHT = 320;
/** The number formats of Ctrl+Shift and a key, as in other spreadsheets */
const FORMAT_KEYS: Readonly<Record<string, string>> = { Backquote: 'general', Digit1: 'number', Digit3: 'date', Digit4: 'currency', Digit5: 'percent' };
/** The physical key of a punctuation key, for an event that carries no code */
const KEY_CODES: Readonly<Record<string, string>> = {
    '.': 'Period',
    '>': 'Period',
    ',': 'Comma',
    '<': 'Comma',
    '-': 'Minus',
    '_': 'Minus',
    '`': 'Backquote',
    '~': 'Backquote'
};

/** What Ctrl+Alt+Shift and a key does: a format patch, a border command, or a size of the selection's rows or columns */
type ShiftedKey = { format: Readonly<Record<string, unknown>> } | { border: BorderCommand } | { size: 'rows' | 'columns'; to: number | 'reset' };
const SHIFTED_KEYS: Readonly<Record<string, ShiftedKey>> = {
    KeyL: { format: { align: 'start' } },
    KeyE: { format: { align: 'center' } },
    KeyR: { format: { align: 'end' } },
    KeyT: { format: { valign: 'top' } },
    KeyM: { format: { valign: 'middle' } },
    KeyB: { format: { valign: 'bottom' } },
    KeyC: { format: { color: 'next' } },
    KeyF: { format: { fill: 'next' } },
    KeyS: { format: { size: 'sm' } },
    KeyN: { format: { size: 'md' } },
    KeyG: { format: { size: 'lg' } },
    KeyA: { border: 'all' },
    KeyI: { border: 'inside' },
    Digit7: { border: 'thickOutline' },
    KeyU: { border: 'thickBottom' },
    ArrowUp: { border: 'top' },
    ArrowDown: { border: 'bottom' },
    ArrowLeft: { border: 'left' },
    ArrowRight: { border: 'right' },
    Digit1: { size: 'rows', to: 24 },
    Digit2: { size: 'rows', to: 36 },
    Digit3: { size: 'rows', to: 56 },
    Digit9: { size: 'rows', to: 'reset' },
    Digit4: { size: 'columns', to: 64 },
    Digit5: { size: 'columns', to: 120 },
    Digit6: { size: 'columns', to: 200 },
    Digit0: { size: 'columns', to: 'reset' }
};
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
    format: 'general'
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
    // ---- the workbook: its sheets by key, in tab order, each a page of cells, columns, rows, counts, frozen panes and a
    // filter; the active sheet is the page every read and write below goes to
    const sheets = (): Record<string, Entry> => {
        const value = read('sheets');
        const result: Record<string, Entry> = {};
        if (isEntry(value)) for (const [key, sheet] of Object.entries(value)) if (isEntry(sheet)) result[key] = sheet;
        return result;
    };
    const nameOf = (key: string): string => inputText(sheets()[key]?.['name']) || key;
    /** While set, the sheet the page reads go to instead of the active one: the export reads each sheet in turn */
    let reading: string | undefined;
    const activeKey = (): string => {
        const all = sheets();
        if (reading !== undefined && reading in all) return reading;
        const chosen = inputText(read('activeSheet'));
        return chosen in all ? chosen : (Object.keys(all)[0] ?? SHEET_KEY_PREFIX + '1');
    };
    const pagePath = (key = activeKey()): string => `${basePath}.sheets.${key}`;
    const page = (name: string): unknown => store.get<unknown>(`${pagePath()}.${name}`);
    /** A new sheet's key: `s` and the lowest number no sheet has */
    const freeKey = (): string => {
        const all = sheets();
        let number = 1;
        while (`${SHEET_KEY_PREFIX}${number}` in all) number += 1;
        return `${SHEET_KEY_PREFIX}${number}`;
    };
    /** A new sheet's name: the sheet word and the lowest number no sheet's name has */
    const freeName = (): string => {
        const word = inputText(read('_sheetName')) || 'Sheet';
        const taken = new Set(Object.keys(sheets()).map((key) => nameOf(key).toLowerCase()));
        let number = 1;
        while (taken.has(`${word}${number}`.toLowerCase())) number += 1;
        return `${word}${number}`;
    };
    if (Object.keys(sheets()).length === 0) store.set(`${basePath}.sheets`, { [`${SHEET_KEY_PREFIX}1`]: { name: freeName() } });
    for (const map of MAPS) if (!isEntry(page(map))) store.set(`${pagePath()}.${map}`, {});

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

    const columnCount = (): number => clamp(Math.trunc(Number(page('columnCount')) || 12), 1, MAX_COLUMNS);
    const rowCount = (): number => rowsAt(activeKey());
    /** True when the person may write the path, links followed (`$.runtime.access`; the authority still checks) */
    const writable = (path: string): boolean => mayWrite(store.get<unknown>(ACCESS_PATH), store.resolve(path));
    /** The person may write the workbook, whether or not this sheet takes edits (a viewer's Edit link) */
    const mayEditBook = (): boolean => writable(`${basePath}.sheets`);
    /** The sheet takes edits: its `editable` is not false and the person may write its workbook */
    const editable = (): boolean => read('editable') !== false && mayEditBook();
    /** The shown sheet's protected ranges by key: `{ range }` each */
    const protections = (): Record<string, unknown> => (isEntry(page('protectedRanges')) ? (plain(page('protectedRanges')) as Record<string, unknown>) : {});
    /** The person may protect and unprotect ranges of the shown sheet; a protected cell takes no edit even from them until unprotected */
    const mayProtect = (): boolean => editable() && writable(`${pagePath()}.protectedRanges`);
    const protectedAreas = (): Area[] =>
        Object.values(protections()).flatMap((entry) => {
            const range = isEntry(entry) ? parseRange(inputText(entry['range']), columnCount(), rowCount()) : undefined;
            return range === undefined ? [] : [areaOf(range.from, range.to)];
        });
    const overlaps = (a: Area, b: Area): boolean => a.left <= b.right && a.right >= b.left && a.top <= b.bottom && a.bottom >= b.top;
    /**
     * True when the cell at an address of the shown sheet takes no edit: the sheet takes none, a protected range holds it,
     * or on a sourced page the person may not write the record field it shows
     */
    const locker = (): ((address: string) => boolean) => {
        if (!editable()) return () => true;
        const areas = protectedAreas();
        const source = sourceAt();
        const keys = source === undefined ? [] : overlayFor(activeKey()).keys;
        const fresh = source === undefined ? '' : freeRecordKey(recordsOf(source) ?? {});
        return (address) => {
            const place = parseAddress(address);
            if (place === undefined) return false;
            const box = { left: place.column, right: place.column, top: place.row, bottom: place.row };
            if (areas.some((over) => overlaps(over, box))) return true;
            if (source === undefined) return false;
            const spot = sourcedPlace(source, keys, place.column, place.row);
            if (spot === undefined || spot.kind === 'header') return false;
            const base = `${basePath}.sources.${source.records}`;
            return !writable(spot.kind === 'field' ? `${base}.${spot.key}.${spot.field}` : `${base}.${fresh}.${spot.field}`);
        };
    };
    const lockedAt = (address: string): boolean => locker()(address);
    /** True when any cell of the area is in a protected range */
    const protectedIn = (box: Area): boolean => protectedAreas().some((over) => overlaps(over, box));
    const cells = (): Record<string, Entry> => (isEntry(page('cells')) ? (page('cells') as Record<string, Entry>) : {});
    /** The shown sheet's conditional formats by key, in priority order */
    const formats = (): Record<string, unknown> => (isEntry(page('conditionalFormats')) ? (plain(page('conditionalFormats')) as Record<string, unknown>) : {});
    const entryOf = (map: 'columns' | 'rows', key: string): Entry => {
        const entries = page(map);
        const entry = isEntry(entries) ? entries[key] : undefined;
        return isEntry(entry) ? entry : {};
    };
    // ---- a page over a dataset: its rows are the records of one of the sheet's sources, its columns their fields
    /** The page's source, when its rows are a dataset's records */
    const sourceAt = (key = activeKey()): SheetSource | undefined => sourceOf(store.get<unknown>(`${pagePath(key)}.source`));
    /** The records of a source by key, or undefined while its dataset has not arrived */
    const recordsOf = (source: SheetSource): Record<string, unknown> | undefined => {
        const records = read(`sources.${source.records}`);
        return isEntry(records) ? records : undefined;
    };
    /** Each sourced page's record keys in row order and the inputs its records show, until the records or the page change */
    const overlays = new Map<string, { keys: string[]; inputs: Record<string, string> }>();
    const forget = (): void => overlays.clear();
    const overlayFor = (key: string): { keys: string[]; inputs: Record<string, string> } => {
        const known = overlays.get(key);
        if (known !== undefined) return known;
        const source = sourceAt(key);
        const records = source === undefined ? undefined : recordsOf(source);
        let made = { keys: [] as string[], inputs: {} as Record<string, string> };
        if (source !== undefined && records !== undefined) {
            const keys = shownKeys(plain(store.get<unknown>(`${pagePath(key)}.recordKeys`)), records);
            made = { keys, inputs: sourcedInputs(source, records, keys) };
        }
        overlays.set(key, made);
        return made;
    };
    /** A page's rows: its rowCount, and always room for its records and one row below them */
    const rowsAt = (key: string): number => {
        const stored = clamp(Math.trunc(Number(store.get<unknown>(`${pagePath(key)}.rowCount`))) || 50, 1, MAX_ROWS);
        const source = sourceAt(key);
        return source === undefined ? stored : clamp(Math.max(stored, firstRecordRow(source) + overlayFor(key).keys.length + 1), 1, MAX_ROWS);
    };
    /** A page's cells as it shows them: a sourced page's record fields as the inputs of their cells */
    const cellsAt = (key: string): Record<string, Entry> => {
        const raw = store.get<unknown>(`${pagePath(key)}.cells`);
        const inputs = overlayFor(key).inputs;
        if (Object.keys(inputs).length === 0) return isEntry(raw) ? (raw as Record<string, Entry>) : {};
        const merged = isEntry(raw) ? (plain(raw) as Record<string, Entry>) : {};
        for (const [address, input] of Object.entries(inputs)) merged[address] = { ...(isEntry(merged[address]) ? merged[address] : {}), input };
        return merged;
    };
    const shownCells = (): Record<string, Entry> => cellsAt(activeKey());
    const cellOf = (address: string): Entry => {
        const cell = cells()[address];
        const own = isEntry(cell) ? cell : {};
        const sourced = overlayFor(activeKey()).inputs[address];
        return sourced === undefined ? own : { ...own, input: sourced };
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
    /** The record fields the edit under way wrote, with each one's value before its first write */
    const pendingFields = new Map<string, unknown>();
    /** True while undo or redo writes, so the writes are not recorded as an edit */
    let restoring = false;
    const contentNow = (): Content => plain(sheets());
    const publishHistory = (): void => {
        write('canUndo', undoSteps.length > 0);
        write('canRedo', redoSteps.length > 0);
    };
    const difference = (from: Content, to: Content): Step | undefined => {
        const before: Record<string, PageChange> = {};
        const after: Record<string, PageChange> = {};
        for (const key of new Set([...Object.keys(from), ...Object.keys(to)])) {
            const was = from[key];
            const now = to[key];
            if (same(was, now)) continue;
            if (was === undefined || now === undefined) {
                before[key] = was === undefined ? null : { whole: was };
                after[key] = now === undefined ? null : { whole: now };
                continue;
            }
            const partBefore: Entry = {};
            const partAfter: Entry = {};
            for (const field of new Set([...Object.keys(was), ...Object.keys(now)])) {
                if ((MAPS as readonly string[]).includes(field) && isEntry(was[field] ?? {}) && isEntry(now[field] ?? {})) {
                    const mapBefore: Entry = {};
                    const mapAfter: Entry = {};
                    const oldMap = (was[field] ?? {}) as Entry;
                    const newMap = (now[field] ?? {}) as Entry;
                    for (const entry of new Set([...Object.keys(oldMap), ...Object.keys(newMap)])) {
                        if (same(oldMap[entry], newMap[entry])) continue;
                        mapBefore[entry] = oldMap[entry] ?? null;
                        mapAfter[entry] = newMap[entry] ?? null;
                    }
                    if (Object.keys(mapAfter).length > 0) {
                        partBefore[field] = { map: mapBefore };
                        partAfter[field] = { map: mapAfter };
                    }
                } else if (!same(was[field], now[field])) {
                    partBefore[field] = { value: was[field] ?? null };
                    partAfter[field] = { value: now[field] ?? null };
                }
            }
            before[key] = { part: partBefore };
            after[key] = { part: partAfter };
        }
        return Object.keys(after).length > 0 ? { before, after } : undefined;
    };
    /** Records the edit under way, if it changed anything */
    const settle = (): void => {
        if (pending === undefined) return;
        const changed = difference(pending, contentNow());
        pending = undefined;
        const fields = [...pendingFields].map(([path, before]) => ({ path, before, after: plain(store.get<unknown>(path)) })).filter((field) => !same(field.before, field.after));
        pendingFields.clear();
        if (changed === undefined && fields.length === 0) return;
        const step: Step = { ...(changed ?? { before: {}, after: {} }), ...(fields.length > 0 && { fields }) };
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
    /** Writes what a step changed back; the sheet shown becomes the first one it changed that is still there */
    const apply = (changes: Record<string, PageChange>): void => {
        restoring = true;
        try {
            for (const [key, change] of Object.entries(changes)) {
                if (change === null) store.delete(pagePath(key));
                else if ('whole' in change) store.set(pagePath(key), plain(change.whole));
                else {
                    for (const [field, value] of Object.entries(change.part)) {
                        const changed = value as { map?: Entry; value?: unknown };
                        if (changed.map !== undefined) {
                            if (!isEntry(store.get<unknown>(`${pagePath(key)}.${field}`))) store.set(`${pagePath(key)}.${field}`, {});
                            for (const [entry, entryValue] of Object.entries(changed.map)) {
                                if (entryValue === null) store.delete(`${pagePath(key)}.${field}.${entry}`);
                                else store.set(`${pagePath(key)}.${field}.${entry}`, plain(entryValue));
                            }
                        } else if (changed.value === null) store.delete(`${pagePath(key)}.${field}`);
                        else store.set(`${pagePath(key)}.${field}`, plain(changed.value));
                    }
                }
            }
            const shown = Object.keys(changes).find((key) => changes[key] !== null && key in sheets());
            if (shown !== undefined && shown !== activeKey()) showSheet(shown);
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
        if (step.fields !== undefined) {
            restoring = true;
            try {
                for (const field of back ? [...step.fields].reverse() : step.fields) {
                    const value = back ? field.before : field.after;
                    if (value === undefined) store.delete(field.path);
                    else store.set(field.path, plain(value) as never);
                }
            } finally {
                restoring = false;
            }
        }
        forget();
        for (const key of Object.keys(sheets())) reconcile(key);
        (back ? redoSteps : undoSteps).push(step);
        publishHistory();
        queueRefresh();
    };

    /** Writes a cell's input; an empty input on a cell with no style removes the cell */
    const writeInput = (address: string, input: string): void => {
        if (lockedAt(address)) return;
        const source = sourceAt();
        const place = source === undefined ? undefined : parseAddress(address);
        const spot = source === undefined || place === undefined ? undefined : sourcedPlace(source, overlayFor(activeKey()).keys, place.column, place.row);
        if (source !== undefined && spot !== undefined) {
            writeField(source, spot, input, address);
            return;
        }
        const cell = cellOf(address);
        if (inputText(cell['input']) === input) return;
        checkpoint();
        if (input === '' && !isEntry(cell['style'])) store.delete(`${pagePath()}.cells.${address}`);
        else if (Object.keys(cell).length === 0) store.set(`${pagePath()}.cells.${address}`, { input });
        else store.set(`${pagePath()}.cells.${address}.input`, input);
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
        stuck = [];
        stuckFor = '';
        return true;
    };

    const frozenRows = (): number => clamp(Math.trunc(Number(page('frozenRows')) || 0), 0, Math.min(MAX_FROZEN_ROWS, rowCount() - 1));
    const frozenColumns = (): number => clamp(Math.trunc(Number(page('frozenColumns')) || 0), 0, Math.min(MAX_FROZEN_COLUMNS, columnCount() - 1));
    /** The elements made sticky for the frozen rows and columns, and what they were made sticky for */
    let stuck: HTMLElement[] = [];
    let stuckFor = '';

    /** The grid tracks and row heights from the columns' widths and the rows' heights, and the frozen rows' and columns' places */
    const sizeTracks = (override?: { column?: number; row?: number; size: number }): void => {
        const container = root();
        if (container === null || built === undefined) return;
        const tracks: string[] = built.headers ? ['var(--sheet-index-width)'] : [];
        for (let column = 0; column < built.columns; column++) {
            const width = override?.column === column ? override.size : Number(entryOf('columns', columnName(column))['width']);
            tracks.push(Number.isFinite(width) && width > 0 ? `${clamp(width, MIN_WIDTH, MAX_WIDTH)}px` : 'var(--sheet-column-width)');
        }
        container.style.setProperty('--sheet-columns', tracks.join(' '));
        const heights: string[] = [];
        rowElements.forEach((line, row) => {
            const height = override?.row === row ? override.size : Number(entryOf('rows', rowKey(row))['height']);
            const fixed = Number.isFinite(height) && height > 0;
            if (fixed) line.style.setProperty('--sheet-row-height', `${clamp(height, MIN_HEIGHT, MAX_HEIGHT)}px`);
            else line.style.removeProperty('--sheet-row-height');
            if (row < MAX_FROZEN_ROWS) heights.push(fixed ? `${clamp(height, MIN_HEIGHT, MAX_HEIGHT)}px` : 'var(--sheet-row-default)');
        });
        freeze(container, tracks.slice(built.headers ? 1 : 0), heights);
    };

    /**
     * Makes the frozen rows and columns sticky: each frozen row sticks below the header and the frozen rows above it,
     * each frozen column's cells after the row numbers and the frozen columns before it, both as sums of the tracks
     */
    const freeze = (container: HTMLElement, widths: string[], heights: string[]): void => {
        if (built === undefined) return;
        const rows = frozenRows();
        const columns = frozenColumns();
        const signature = JSON.stringify([rows, columns, widths.slice(0, columns), heights.slice(0, rows), built.headers, rowElements.length]);
        if (signature === stuckFor) return;
        stuckFor = signature;
        for (const item of stuck) {
            item.removeAttribute('data-frozen');
            item.removeAttribute('data-frozen-edge');
            item.style.removeProperty('--sheet-frozen-top');
            item.style.removeProperty('--sheet-frozen-start');
        }
        stuck = [];
        const sum = (start: string, parts: string[]): string => `calc(${[start, ...parts].join(' + ')})`;
        const top = built.headers ? 'var(--sheet-row-default)' : '0px';
        const start = built.headers ? 'var(--sheet-index-width)' : '0px';
        for (let row = 0; row < rows; row++) {
            const line = rowElements[row] as HTMLElement;
            line.setAttribute('data-frozen', '');
            line.toggleAttribute('data-frozen-edge', row === rows - 1);
            line.style.setProperty('--sheet-frozen-top', sum(top, heights.slice(0, row)));
            stuck.push(line);
        }
        for (let column = 0; column < columns; column++) {
            const offset = sum(start, widths.slice(0, column));
            const edge = column === columns - 1;
            for (const item of [columnHeads[column], ...cellElements.map((line) => line[column])]) {
                if (item === undefined) continue;
                item.setAttribute('data-frozen', '');
                item.toggleAttribute('data-frozen-edge', edge);
                item.style.setProperty('--sheet-frozen-start', offset);
                stuck.push(item);
            }
        }
        if (rows > 0) container.style.setProperty('--sheet-frozen-block', sum(top, heights.slice(0, rows)));
        else container.style.removeProperty('--sheet-frozen-block');
        if (columns > 0) container.style.setProperty('--sheet-frozen-inline', sum(start, widths.slice(0, columns)));
        else container.style.removeProperty('--sheet-frozen-inline');
    };

    // ---- filter: rows of the filter's range, below its header row, whose values fail a column's criterion are hidden
    interface Filter {
        area: Area;
        criteria: Record<string, string>;
    }
    const filterOf = (): Filter | undefined => {
        const value = page('filter');
        if (!isEntry(value)) return undefined;
        const range = parseRange(inputText(value['range']), columnCount(), rowCount());
        if (range === undefined || range.kind !== 'cells') return undefined;
        const criteria: Record<string, string> = {};
        if (isEntry(value['criteria'])) {
            for (const [column, criterion] of Object.entries(value['criteria'])) if (typeof criterion === 'string' && criterion !== '') criteria[column] = criterion;
        }
        return { area: areaOf(range.from, range.to), criteria };
    };
    let hiddenRows = new Set<number>();
    const filterRows = (): void => {
        const filter = filterOf();
        const hidden = new Set<number>();
        if (filter !== undefined) {
            const tests = Object.entries(filter.criteria)
                .map(([letters, criterion]) => ({ column: parseAddress(`${letters}1`)?.column, test: matcher(criterion) }))
                .filter((item): item is { column: number; test: (value: unknown) => boolean } => item.column !== undefined && item.column >= filter.area.left && item.column <= filter.area.right);
            for (let row = filter.area.top + 1; row <= filter.area.bottom; row++) {
                if (tests.some(({ column, test }) => !test(computed.values[addressOf({ column, row })] ?? null))) hidden.add(row);
            }
        }
        hiddenRows = hidden;
        write('filteredRows', hidden.size);
    };
    const paintFilter = (): void => {
        rowElements.forEach((line, row) => line.toggleAttribute('data-filtered', hiddenRows.has(row)));
        const filter = filterOf();
        columnHeads.forEach((head, column) => {
            const filtered = filter !== undefined && filter.criteria[columnName(column)] !== undefined;
            head.toggleAttribute('data-filter', filtered);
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
        // a sheet that takes no edit at all is not marked cell by cell
        const lockOf = editable() ? locker() : (): boolean => false;
        for (let row = 0; row < built.rows; row++) {
            for (let column = 0; column < built.columns; column++) {
                const place = { column, row };
                const address = addressOf(place);
                const value = computed.values[address] ?? null;
                const highlight = highlights.get(address);
                const style = highlight?.style === undefined ? styleAt(place) : { ...styleAt(place), ...highlight.style };
                const error = computed.errors.has(address);
                const shown = error ? String(value) : displayOf(value, style, where, currency);
                const looks = highlight === undefined ? '' : JSON.stringify([highlight.scale, highlight.bar]);
                const locked = lockOf(address);
                const signature = `${shown}\u0000${JSON.stringify(style)}\u0000${error ? 1 : 0}\u0000${typeof value}\u0000${looks}\u0000${locked ? 1 : 0}`;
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
                set('borderTop', style.borderTop);
                set('borderRight', style.borderRight);
                set('borderBottom', style.borderBottom);
                set('borderLeft', style.borderLeft);
                cell.toggleAttribute('data-error', error);
                cell.toggleAttribute('data-locked', locked);
                // a colour scale's tint and a data bar's length are custom properties the theme's tones are mixed by
                set('scaleFrom', highlight?.scale?.from);
                set('scaleTo', highlight?.scale?.to);
                if (highlight?.scale === undefined) cell.style.removeProperty('--sheet-scale-at');
                else cell.style.setProperty('--sheet-scale-at', `${highlight.scale.at}%`);
                set('bar', highlight?.bar?.tone);
                if (highlight?.bar === undefined) cell.style.removeProperty('--sheet-bar');
                else cell.style.setProperty('--sheet-bar', `${highlight.bar.at}%`);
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
        write('canEdit', mayEditBook());
        write('viewOnly', !mayEditBook());
        write('locked', lockedAt(activeAddress()));
        write('range', rangeText(kind, box));
        write('selection', {
            kind,
            from: addressOf({ column: box.left, row: box.top }),
            to: addressOf({ column: box.right, row: box.bottom })
        });
        write('wholeRows', kind === 'rows');
        write('wholeColumns', kind === 'columns');
        if (!dirty) write('input', inputText(cellOf(activeAddress())['input']));
        const style = styleAt(anchor);
        shownStyle = { ...SHOWN_DEFAULTS, ...style, decimals: style.decimals ?? defaultDecimals(style.format) };
        write('style', shownStyle);
    };

    /** Writes a record's field, or the first row below the records starts a new one; a header or a formula is not written */
    const writeField = (source: SheetSource, spot: NonNullable<ReturnType<typeof sourcedPlace>>, input: string, address: string): void => {
        if (spot.kind === 'header') return;
        const parsed = valueOfInput(input);
        const records = recordsOf(source);
        if (parsed === undefined || records === undefined) return;
        const base = `${basePath}.sources.${source.records}`;
        if (spot.kind === 'new') {
            if (parsed.value === null) return;
            recordWrite(`${base}.${freeRecordKey(records)}`, { [spot.field]: parsed.value });
        } else {
            const path = `${base}.${spot.key}.${spot.field}`;
            if (same(plain(store.get<unknown>(path)), parsed.value ?? undefined)) return;
            recordWrite(path, parsed.value ?? undefined);
        }
        forget();
        reconcile(activeKey());
        raise(address);
    };
    /** Writes (or with undefined deletes) a record or a field, noting its value before for undo */
    const recordWrite = (path: string, value: unknown): void => {
        checkpoint();
        if (!restoring && !pendingFields.has(path)) pendingFields.set(path, plain(store.get<unknown>(path)));
        if (value === undefined) store.delete(path);
        else store.set(path, value as never);
    };
    /**
     * Moves a sourced page's rows to follow its records: the rows of records gone are deleted, and rows are added below
     * the others for new records, taking the formulas of the row above, so every row stays with its record
     */
    const reconcile = (key: string): void => {
        if (restoring || !editable()) return;
        const source = sourceAt(key);
        const records = source === undefined ? undefined : recordsOf(source);
        if (source === undefined || records === undefined) return;
        const keptValue = plain(store.get<unknown>(`${pagePath(key)}.recordKeys`));
        const keysPath = `${pagePath(key)}.recordKeys`;
        if (!Array.isArray(keptValue)) {
            store.set(keysPath, Object.keys(records) as never);
            forget();
            return;
        }
        const kept = keptValue.filter((entry): entry is string => typeof entry === 'string');
        const { removed, added } = keyChanges(kept, records);
        if (removed.length === 0 && added === 0) return;
        const first = firstRecordRow(source);
        const was = reading;
        reading = key;
        try {
            checkpoint();
            for (const index of removed) shiftLines('rows', first + index, -1);
            let length = kept.length - removed.length;
            for (let count = 0; count < added; count++) {
                shiftLines('rows', first + length, 1, true);
                if (length > 0) copyFormulasDown(source, first + length - 1);
                length += 1;
            }
            store.delete(keysPath);
            store.set(keysPath, shownKeys(kept, records) as never);
        } finally {
            reading = was;
        }
        forget();
    };
    /** Copies a row's formulas and styles outside the source's columns into the row below, its references moved down one */
    const copyFormulasDown = (source: SheetSource, row: number): void => {
        const fields = new Set(Object.keys(source.columns));
        for (const [address, cell] of Object.entries(cells())) {
            const place = parseAddress(address);
            if (place === undefined || place.row !== row || fields.has(columnName(place.column)) || !isEntry(cell)) continue;
            const input = inputText(cell['input']);
            if (!isFormula(input) && !isEntry(cell['style'])) continue;
            const below = addressOf({ column: place.column, row: row + 1 });
            store.set(`${pagePath()}.cells.${below}`, { input: isFormula(input) ? moveFormula(input, 0, 1) : '', ...(isEntry(cell['style']) && { style: plain(cell['style']) }) });
        }
    };

    /** Every sheet's computed values by key, from the last recalculation */
    let workbook: Record<string, Computed> = {};
    /** What the shown sheet's conditional formats show, by address, from the last recalculation */
    let highlights = new Map<string, Highlight>();
    const recompute = (): void => {
        const pages: Record<string, WorkbookPage> = {};
        for (const [key, sheet] of Object.entries(sheets())) {
            pages[key] = {
                name: nameOf(key),
                cells: plain(cellsAt(key)) as Record<string, SheetCell>,
                columns: clamp(Math.trunc(Number(sheet['columnCount'])) || 12, 1, MAX_COLUMNS),
                rows: rowsAt(key)
            };
        }
        const shown = pages[activeKey()];
        const checks = shown === undefined ? [] : formulaChecks(formats(), shown.columns, shown.rows);
        workbook = computeWorkbook(pages, shown === undefined ? {} : { [activeKey()]: checks.map((check) => check.formula) });
        computed = workbook[activeKey()] ?? { values: {}, errors: new Set() };
        const held = new Set(checks.filter((_check, index) => computed.checks?.[index] === true).map((check) => `${check.key} ${check.address}`));
        highlights = shown === undefined ? new Map() : highlightsOf(formats(), computed, shown.columns, shown.rows, (key, address) => held.has(`${key} ${address}`));
        write('values', computed.values);
        publishSheets();
        publishRange();
    };

    // ---- a range as a chart's data: its first column the categories, each other column a series named by its header
    let publishedRange = '';
    const publishRange = (): void => {
        const text = inputText(read('dataRange')).trim();
        const prefixed = /^(?:'((?:[^']|'')+)'|([^'!]+))!(.+)$/.exec(text);
        const sheetName = prefixed === null ? undefined : (prefixed[1]?.replace(/''/g, "'") ?? prefixed[2]);
        const key = sheetName === undefined ? activeKey() : Object.keys(sheets()).find((candidate) => sameSheet(nameOf(candidate), sheetName));
        const sheet = key === undefined ? undefined : sheets()[key];
        const columns = clamp(Math.trunc(Number(sheet?.['columnCount'])) || 12, 1, MAX_COLUMNS);
        const rows = key === undefined ? 1 : rowsAt(key);
        const range = key === undefined ? undefined : parseRange(prefixed === null ? text : (prefixed[3] as string), columns, rows);
        const records: Entry[] = [];
        const series: Record<string, Entry> = {};
        let x = 'x';
        if (key !== undefined && range !== undefined) {
            const box = areaOf(range.from, range.to);
            const found = workbook[key] ?? { values: {}, errors: new Set<string>() };
            const valueAt = (column: number, row: number): CellValue => {
                const address = addressOf({ column, row });
                return found.errors.has(address) ? null : (found.values[address] ?? null);
            };
            const header = read('dataHeader') !== false;
            const bottom = Math.min(box.bottom, rows - 1);
            const right = Math.min(box.right, columns - 1);
            x = columnName(box.left);
            for (let column = box.left + 1; column <= right; column++) {
                const label = header ? valueAt(column, box.top) : null;
                series[columnName(column)] = { field: columnName(column), _label: label === null ? columnName(column) : String(label) };
            }
            for (let row = header ? box.top + 1 : box.top; row <= bottom; row++) {
                const category = valueAt(box.left, row);
                const record: Entry = { [x]: category === null ? '' : category };
                for (let column = box.left + 1; column <= right; column++) {
                    const value = valueAt(column, row);
                    record[columnName(column)] = typeof value === 'number' ? value : null;
                }
                records.push(record);
            }
        }
        const signature = JSON.stringify([records, series, x]);
        if (signature === publishedRange) return;
        publishedRange = signature;
        write('rangeRecords', records);
        write('rangeSeries', series);
        write('rangeX', x);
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
        filterRows();
        publishHistory();
        sizeTracks();
        paintFilter();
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
        select({ kind: 'cells', anchor: visible(anchor, columns, rows), focus: visible(anchor, columns, rows) });
    };
    /** The cell `rows` down and `columns` across from `from`, passing over rows the filter hides */
    const visible = (from: Cell, columns: number, rows: number): Cell => {
        const next = fit({ column: from.column + columns, row: from.row + rows });
        if (rows === 0 || !hiddenRows.has(next.row)) return next;
        const direction = Math.sign(rows);
        for (let row = next.row; row >= 0 && row < rowCount(); row += direction) if (!hiddenRows.has(row)) return { ...next, row };
        return from;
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
                setStyle(`${pagePath()}.cells.${address}`, cell, style);
            }
        };
        if (kind === 'columns' || kind === 'all') {
            for (let column = box.left; column <= box.right; column++) {
                const key = columnName(column);
                const entry = entryOf('columns', key);
                setStyle(`${pagePath()}.columns.${key}`, entry, patchStyle(cleanStyle(entry['style']), patch, current) as Entry);
            }
            dropFromCells((cell) => cell.column >= box.left && cell.column <= box.right);
            if (kind === 'columns') {
                // a row's style wins over a column's, so where a styled row crosses the columns the cells take the patch
                for (const [key, entry] of Object.entries(isEntry(page('rows')) ? (page('rows') as Record<string, Entry>) : {})) {
                    const row = rowOfKey(key);
                    if (row === undefined || !isEntry(entry) || !isEntry(entry['style'])) continue;
                    if (!keys.some((name) => name in (entry['style'] as Entry))) continue;
                    for (let column = box.left; column <= box.right; column++) {
                        const address = addressOf({ column, row });
                        const cell = cellOf(address);
                        setStyle(`${pagePath()}.cells.${address}`, cell, patchStyle(cleanStyle(cell['style']), patch, current) as Entry);
                    }
                }
            }
            if (kind === 'all') {
                for (const [key, entry] of Object.entries(isEntry(page('rows')) ? (page('rows') as Record<string, Entry>) : {})) {
                    if (!isEntry(entry) || !isEntry(entry['style'])) continue;
                    const style: Entry = { ...cleanStyle(entry['style']) };
                    for (const name of keys) delete style[name];
                    setStyle(`${pagePath()}.rows.${key}`, entry, style);
                }
            }
        } else if (kind === 'rows') {
            for (let row = box.top; row <= box.bottom; row++) {
                const key = rowKey(row);
                const entry = entryOf('rows', key);
                setStyle(`${pagePath()}.rows.${key}`, entry, patchStyle(cleanStyle(entry['style']), patch, current) as Entry);
            }
            dropFromCells((cell) => cell.row >= box.top && cell.row <= box.bottom);
        } else {
            for (let row = box.top; row <= box.bottom; row++) {
                for (let column = box.left; column <= box.right; column++) {
                    const address = addressOf({ column, row });
                    const cell = cellOf(address);
                    setStyle(`${pagePath()}.cells.${address}`, cell, patchStyle(cleanStyle(cell['style']), patch, current) as Entry);
                }
            }
        }
        queueRefresh();
    };

    /** Writes an entry's style; an entry left empty is removed */
    function setStyle(path: string, entry: Entry, style: Entry): void {
        if (lockedAt(path.slice(path.lastIndexOf('.') + 1))) return;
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
                setStyle(`${pagePath()}.columns.${key}`, entryOf('columns', key), {});
            }
        }
        if (kind === 'rows' || kind === 'all') {
            for (let row = box.top; row <= box.bottom; row++) setStyle(`${pagePath()}.rows.${rowKey(row)}`, entryOf('rows', rowKey(row)), {});
        }
        for (const [address, cell] of Object.entries(cells())) {
            const place = parseAddress(address);
            if (place !== undefined && place.row >= box.top && place.row <= box.bottom && place.column >= box.left && place.column <= box.right && isEntry(cell)) {
                setStyle(`${pagePath()}.cells.${address}`, cell, {});
            }
        }
        queueRefresh();
    };

    /** Draws or removes the lines of a border command over the selection; see borderWrites */
    const borderSelection = (value: unknown): void => {
        if (!editable() || typeof value !== 'string' || !(BORDER_COMMANDS as readonly string[]).includes(value)) return;
        const command = value as BorderCommand;
        const box = area();
        const writes = borderWrites(command, kind, box, { columns: columnCount(), rows: rowCount() });
        for (const [key, patch] of writes.cells) {
            const [column, row] = key.split(',').map(Number) as [number, number];
            const address = addressOf({ column, row });
            const cell = cellOf(address);
            setStyle(`${pagePath()}.cells.${address}`, cell, patchStyle(cleanStyle(cell['style']), patch, {}) as Entry);
        }
        for (const [map, entries] of [['rows', writes.rows], ['columns', writes.columns]] as const) {
            for (const [index, patch] of entries) {
                const key = map === 'rows' ? rowKey(index) : columnName(index);
                const entry = entryOf(map, key);
                setStyle(`${pagePath()}.${map}.${key}`, entry, patchStyle(cleanStyle(entry['style']), patch, {}) as Entry);
            }
        }
        if (command === 'none' && kind !== 'cells') {
            // whole rows or columns lose the lines their cells draw too
            for (const [address, cell] of Object.entries(cells())) {
                const place = parseAddress(address);
                if (place === undefined || place.row < box.top || place.row > box.bottom || place.column < box.left || place.column > box.right) continue;
                if (!isEntry(cell) || !isEntry(cell['style'])) continue;
                const style: Entry = { ...cleanStyle(cell['style']) };
                for (const side of BORDER_SIDES) delete style[side];
                setStyle(`${pagePath()}.cells.${address}`, cell, style);
            }
        }
        queueRefresh();
    };

    /** Sets the height of the selection's rows or the width of its columns in pixels; reset removes it */
    const sizeSelection = (map: 'rows' | 'columns', value: unknown): void => {
        if (!editable()) return;
        const name = map === 'rows' ? 'height' : 'width';
        const [low, high] = map === 'rows' ? [MIN_HEIGHT, MAX_HEIGHT] : [MIN_WIDTH, MAX_WIDTH];
        const reset = value === 'reset';
        if (!reset && (typeof value !== 'number' || !Number.isInteger(value))) return;
        const box = area();
        const [from, to] = map === 'rows' ? [box.top, box.bottom] : [box.left, box.right];
        for (let index = from; index <= to; index++) {
            const key = map === 'rows' ? rowKey(index) : columnName(index);
            const entry = entryOf(map, key);
            const path = `${pagePath()}.${map}.${key}`;
            if (reset) {
                if (!(name in entry)) continue;
                checkpoint();
                if (Object.keys(entry).length === 1) store.delete(path);
                else store.delete(`${path}.${name}`);
                continue;
            }
            const size = clamp(value as number, low, high);
            if (entry[name] === size) continue;
            checkpoint();
            if (Object.keys(entry).length === 0) store.set(path, { [name]: size });
            else store.set(`${path}.${name}`, size);
        }
        queueRefresh();
    };

    const clearInputs = (): void => {
        if (!editable()) return;
        const box = area();
        for (const [address, cell] of Object.entries(shownCells())) {
            const place = parseAddress(address);
            if (place === undefined || place.row < box.top || place.row > box.bottom || place.column < box.left || place.column > box.right) continue;
            if (inputText(isEntry(cell) ? cell['input'] : '') !== '') writeInput(address, '');
        }
        dirty = false;
    };

    /** Inserts or deletes as many rows or columns as the selection spans; an insert goes before it, or after it with `after` */
    const change = (axis: 'rows' | 'columns', insert: boolean, after = false): void => {
        if (!editable()) return;
        closeEditor(true);
        enterDirty();
        const box = area();
        const at = axis === 'rows' ? (insert && after ? box.bottom + 1 : box.top) : insert && after ? box.right + 1 : box.left;
        const count = axis === 'rows' ? box.bottom - box.top + 1 : box.right - box.left + 1;
        const limit = axis === 'rows' ? MAX_ROWS : MAX_COLUMNS;
        const countName = axis === 'rows' ? 'rowCount' : 'columnCount';
        const size = axis === 'rows' ? rowCount() : columnCount();
        if (!insert && count >= size) return;
        // protected cells are not deleted with their lines
        if (!insert && protectedIn(axis === 'rows' ? { left: 0, right: MAX_COLUMNS, top: box.top, bottom: box.bottom } : { left: box.left, right: box.right, top: 0, bottom: MAX_ROWS })) return;
        // a full sheet takes no more: inserting would push cells past its last row or column
        if (insert && size + count > limit) return;
        const source = sourceAt();
        if (source !== undefined && axis === 'rows' && changeRecords(source, insert, box)) return;
        shiftLines(axis, at, insert ? count : -count);
        if (source !== undefined && axis === 'columns') {
            store.delete(`${pagePath()}.source.columns`);
            store.set(`${pagePath()}.source.columns`, shiftSourceColumns(source, at, insert ? count : -count, columnName));
            forget();
        }
        queueRefresh();
    };
    /** Inserts (a positive count) or deletes rows or columns of the page `reading` or the shown one names, moving every reference */
    const shiftLines = (axis: 'rows' | 'columns', at: number, count: number, grow = false): void => {
        const limit = axis === 'rows' ? MAX_ROWS : MAX_COLUMNS;
        const countName = axis === 'rows' ? 'rowCount' : 'columnCount';
        const size = axis === 'rows' ? rowCount() : columnCount();
        const content = {
            cells: plain(cells()),
            columns: plain(isEntry(page('columns')) ? (page('columns') as Record<string, Entry>) : {}),
            rows: plain(isEntry(page('rows')) ? (page('rows') as Record<string, Entry>) : {})
        };
        const name = nameOf(activeKey());
        const grown = Math.min(size + Math.max(count, 0), limit);
        const next = reshape(content, axis, at, count, grown, name, grow);
        checkpoint();
        // references from the other sheets into this one move too
        rewriteOthers((input) => shiftFormula(input, axis, at, count, (sheet) => sheet !== undefined && sameSheet(sheet, name), grow));
        store.set(`${pagePath()}.cells`, next.cells);
        store.set(`${pagePath()}.columns`, next.columns);
        store.set(`${pagePath()}.rows`, next.rows);
        if (Object.keys(formats()).length > 0) {
            store.set(`${pagePath()}.conditionalFormats`, shiftFormats(formats(), axis, at, count, columnCount(), rowCount()));
        }
        const ranges = protections();
        if (Object.keys(ranges).length > 0) {
            const moved: Record<string, unknown> = {};
            for (const [key, entry] of Object.entries(ranges)) {
                const shifted = isEntry(entry) ? shiftRange(inputText(entry['range']), axis, at, count, columnCount(), rowCount()) : undefined;
                if (shifted !== null) moved[key] = shifted === undefined ? entry : { ...(entry as Entry), range: shifted };
            }
            store.delete(`${pagePath()}.protectedRanges`);
            store.set(`${pagePath()}.protectedRanges`, moved);
        }
        if (count > 0) store.set(`${pagePath()}.${countName}`, grown);
    };
    /**
     * Rows inserted or deleted over a sourced page's records add or delete records (an insert adds empty ones below the
     * rest); false when the selection holds no record row, so the rows change as on any page
     */
    const changeRecords = (source: SheetSource, insert: boolean, box: Area): boolean => {
        const records = recordsOf(source);
        if (records === undefined) return false;
        const keys = overlayFor(activeKey()).keys;
        const first = firstRecordRow(source);
        const touched = keys.filter((_key, index) => first + index >= box.top && first + index <= box.bottom);
        if (touched.length === 0) return false;
        const base = `${basePath}.sources.${source.records}`;
        if (insert) {
            const taken = { ...records };
            for (let count = 0; count < box.bottom - box.top + 1; count++) {
                const key = freeRecordKey(taken);
                taken[key] = {};
                recordWrite(`${base}.${key}`, {});
            }
        } else {
            for (const key of touched) recordWrite(`${base}.${key}`, undefined);
        }
        forget();
        reconcile(activeKey());
        queueRefresh();
        return true;
    };

    // ---- protected ranges: cells nobody edits until the range is unprotected, by whoever may change the ranges
    /** Protects the selection */
    const protect = (): void => {
        if (!mayProtect()) return;
        closeEditor(true);
        enterDirty();
        const existing = protections();
        let number = 1;
        while (`p${number}` in existing) number += 1;
        checkpoint();
        store.set(`${pagePath()}.protectedRanges`, { ...existing, [`p${number}`]: { range: rangeText(kind, area()) } });
        queueRefresh();
    };
    /** Unprotects the protected ranges over any of the selection, or with `all` every one of the shown sheet */
    const unprotect = (value: unknown): void => {
        if (!mayProtect()) return;
        const box = area();
        const existing = protections();
        const kept: Record<string, unknown> = {};
        for (const [key, entry] of Object.entries(existing)) {
            const range = isEntry(entry) ? parseRange(inputText(entry['range']), columnCount(), rowCount()) : undefined;
            if (value !== 'all' && !(range !== undefined && overlaps(areaOf(range.from, range.to), box))) kept[key] = entry;
        }
        if (Object.keys(kept).length === Object.keys(existing).length) return;
        checkpoint();
        store.delete(`${pagePath()}.protectedRanges`);
        store.set(`${pagePath()}.protectedRanges`, kept);
        queueRefresh();
    };

    // ---- conditional formats: each over a range, the newest first, so it wins where formats overlap
    /** Adds a conditional format over the selection: a test (a name, or `{ test, value, to, style }`), `{ formula, style }`, `{ scale }` or `{ bar }` */
    const highlight = (value: unknown): void => {
        if (!editable()) return;
        closeEditor(true);
        enterDirty();
        const spec: Entry = isEntry(value) ? value : typeof value === 'string' ? { test: value } : {};
        const range = rangeText(kind, area());
        const style = isEntry(spec['style']) ? { style: plain(spec['style']) } : {};
        let format: Entry;
        if (Array.isArray(spec['scale'])) format = { range, kind: 'scale', colors: plain(spec['scale']) };
        else if (spec['bar'] !== undefined) format = { range, kind: 'bar', color: spec['bar'] };
        else if (typeof spec['formula'] === 'string') format = { range, kind: 'formula', formula: spec['formula'], ...style };
        else {
            const test = inputText(spec['test']);
            // a test that compares with no value given compares with the active cell's value
            const active = computed.values[activeAddress()] ?? null;
            const compared = spec['value'] ?? (VALUE_TESTS.has(test) ? active : undefined);
            format = { range, kind: 'compare', test, ...(compared !== undefined && compared !== null && { value: compared }), ...(spec['to'] !== undefined && { to: spec['to'] }), ...style };
            if (VALUE_TESTS.has(test) && format['value'] === undefined) return;
            if ((test === 'between' || test === 'notBetween') && format['to'] === undefined) format['to'] = format['value'];
        }
        if (formatOf(format) === undefined) return;
        const existing = formats();
        let number = 1;
        while (`f${number}` in existing) number += 1;
        checkpoint();
        // the store keeps a map's existing keys in place, so the map is written anew to put the new format first
        store.delete(`${pagePath()}.conditionalFormats`);
        store.set(`${pagePath()}.conditionalFormats`, { [`f${number}`]: format, ...existing });
        queueRefresh();
    };
    /** Removes the conditional formats over any of the selection, or with `all` every one of the shown sheet */
    const clearHighlights = (value: unknown): void => {
        if (!editable()) return;
        const existing = formats();
        const box = area();
        const kept: Record<string, unknown> = {};
        for (const [key, format] of Object.entries(existing)) {
            const range = isEntry(format) ? parseRange(inputText(format['range']), columnCount(), rowCount()) : undefined;
            const over = range === undefined ? undefined : areaOf(range.from, range.to);
            const touches = over !== undefined && over.left <= box.right && over.right >= box.left && over.top <= box.bottom && over.bottom >= box.top;
            if (value !== 'all' && !touches) kept[key] = format;
        }
        if (Object.keys(kept).length === Object.keys(existing).length) return;
        checkpoint();
        store.delete(`${pagePath()}.conditionalFormats`);
        if (Object.keys(kept).length > 0) store.set(`${pagePath()}.conditionalFormats`, kept);
        queueRefresh();
    };

    // ---- sheets: the tabs, adding, renaming, deleting and showing one
    /** Rewrites every formula on the sheets other than the active one (or on all, with `all`), as one edit with the rest */
    const rewriteOthers = (rewrite: (input: string) => string, all = false): void => {
        for (const [key, sheet] of Object.entries(sheets())) {
            if (key === activeKey() && !all) continue;
            const entries = isEntry(sheet['cells']) ? (sheet['cells'] as Record<string, Entry>) : {};
            for (const [address, cell] of Object.entries(entries)) {
                const input = inputText(isEntry(cell) ? cell['input'] : undefined);
                if (!isFormula(input)) continue;
                const next = rewrite(input);
                if (next === input) continue;
                checkpoint();
                store.set(`${pagePath(key)}.cells.${address}.input`, next);
            }
        }
    };
    /** Writes the tabs (`sheetTabs`: each sheet's label by key, in order), the active sheet's name and how many there are */
    const publishSheets = (): void => {
        const tabs: Record<string, Entry> = {};
        for (const key of Object.keys(sheets())) tabs[key] = { _label: nameOf(key) };
        write('sheetTabs', tabs);
        write('sheetName', nameOf(activeKey()));
        write('sheetCount', Object.keys(tabs).length);
        write('shownSheet', activeKey());
        write('singleSheet', Object.keys(tabs).length === 1);
    };
    /** Shows the sheet of a key, or of a name; the selection goes to its first cell */
    const showSheet = (which: unknown): void => {
        const all = sheets();
        const wanted = inputText(which);
        const key = wanted in all ? wanted : Object.keys(all).find((candidate) => sameSheet(nameOf(candidate), wanted));
        if (key === undefined) return;
        closeEditor(true);
        enterDirty();
        if (key !== activeKey()) store.set(`${basePath}.activeSheet`, key);
        kind = 'cells';
        anchor = focus = { column: 0, row: 0 };
        dirty = false;
        queueRefresh();
    };
    /** Adds a sheet after the last, named the next free sheet name (or `value` when it may name one), and shows it */
    const addSheet = (value: unknown): void => {
        if (!editable()) return;
        const wanted = inputText(value).trim();
        const taken = (name: string): boolean => Object.keys(sheets()).some((key) => sameSheet(nameOf(key), name));
        const name = isSheetName(wanted) && !taken(wanted) ? wanted : freeName();
        const key = freeKey();
        closeEditor(true);
        enterDirty();
        checkpoint();
        store.set(pagePath(key), { name, cells: {}, columns: {}, rows: {} });
        showSheet(key);
    };
    /** Renames the active sheet and every reference to it; a name that is not allowed or that another sheet has is refused */
    const renameSheet = (value: unknown): void => {
        const name = inputText(value).trim();
        const key = activeKey();
        const old = nameOf(key);
        const taken = Object.keys(sheets()).some((other) => other !== key && sameSheet(nameOf(other), name));
        if (!editable() || !isSheetName(name) || taken || name === old) {
            write('sheetName', old);
            return;
        }
        closeEditor(true);
        enterDirty();
        checkpoint();
        store.set(`${pagePath(key)}.name`, name);
        rewriteOthers((input) => renameSheetReferences(input, old, name), true);
        queueRefresh();
    };
    /** Deletes the active sheet, never the last one; references to it become `#REF!` and the sheet before it is shown */
    const deleteSheet = (): void => {
        const keys = Object.keys(sheets());
        const key = activeKey();
        if (!editable() || keys.length < 2) return;
        const name = nameOf(key);
        const index = keys.indexOf(key);
        const next = keys[index > 0 ? index - 1 : 1] as string;
        closeEditor(true);
        dirty = false;
        checkpoint();
        store.delete(pagePath(key));
        rewriteOthers((input) => renameSheetReferences(input, name, undefined), true);
        showSheet(next);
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
            // rows the filter hides are left out, as they are of what the reader sees
            if (hiddenRows.has(row) && box.top !== box.bottom) continue;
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
        for (const [address, cell] of Object.entries(shownCells())) {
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
                setStyle(`${pagePath()}.cells.${address}`, cellOf(address), isEntry(style) ? (plain(style) as Entry) : {});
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
                setStyle(`${pagePath()}.cells.${address}`, cellOf(address), isEntry(style) ? (plain(style) as Entry) : {});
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

    // ---- sort and filter: both work on the selection, or on the block of filled cells around the active cell
    const filled = (cell: Cell): boolean => inputText(cellOf(addressOf(cell))['input']) !== '';
    /** The area a sort or filter works on, and whether it was found around the active cell rather than selected */
    const tableArea = (): { box: Area; found: boolean } => {
        const box = area();
        if (kind === 'cells' && (box.top !== box.bottom || box.left !== box.right)) return { box, found: false };
        if (kind === 'columns' || kind === 'all') return { box: { ...box, bottom: maxUsed('row', box) }, found: true };
        return { box: currentRegion(filled, anchor, columnCount(), rowCount()), found: true };
    };
    /** A found block's first row is a header when it holds only texts and the row below it a number or a boolean */
    const looksLikeHeader = (box: Area): boolean => {
        let texts = 0;
        let below = false;
        for (let column = box.left; column <= box.right; column++) {
            const first = computed.values[addressOf({ column, row: box.top })] ?? null;
            const second = computed.values[addressOf({ column, row: box.top + 1 })] ?? null;
            if (first !== null && first !== '' && typeof first !== 'string') return false;
            if (typeof first === 'string' && first !== '') texts += 1;
            if (typeof second === 'number' || typeof second === 'boolean') below = true;
        }
        return texts > 0 && below;
    };
    const sortArea = (value: unknown): void => {
        // a sourced page's rows belong to its records, so it is not sorted
        if (sourceAt() !== undefined) return;
        if (!editable()) return;
        closeEditor(true);
        enterDirty();
        const options = isEntry(value) ? value : { descending: value === 'descending' };
        const { box, found } = tableArea();
        if (protectedIn(box)) return;
        const named = typeof options['column'] === 'string' ? parseAddress(`${options['column']}1`)?.column : undefined;
        const column = named !== undefined && named >= box.left && named <= box.right ? named : anchor.column;
        const filter = filterOf();
        const header =
            typeof options['header'] === 'boolean'
                ? options['header']
                : (filter !== undefined && filter.area.top === box.top && filter.area.left === box.left) || (found && looksLikeHeader(box));
        const top = box.top + (header ? 1 : 0);
        if (top >= box.bottom) return;
        const values: CellValue[] = [];
        for (let row = top; row <= box.bottom; row++) values.push(computed.values[addressOf({ column, row })] ?? null);
        const order = sortOrder(values, options['descending'] === true, locale());
        if (order.every((source, index) => source === index)) return;
        const before = cells();
        const next: Record<string, unknown> = {};
        for (const [address, cell] of Object.entries(before)) {
            const place = parseAddress(address);
            if (place !== undefined && place.row >= top && place.row <= box.bottom && place.column >= box.left && place.column <= box.right) continue;
            next[address] = plain(cell);
        }
        order.forEach((sourceIndex, index) => {
            const from = top + sourceIndex;
            const to = top + index;
            for (let column = box.left; column <= box.right; column++) {
                const cell = before[addressOf({ column, row: from })];
                if (!isEntry(cell)) continue;
                const moved = plain(cell);
                const input = inputText(moved['input']);
                if (isFormula(input)) moved['input'] = moveFormula(input, 0, to - from);
                next[addressOf({ column, row: to })] = moved;
            }
        });
        checkpoint();
        store.set(`${pagePath()}.cells`, next);
        queueRefresh();
    };
    /**
     * Sets one column's criterion (an empty one removes it); the first criterion sets the filter's range. With no value it
     * keeps the rows whose value in the active column equals the active cell's
     */
    const filterBy = (value: unknown): void => {
        const here = computed.values[activeAddress()] ?? null;
        const equal = here === null || here === '' ? '' : typeof here === 'string' ? `=${here}` : String(here);
        const options = isEntry(value) ? value : { criterion: value === undefined || value === null ? equal : value };
        const criterion = typeof options['criterion'] === 'string' ? options['criterion'].trim() : '';
        const named = typeof options['column'] === 'string' ? parseAddress(`${options['column']}1`)?.column : undefined;
        const current = filterOf();
        const box = current?.area ?? tableArea().box;
        const column = named ?? anchor.column;
        if (column < box.left || column > box.right) return;
        const criteria = { ...(current?.criteria ?? {}) };
        if (criterion === '') delete criteria[columnName(column)];
        else criteria[columnName(column)] = criterion;
        if (Object.keys(criteria).length === 0) {
            store.set(`${pagePath()}.filter`, {});
            return;
        }
        store.set(`${pagePath()}.filter`, { range: rangeText('cells', box), criteria });
    };

    /** Freezes the rows above and the columns before the active cell, nothing (`none`), or `{ rows, columns }` */
    const freezeAt = (value: unknown): void => {
        const rows = isEntry(value) ? Number(value['rows']) || 0 : value === 'none' ? 0 : anchor.row;
        const columns = isEntry(value) ? Number(value['columns']) || 0 : value === 'none' ? 0 : anchor.column;
        store.set(`${pagePath()}.frozenRows`, clamp(Math.trunc(rows), 0, MAX_FROZEN_ROWS));
        store.set(`${pagePath()}.frozenColumns`, clamp(Math.trunc(columns), 0, MAX_FROZEN_COLUMNS));
    };

    // ---- import and export
    /** The last row and column holding an input or a value */
    const usedArea = (): Area | undefined => {
        let bottom = -1;
        let right = -1;
        for (const [address, cell] of Object.entries(shownCells())) {
            const place = parseAddress(address);
            if (place === undefined || !isEntry(cell) || inputText(cell['input']) === '') continue;
            bottom = Math.max(bottom, place.row);
            right = Math.max(right, place.column);
        }
        return bottom < 0 ? undefined : { top: 0, left: 0, bottom, right };
    };
    const exportName = (value: unknown, extension: string): string => {
        const wanted = isEntry(value) && typeof value['name'] === 'string' && value['name'].trim() !== '' ? value['name'].trim() : inputText(read('_exportName')) || 'Spreadsheet';
        return `${wanted.replace(/[^\p{L}\p{N} ._-]/gu, '').slice(0, 96).trim() || 'Spreadsheet'}.${extension}`;
    };
    const save = (bytes: BlobPart, type: string, name: string): void => {
        const url = URL.createObjectURL(new Blob([bytes], { type }));
        const link = document.createElement('a');
        link.href = url;
        link.download = name;
        link.hidden = true;
        element.shadowRoot?.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    };
    /** What each cell shows, as CSV rows: numbers in the general format stay numbers, everything else is its text */
    const csvRows = (box: Area): (string | number | boolean | null)[][] => {
        const where = locale();
        const currency = inputText(read('currency')) || 'USD';
        const rows: (string | number | boolean | null)[][] = [];
        for (let row = box.top; row <= box.bottom; row++) {
            const line: (string | number | boolean | null)[] = [];
            for (let column = box.left; column <= box.right; column++) {
                const place = { column, row };
                const address = addressOf(place);
                const value = computed.values[address] ?? null;
                const style = styleAt(place);
                if (computed.errors.has(address)) line.push(String(value));
                else if (typeof value === 'number' && (style.format ?? 'general') === 'general' && style.decimals === undefined) line.push(value);
                else line.push(displayOf(value, style, where, currency));
            }
            rows.push(line);
        }
        return rows;
    };
    /** The theme colour of a fill or text tone, as a cell of the sheet draws it, read from a probe cell */
    const toneColors = (): ((key: 'color' | 'fill', tone: string) => string | undefined) => {
        const container = root();
        const found = new Map<string, string | undefined>();
        const surface = container === null ? '#ffffff' : (hexOfColor(getComputedStyle(container).backgroundColor) ?? '#ffffff');
        return (key, tone) => {
            const name = `${key}:${tone}`;
            if (found.has(name)) return found.get(name);
            let color: string | undefined;
            if (container !== null) {
                const probe = container.ownerDocument.createElement('div');
                probe.className = 'cell';
                probe.hidden = true;
                probe.dataset[key] = tone;
                container.append(probe);
                const style = getComputedStyle(probe);
                color = hexOfColor(key === 'fill' ? style.backgroundColor : style.color, surface);
                probe.remove();
            }
            found.set(name, color);
            return color;
        };
    };
    const workbookCells = (box: Area): FolioSheetCell[] => {
        const tone = toneColors();
        const currencySymbol = (() => {
            try {
                const code = inputText(read('currency')) || 'USD';
                return new Intl.NumberFormat(locale(), { style: 'currency', currency: code }).formatToParts(0).find((part) => part.type === 'currency')?.value ?? code;
            } catch {
                return '$';
            }
        })();
        const result: FolioSheetCell[] = [];
        for (let row = box.top; row <= box.bottom; row++) {
            for (let column = box.left; column <= box.right; column++) {
                const place = { column, row };
                const address = addressOf(place);
                const input = inputText(cellOf(address)['input']);
                const style = styleAt(place);
                const value = computed.values[address] ?? null;
                if (input === '' && Object.keys(style).length === 0) continue;
                const shown: FolioSheetStyle = {};
                for (const flag of ['bold', 'italic', 'underline', 'strike', 'wrap'] as const) if (style[flag] === true) shown[flag] = true;
                if (style.align === 'start' || style.align === 'center' || style.align === 'end') shown.align = style.align;
                if (style.valign === 'top' || style.valign === 'middle' || style.valign === 'bottom') shown.valign = style.valign;
                if (style.size !== undefined && POINTS[style.size] !== undefined) shown.size = POINTS[style.size];
                if (style.color !== undefined && style.color !== 'default') shown.color = tone('color', style.color);
                if (style.fill !== undefined && style.fill !== 'none') shown.fill = tone('fill', style.fill);
                for (const side of BORDER_SIDES) if (style[side] === 'thin' || style[side] === 'thick') shown[side] = style[side];
                const numberFormat = officeNumberFormat(style, currencySymbol);
                if (numberFormat !== undefined) shown.numberFormat = numberFormat;
                const cell: FolioSheetCell = { column, row, value: null, style: shown };
                if (computed.errors.has(address)) cell.error = OFFICE_ERRORS[String(value)] ?? '#VALUE!';
                else cell.value = typeof value === 'number' && style.format === 'date' ? value + OFFICE_EPOCH_DAYS : value;
                const formula = officeFormula(input);
                if (formula !== undefined) cell.formula = formula;
                result.push(cell);
            }
        }
        return result;
    };
    const exportSheet = (value: unknown): void => {
        const format = isEntry(value) ? value['format'] : value;
        const finish = (detail: Record<string, unknown>): void => {
            element.dispatchEvent(new CustomEvent('exported', { detail, bubbles: true, composed: true }));
        };
        try {
            closeEditor(true);
            enterDirty();
            refresh();
            const box = usedArea() ?? { top: 0, left: 0, bottom: 0, right: 0 };
            if (format === 'csv') {
                const name = exportName(value, 'csv');
                save(`﻿${writeCsv(csvRows(box))}`, 'text/csv;charset=utf-8', name);
                finish({ ok: true, name, format: 'csv' });
                return;
            }
            const name = exportName(value, 'xlsx');
            const shownComputed = computed;
            const pages: FolioSheet[] = [];
            try {
                for (const key of Object.keys(sheets())) {
                    reading = key;
                    computed = workbook[key] ?? { values: {}, errors: new Set() };
                    const used = usedArea() ?? { top: 0, left: 0, bottom: 0, right: 0 };
                    const widths: Record<number, number> = {};
                    const heights: Record<number, number> = {};
                    for (let column = 0; column <= used.right; column++) {
                        const width = Number(entryOf('columns', columnName(column))['width']);
                        if (Number.isFinite(width) && width > 0) widths[column] = width;
                    }
                    for (let row = 0; row <= used.bottom; row++) {
                        const height = Number(entryOf('rows', rowKey(row))['height']);
                        if (Number.isFinite(height) && height > 0) heights[row] = height;
                    }
                    pages.push({ name: nameOf(key), cells: workbookCells(used), widths, heights, frozen: { rows: frozenRows(), columns: frozenColumns() }, conditionalFormats: officeConditionalFormats(formats(), columnCount(), rowCount(), toneColors()) });
                }
            } finally {
                reading = undefined;
                computed = shownComputed;
            }
            const bytes = writeSpreadsheet({ sheets: pages, font: getComputedStyle(element).getPropertyValue('--ui-text-body-family').trim() });
            save(bytes as BlobPart, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', name);
            finish({ ok: true, name, format: 'workbook' });
        } catch {
            finish({ ok: false, code: 'internal' });
        }
    };

    /**
     * Writes CSV text into the sheet from the active cell, growing it to fit up to its limits. Every field is entered
     * as typed, except that one starting with `=` is kept as text: a file's formulas are not run
     */
    const importText = (text: string): void => {
        const finish = (detail: Record<string, unknown>): void => {
            element.dispatchEvent(new CustomEvent('imported', { detail, bubbles: true, composed: true }));
        };
        if (!editable()) return;
        const rows = parseCsv(text);
        if (rows.length === 0) {
            finish({ ok: false, code: 'empty' });
            return;
        }
        closeEditor(true);
        enterDirty();
        const width = rows.reduce((widest, row) => Math.max(widest, row.length), 0);
        const neededRows = clamp(anchor.row + rows.length, 1, MAX_ROWS);
        const neededColumns = clamp(anchor.column + width, 1, MAX_COLUMNS);
        checkpoint();
        if (neededRows > rowCount()) store.set(`${pagePath()}.rowCount`, neededRows);
        if (neededColumns > columnCount()) store.set(`${pagePath()}.columnCount`, neededColumns);
        rows.forEach((line, rowOffset) => {
            line.forEach((field, columnOffset) => {
                const place = { column: anchor.column + columnOffset, row: anchor.row + rowOffset };
                if (place.column >= MAX_COLUMNS || place.row >= MAX_ROWS) return;
                writeInput(addressOf(place), field.startsWith('=') ? `'${field}` : field);
            });
        });
        queueRefresh();
        const last = fit({ column: anchor.column + width - 1, row: anchor.row + rows.length - 1 });
        select({ kind: 'cells', anchor, focus: last }, false);
        finish({ ok: true, rows: rows.length, columns: width });
    };
    /**
     * Writes a workbook's first sheet into the sheet from the active cell, growing it to fit up to its limits. A
     * formula comes in as the value the workbook saved, a text starting with `=` stays text, and styles come without
     * colours
     */
    const importWorkbook = (bytes: Uint8Array): void => {
        const finish = (detail: Record<string, unknown>): void => {
            element.dispatchEvent(new CustomEvent('imported', { detail, bubbles: true, composed: true }));
        };
        if (!editable()) return;
        let cells: FolioSheetCell[];
        try {
            // only the cells that land inside the sheet's limits from the active cell
            cells = (readSpreadsheet(bytes).sheets[0]?.cells ?? []).filter((cell) => anchor.column + cell.column < MAX_COLUMNS && anchor.row + cell.row < MAX_ROWS);
        } catch {
            finish({ ok: false, code: 'unreadable' });
            return;
        }
        if (cells.length === 0) {
            finish({ ok: false, code: 'empty' });
            return;
        }
        closeEditor(true);
        enterDirty();
        const width = cells.reduce((widest, cell) => Math.max(widest, cell.column), 0) + 1;
        const height = cells.reduce((tallest, cell) => Math.max(tallest, cell.row), 0) + 1;
        checkpoint();
        const neededRows = clamp(anchor.row + height, 1, MAX_ROWS);
        const neededColumns = clamp(anchor.column + width, 1, MAX_COLUMNS);
        if (neededRows > rowCount()) store.set(`${pagePath()}.rowCount`, neededRows);
        if (neededColumns > columnCount()) store.set(`${pagePath()}.columnCount`, neededColumns);
        const sourced = sourceAt() !== undefined;
        for (const cell of cells) {
            const place = { column: anchor.column + cell.column, row: anchor.row + cell.row };
            const address = addressOf(place);
            writeInput(address, cellInputOf(cell));
            const style = sheetStyleOf(cell.style);
            if (!sourced && Object.keys(style).length > 0) {
                const path = `${pagePath()}.cells.${address}`;
                setStyle(path, cellOf(address), style as Entry);
            }
        }
        queueRefresh();
        const last = fit({ column: anchor.column + width - 1, row: anchor.row + height - 1 });
        select({ kind: 'cells', anchor, focus: last }, false);
        finish({ ok: true, rows: height, columns: width });
    };
    /** Asks for a CSV or workbook file and imports it */
    const importFile = (): void => {
        if (!editable()) return;
        const picker = document.createElement('input');
        picker.type = 'file';
        picker.accept = '.csv,.tsv,.txt,.xlsx,text/csv,text/tab-separated-values,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
        picker.hidden = true;
        picker.addEventListener('change', () => {
            const file = picker.files?.[0];
            picker.remove();
            if (file === undefined) return;
            if (file.size > MAX_IMPORT_BYTES) {
                element.dispatchEvent(new CustomEvent('imported', { detail: { ok: false, code: 'tooLarge' }, bubbles: true, composed: true }));
                return;
            }
            const workbook = file.name.toLowerCase().endsWith('.xlsx') || file.type === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
            const read: Promise<void> = workbook
                ? file.arrayBuffer().then((buffer) => {
                      if (!disposed) importWorkbook(new Uint8Array(buffer));
                  })
                : file.text().then((text) => {
                      if (!disposed) importText(text);
                  });
            void read.then(
                () => undefined,
                () => element.dispatchEvent(new CustomEvent('imported', { detail: { ok: false, code: 'unreadable' }, bubbles: true, composed: true }))
            );
        });
        element.shadowRoot?.append(picker);
        picker.click();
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
                if (Object.keys(entry).length === 0) store.set(`${pagePath()}.columns.${key}`, { width: size });
                else store.set(`${pagePath()}.columns.${key}.width`, size);
            } else {
                const key = rowKey(Number(row));
                const entry = entryOf('rows', key);
                if (Object.keys(entry).length === 0) store.set(`${pagePath()}.rows.${key}`, { height: size });
                else store.set(`${pagePath()}.rows.${key}.height`, size);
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

    /**
     * A right press selects what it is on, unless that is inside the selection already, so a context menu around the
     * sheet acts on the cell, row or column under the pointer. The menu's own default is left to the menu
     */
    const onContextMenu = (event: MouseEvent): void => {
        if (editor !== undefined && event.target === editor) return;
        const place = placeOf(event.target);
        if (place === undefined || place.kind === 'corner') return;
        root()?.focus({ preventScroll: true });
        const box = area();
        const { column, row } = place.cell;
        const inRows = row >= box.top && row <= box.bottom;
        const inColumns = column >= box.left && column <= box.right;
        if (place.kind === 'cells' && inRows && inColumns) return;
        if (place.kind === 'rows' && (kind === 'rows' || kind === 'all') && inRows) return;
        if (place.kind === 'columns' && (kind === 'columns' || kind === 'all') && inColumns) return;
        closeEditor(true);
        if (place.kind === 'cells') select({ kind: 'cells', anchor: place.cell, focus: place.cell }, false);
        else if (place.kind === 'columns') select({ kind: 'columns', anchor: { column, row: 0 }, focus: { column, row: 0 } }, false);
        else select({ kind: 'rows', anchor: { column: 0, row }, focus: { column: 0, row } }, false);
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
            const code = event.code === '' ? (KEY_CODES[key] ?? '') : event.code;
            const sized = code === 'Period' || code === 'Comma';
            const shifted = event.shiftKey && event.altKey ? SHIFTED_KEYS[code] : undefined;
            if (shifted !== undefined) {
                handled();
                if ('format' in shifted) formatSelection(shifted.format);
                else if ('border' in shifted) borderSelection(shifted.border);
                else sizeSelection(shifted.size, shifted.to);
            } else if (event.shiftKey && !event.altKey && FORMAT_KEYS[code] !== undefined) {
                handled();
                formatSelection({ format: FORMAT_KEYS[code] });
            } else if (sized && !event.altKey) {
                // Ctrl+Shift+> and < step the text size; Ctrl+. and Ctrl+, the decimals
                handled();
                const up = code === 'Period';
                formatSelection(event.shiftKey ? { size: up ? 'larger' : 'smaller' } : { decimals: up ? 'more' : 'less' });
            } else if (!event.altKey && (lower === 'o' || lower === 's')) {
                // Ctrl+O imports CSV; Ctrl+S exports a workbook and Ctrl+Shift+S CSV
                handled();
                if (lower === 'o') importFile();
                else exportSheet(event.shiftKey ? 'csv' : 'workbook');
            } else if (lower === 'a') {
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
            } else if (event.shiftKey && !event.altKey && (code === 'Digit7' || code === 'Minus')) {
                // Ctrl+Shift+7 draws the outline, Ctrl+Shift+- removes the borders, as in other spreadsheets
                handled();
                borderSelection(code === 'Digit7' ? 'outline' : 'none');
            } else if (key === '5' && !event.altKey) {
                // Ctrl+5 toggles strikethrough, as in other spreadsheets
                handled();
                formatSelection({ strike: 'toggle' });
            } else if (key === '+' || key === '=') {
                // Ctrl+= inserts before the selection and Ctrl+Shift+= after it: columns with Alt or when whole columns are
                // selected, rows otherwise (the numpad + inserts before)
                handled();
                change(event.altKey || kind === 'columns' ? 'columns' : 'rows', true, key === '+' && event.shiftKey);
            } else if (key === '-') {
                handled();
                change(event.altKey || kind === 'columns' ? 'columns' : 'rows', false);
            } else if (lower === 'l' && event.shiftKey) {
                // Ctrl+Shift+L filters the active column by the active cell's value, or removes its criterion
                handled();
                const criteria = filterOf()?.criteria ?? {};
                filterBy(criteria[columnName(anchor.column)] === undefined ? undefined : { criterion: '' });
            } else if (key === '\\') {
                handled();
                clearFormat();
            } else if (event.altKey && (key === 'ArrowUp' || key === 'ArrowDown')) {
                // Ctrl+Alt+Up sorts A to Z and Ctrl+Alt+Down Z to A, by the active column
                handled();
                sortArea(key === 'ArrowUp' ? 'ascending' : 'descending');
            } else if (event.altKey && lower === 'w') {
                // Ctrl+Alt+W toggles wrapping
                handled();
                formatSelection({ wrap: 'toggle' });
            } else if (event.altKey && lower === 'l') {
                // Ctrl+Alt+L clears the whole filter
                handled();
                store.set(`${pagePath()}.filter`, {});
            } else if (event.altKey && lower === 'f') {
                // Ctrl+Alt+F freezes the rows above and the columns before the active cell
                handled();
                freezeAt(undefined);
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
        event.clipboardData?.setData('text/plain', cutArea().text);
    };
    /** Copies the selection as a cut and clears its inputs and cell styles; a sheet that is not editable only copies */
    const cutArea = (): Clip => {
        closeEditor(true);
        enterDirty();
        const taken = copyArea(editable());
        clip = taken;
        if (!editable()) return taken;
        clearInputs();
        const box = area();
        for (const [address, cell] of Object.entries(cells())) {
            const place = parseAddress(address);
            if (place === undefined || !isEntry(cell) || place.row < box.top || place.row > box.bottom || place.column < box.left || place.column > box.right) continue;
            setStyle(`${pagePath()}.cells.${address}`, cell, {});
        }
        queueRefresh();
        return taken;
    };
    /** The clipboard as the menu's copy, cut and paste reach it: the system clipboard where the page may use it, else what this sheet copied */
    const toClipboard = (taken: Clip): void => {
        navigator.clipboard?.writeText(taken.text).catch(() => undefined);
    };
    const fromClipboard = (): void => {
        const own = clip?.text;
        const fallback = (): void => {
            if (!disposed && own !== undefined) paste(own);
        };
        if (navigator.clipboard?.readText === undefined) return fallback();
        navigator.clipboard.readText().then((text) => {
            if (!disposed) paste(text);
        }, fallback);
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
    /** The sheet last shown, so a change of the active sheet (by a tab, or by another view) starts at its first cell */
    let shownKey = activeKey();
    const onSheets = (): void => {
        forget();
        if (activeKey() !== shownKey) {
            shownKey = activeKey();
            closeEditor(false);
            dirty = false;
            kind = 'cells';
            anchor = focus = { column: 0, row: 0 };
            for (const map of MAPS) if (editable() && !isEntry(page(map))) store.set(`${pagePath()}.${map}`, {});
        }
        queueRefresh();
    };
    const onShownSheet = (): void => {
        if (own) return;
        const wanted = inputText(read('shownSheet'));
        if (wanted !== activeKey()) showSheet(wanted);
    };
    const onSheetName = (): void => {
        if (own) return;
        renameSheet(read('sheetName'));
    };
    const content = [`${basePath}.sheets`, `${basePath}.sheets.$all`, `${basePath}.activeSheet`];
    const shape = [`${basePath}.headers`, `${basePath}.currency`, `${basePath}.dataRange`, `${basePath}.dataHeader`];
    store.on(content, onSheets);
    /** A record written here or elsewhere: each sourced page moves its rows to follow, then shows the values */
    const onSources = (): void => {
        forget();
        if (!restoring) for (const key of Object.keys(sheets())) reconcile(key);
        queueRefresh();
    };
    store.on([`${basePath}.sources`, `${basePath}.sources.$all`], onSources);
    /** What the person may write changed: the sheet may take edits now, or no more */
    store.on([ACCESS_PATH, `${ACCESS_PATH}.$all`], queueRefresh);
    for (const key of Object.keys(sheets())) reconcile(key);
    store.on(shape, queueRefresh);
    store.on([`${basePath}.sheetName`], onSheetName);
    store.on([`${basePath}.shownSheet`], onShownSheet);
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
        highlight: (value) => highlight(value),
        protect,
        unprotect: (value) => unprotect(value),
        clearHighlights: (value) => clearHighlights(value),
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
        border: borderSelection,
        rowHeight: (value) => sizeSelection('rows', value),
        columnWidth: (value) => sizeSelection('columns', value),
        clear: clearInputs,
        insertRows: (value) => change('rows', true, value === 'after'),
        deleteRows: () => change('rows', false),
        insertColumns: (value) => change('columns', true, value === 'after'),
        deleteColumns: () => change('columns', false),
        copy: () => {
            clip = copyArea(false);
            toClipboard(clip);
        },
        cut: () => toClipboard(cutArea()),
        paste: fromClipboard,
        undoEdit: () => travel(true),
        redoEdit: () => travel(false),
        fill: (value) => {
            if (value === 'down' || value === 'right') fillFrom(value);
        },
        sort: sortArea,
        filter: filterBy,
        clearFilter: () => store.set(`${pagePath()}.filter`, {}),
        freeze: freezeAt,
        export: exportSheet,
        import: (value) => {
            if (typeof value === 'string') importText(value);
            else importFile();
        },
        focus: () => root()?.focus(),
        addSheet,
        deleteSheet,
        renameSheet,
        showSheet
    };

    return {
        onPointerDown,
        onContextMenu,
        onPointerOver,
        onDoubleClick,
        onKeyDown,
        onCopy,
        onCut,
        onPaste,
        dispose: () => {
            disposed = true;
            store.off(content, onSheets);
            store.off(shape, queueRefresh);
            store.off([ACCESS_PATH, `${ACCESS_PATH}.$all`], queueRefresh);
            store.off([`${basePath}.sources`, `${basePath}.sources.$all`], onSources);
            store.off([`${basePath}.sheetName`], onSheetName);
            store.off([`${basePath}.shownSheet`], onShownSheet);
            store.off([`${basePath}.input`], onInput);
            store.off([`${basePath}.style`, `${basePath}.style.$all`], onStyle);
            for (const name of EXPOSED) store.unlink(`${runtime}.${name}`);
            window.removeEventListener('pointerup', onPointerUp);
            delete host.commands;
        }
    };
}
