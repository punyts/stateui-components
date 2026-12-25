import { OPEN_NAMES } from './editorPlace.js';

/**
 * The editor's address as its own logic (docs/design/editor-all-stateui.md, 6n; docs/design/magnetic-zoom.md, "Where
 * you are is in the URL"), so Back, Forward, a reload and a shared link go where the person was:
 * - the screen: `/edit/<id>/screens/<name>` once it changes (a bare `/edit/<id>` is the screen the app is on); the board
 *   asks to move it (`go`), pushing an entry for a screen chosen and replacing it as it follows the view;
 * - the board's view: `#x,y,zoom` while it is the person's own and not the board's fit;
 * - what is open: `?open=` with the panel beside the rail and the sheets, as `openShown` names them. Opening one pushes
 *   an entry; closing it right after goes back to the entry before it. A language chosen loads the page again, without
 *   the Appearance sheet open.
 * `addressStep` folds what changed into what the address logic holds (the page's `address` browser effect's answers,
 * Back and Forward, what is open, the board's asks, the language); `addressShown` gives what goes out of it.
 */

/** The panels beside the rail the address names */
const SIDE_NAMES = ['screens', 'connections', 'shared', 'themes'];
/** The sheets the address names */
const SHEET_NAMES = ['share', 'prefs', 'mounts', 'feedback'];
const SCREEN_NAME = /^[a-z][a-z0-9-]*$/;

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

/** The board's view in the address */
export interface AddressView {
    x: number;
    y: number;
    zoom: number;
}

/** Where the person is, as the address says it: the screen, the board's view, what is open, the other query parameters */
export interface AddressPlace {
    screen: string | null;
    view: AddressView | null;
    open: string[];
    query: Record<string, string>;
}

/** What the address logic holds between steps */
export interface AddressHeld {
    app: string;
    /** The address as the logic last read or moved it; null until the page's address is read */
    place: AddressPlace | null;
    /** What the history's entry holds: { opened, before } when it opened something */
    entry: Json;
    /** What is open, as last heard */
    shown: string[];
    /** The language the page was made in (else as first heard), then as last heard */
    language: string | null;
    /** Each source's last value or stamp, to tell what changed; `board` the language the board last showed the app in ('' its own) */
    seen: { read: string; moved: number; go: number; board?: string };
    /** A count that stamps each thing sent out */
    seq: number;
    /** What goes out: the browser effect's request, what to open, the screen shown, the board's address */
    request: Record<string, Json> | null;
    asked: Record<string, Json> | null;
    screen: string;
    board: Record<string, Json> | null;
}

const isRecord = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);

/** What the logic holds before anything is heard */
export function emptyAddress(): AddressHeld {
    return { app: '', place: null, entry: null, shown: [], language: null, seen: { read: '', moved: 0, go: 0 }, seq: 0, request: null, asked: null, screen: '', board: null };
}

/** The place an address of the page names: its path, query and hash as the `address` browser effect answers them */
export function placeOf(address: unknown): AddressPlace {
    const given = isRecord(address) ? address : {};
    const parts = (typeof given['path'] === 'string' ? given['path'] : '').split('/');
    const screen = parts[3] === 'screens' && SCREEN_NAME.test(parts[4] ?? '') ? (parts[4] as string) : null;
    const numbers = (typeof given['hash'] === 'string' ? given['hash'] : '').split(',').map((part) => (part.trim() === '' ? NaN : Number(part)));
    const view = numbers.length === 3 && numbers.every(Number.isFinite) && (numbers[2] as number) > 0 ? { x: numbers[0] as number, y: numbers[1] as number, zoom: numbers[2] as number } : null;
    const query: Record<string, string> = {};
    if (isRecord(given['query'])) for (const [name, value] of Object.entries(given['query'])) if (typeof value === 'string') query[name] = value;
    const asked = (query['open'] ?? '').split(',');
    delete query['open'];
    return { screen, view, open: OPEN_NAMES.filter((name) => asked.includes(name)), query };
}

/** The query of a place, `open` among the other parameters kept, with its commas as they are; '' when it has none */
function queryOf(query: Record<string, string>, open: readonly string[]): string {
    const search = new URLSearchParams(query);
    if (open.length > 0) search.set('open', open.join(','));
    const text = search.toString().replace(/%2C/g, ',');
    return text === '' ? '' : `?${text}`;
}

/** The editor's address of a place */
export function addressOf(app: string, place: AddressPlace): string {
    const view = place.view === null ? '' : `#${Math.round(place.view.x)},${Math.round(place.view.y)},${Number(place.view.zoom.toFixed(3))}`;
    return `/edit/${encodeURIComponent(app)}${place.screen === null ? '' : `/screens/${place.screen}`}${queryOf(place.query, place.open)}${view}`;
}

/** Asks the editor's logic to open what the address names, and to close the rest */
function ask(held: AddressHeld, open: readonly string[]): void {
    held.seq += 1;
    held.asked = { side: open.find((name) => SIDE_NAMES.includes(name)) ?? '', ...Object.fromEntries(SHEET_NAMES.map((name) => [name, open.includes(name)])), at: held.seq };
}

/** The address heard at the start or on Back and Forward: what it opens, the screen, and the board's place */
function arrive(held: AddressHeld, place: AddressPlace, entry: Json, move: boolean): void {
    held.place = place;
    held.entry = entry;
    ask(held, place.open);
    held.screen = place.screen ?? '';
    held.board = { screen: place.screen, view: place.view as unknown as Json, move, at: held.seq };
}

/** Moves the address to a place: a new entry holding `entry` (push), or this one replaced */
function move(held: AddressHeld, place: AddressPlace, push: boolean, entry?: Json): void {
    const before = held.place === null ? '' : addressOf(held.app, held.place);
    held.place = place;
    const after = addressOf(held.app, place);
    if (after === before) return;
    held.seq += 1;
    if (push) held.entry = entry ?? null;
    held.request = { go: after, ...(push && { push: true, entry: entry ?? null }), at: held.seq };
}

/** What is open changed: opening pushes an entry; closing what the last entry opened goes back to the entry before it */
function opened(held: AddressHeld, place: AddressPlace, after: string[]): void {
    const before = held.shown;
    held.shown = after;
    if (after.join() === before.join() || after.join() === place.open.join()) return;
    const added = after.find((name) => !before.includes(name));
    if (added !== undefined) {
        move(held, { ...place, open: after }, true, { opened: added, before: addressOf(held.app, place) });
        return;
    }
    const entry = isRecord(held.entry) ? held.entry : undefined;
    const last = entry !== undefined && typeof entry['opened'] === 'string' ? entry['opened'] : undefined;
    if (last !== undefined && before.includes(last) && !after.includes(last) && entry?.['before'] === addressOf(held.app, { ...place, open: after })) {
        held.place = { ...place, open: after };
        held.seq += 1;
        held.request = { back: true, at: held.seq };
        return;
    }
    move(held, { ...place, open: after }, false);
}

/**
 * One step of the address logic: the app known asks for the page's address; its first answer opens what it names and
 * tells the screen and the board where the person is; Back and Forward (`moved`) do the same; what is open, the board's
 * asks and a language chosen move it
 */
export function addressStep(heldIn: unknown, sources: { app?: unknown; read?: unknown; moved?: unknown; open?: unknown; go?: unknown; language?: unknown; pageLanguage?: unknown; board?: unknown }): AddressHeld {
    const held: AddressHeld = isRecord(heldIn) && isRecord(heldIn['seen']) ? (JSON.parse(JSON.stringify(heldIn)) as AddressHeld) : emptyAddress();
    const app = typeof sources.app === 'string' ? sources.app : '';
    if (app === '') return held;
    if (held.app !== app) {
        // The app known: its address is read
        const fresh = emptyAddress();
        fresh.app = app;
        fresh.seq = held.seq + 1;
        fresh.request = { at: fresh.seq };
        return fresh;
    }
    const read = sources.read === undefined ? '' : JSON.stringify(sources.read);
    if (read !== held.seen.read) {
        held.seen.read = read;
        if (held.place === null && isRecord(sources.read)) arrive(held, placeOf(sources.read), (sources.read['entry'] as Json) ?? null, false);
    }
    if (held.place === null) return held;
    const moved = isRecord(sources.moved) && typeof sources.moved['at'] === 'number' ? sources.moved : undefined;
    if (moved !== undefined && moved['at'] !== held.seen.moved) {
        held.seen.moved = moved['at'] as number;
        const address = isRecord(moved['address']) ? moved['address'] : {};
        arrive(held, placeOf(address), (address['entry'] as Json) ?? null, true);
    }
    const go = isRecord(sources.go) && typeof sources.go['at'] === 'number' ? sources.go : undefined;
    if (go !== undefined && go['at'] !== held.seen.go) {
        held.seen.go = go['at'] as number;
        const place = { ...held.place };
        if ('screen' in go) {
            place.screen = typeof go['screen'] === 'string' && SCREEN_NAME.test(go['screen']) ? go['screen'] : null;
            held.screen = place.screen ?? '';
        }
        if ('view' in go) place.view = isRecord(go['view']) ? (go['view'] as unknown as AddressView) : null;
        move(held, place, go['push'] === true);
    }
    const open = typeof sources.open === 'string' && sources.open !== '' ? sources.open.split(',') : [];
    if (open.join() !== held.shown.join()) opened(held, held.place, open);
    const language = typeof sources.language === 'string' && sources.language !== '' ? sources.language : null;
    if (held.language === null) held.language = typeof sources.pageLanguage === 'string' && sources.pageLanguage !== '' ? sources.pageLanguage : language;
    if (language !== null && language !== held.language) {
        held.language = language;
        move(held, { ...held.place, open: held.place.open.filter((name) => name !== 'prefs') }, false);
    }
    // The board back on the app's own language from another: the address no longer names one, so a reload shows the app's own
    const board = typeof sources.board === 'string' ? sources.board : '';
    if (board !== (held.seen.board ?? '')) {
        const before = held.seen.board ?? '';
        held.seen.board = board;
        if (board === '' && before !== '' && held.place.query['locale'] !== undefined) {
            const query = { ...held.place.query };
            delete query['locale'];
            move(held, { ...held.place, query }, false);
        }
    }
    return held;
}

/**
 * What goes out of the address logic: the `address` browser effect's request, what the address asks to open, the screen
 * it shows, the board's address, and the query the running app's page keeps (what zooming in leaves for)
 */
export function addressShown(heldIn: unknown): { request?: Json; asked?: Json; screen: string; board?: Json; appQuery: string } {
    const held = isRecord(heldIn) && isRecord(heldIn['seen']) ? (heldIn as unknown as AddressHeld) : emptyAddress();
    return {
        ...(held.request !== null && { request: held.request }),
        ...(held.asked !== null && { asked: held.asked }),
        screen: held.screen,
        ...(held.board !== null && { board: held.board }),
        appQuery: held.place === null ? '' : queryOf(held.place.query, [])
    };
}
