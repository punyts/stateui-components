/**
 * The screens board as its page's logic (docs/design/editor-all-stateui.md, 6h): every screen of the app a card on a
 * canvas, in rows, the screen worked on live. `boardStep` folds each event into what the board holds (`BoardHeld`): the
 * screens listed, the one worked on, the one chosen in names, the view, the menu open, the write sent, and where the
 * address goes. `boardShown` draws it: the cards, the board's sizes, the menu, the Screens panel's rows, the requests
 * of the screens route and of the kept view, and what the editor follows (the zoom, the screen to zoom into, the cards'
 * places). The cards' places are reckoned from the board's own sizes, never measured.
 */

/** The room between two cards, across and down, in the screens' pixels */
const GAP = 160;
/** The height of a card's head above its screen */
const HEAD = 40;
/** The size of a card's ⋯ and × in names */
const CORNER = 96;
/** How far a card's head and its corner stand in from the screen's edges */
const EDGE = 24;
/** The width of a screen's frame */
const FRAME = 1;
/** The zoom below which every card shows only its name, before a choice */
const NAMES_BELOW_ZOOM = 0.4;
/** The lowest and highest zoom the board's settings take for names alone */
const NAMES_BELOW_RANGE = [0.1, 0.8] as const;
/** The share of the zoom that fits a card below which, before a choice, every card shows only its name */
const NAMES_BELOW_FIT = 0.6;
/** The most screens a row takes */
export const BOARD_COLUMNS_MOST = 10;
const COLUMNS = 5;
const NAME = /^[a-z][a-z0-9-]*$/;

interface Screen {
    name: string;
    title: string;
}
interface Area {
    left: number;
    top: number;
    width: number;
    height: number;
}
interface View {
    x: number;
    y: number;
    zoom: number;
}
interface Box {
    x: number;
    y: number;
    width: number;
    height: number;
}
/** A screens write sent: what it asks, and what follows when it lands */
interface Write {
    seq: number;
    body: Record<string, unknown>;
    /** The screen worked on after it, a press of it, the menu closed, the panel's new name cleared, the order before it */
    choose?: string;
    press?: string;
    closeMenu?: boolean;
    clearNew?: boolean;
    renamed?: { from: string; to: string };
    before?: Screen[];
}
interface Menu {
    for: string;
    title: string;
    name: string;
    confirming: boolean;
    status: string;
}

/** What the board holds */
export interface BoardHeld {
    /** Each source as last folded, as JSON */
    seen: Record<string, string>;
    listed: boolean;
    screens: Screen[];
    start: string | null;
    current: string | null;
    /** The screen worked on when the page opened: where an entry of the address without a screen goes back to */
    first: string | null | undefined;
    selected: string | null;
    names: boolean;
    view: View;
    fitted: boolean;
    placed: boolean;
    /** The view kept on the server: undefined until read, null for none */
    kept: View | null | undefined;
    /** The screen and view the address names, as last heard or written */
    address: { screen: string | null; view: View | null };
    size: [number, number];
    free: Area | null;
    stage: Area | null;
    /** The board page's own size, in its pixels: what the block zones are drawn over */
    page: [number, number];
    columns: number;
    namesBelow: number | null;
    xray: string;
    hover: { path: string; tag: string } | null;
    /** What the inspector places on the live card, and the drop zone under the pointer */
    dropping: Record<string, unknown> | null;
    dropAt: string;
    leftCard: string | null;
    touched: boolean;
    /** The screen the address asked for before the person chose anything, kept when a list without it moved the address on */
    wanted: string | null;
    menu: Menu | null;
    status: string;
    seq: number;
    write: Write | null;
    /** Where the address goes: { screen?, view?, push, at } */
    go: Record<string, unknown> | null;
    /** The view to keep on the server, stamped */
    keep: { place: View; at: number } | null;
    clearNew: number;
}

type Words = Record<string, unknown>;

const isRecord = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const finite = (...values: unknown[]): boolean => values.every((value) => typeof value === 'number' && Number.isFinite(value));
const fill = (line: string, values: Record<string, string | number>): string => line.replace(/\{(\w+)\}/g, (all, name: string) => (values[name] === undefined ? all : String(values[name])));
const said = (words: Words, key: string): string => text(words[key]);
const viewOf = (value: unknown): View | null => (isRecord(value) && finite(value['x'], value['y'], value['zoom']) ? { x: value['x'] as number, y: value['y'] as number, zoom: value['zoom'] as number } : null);
const areaOf = (value: unknown): Area | null => (isRecord(value) && finite(value['left'], value['top'], value['width'], value['height']) ? (value as unknown as Area) : null);

function start(): BoardHeld {
    return {
        seen: {},
        listed: false,
        screens: [],
        start: null,
        current: null,
        first: undefined,
        selected: null,
        names: false,
        view: { x: 0, y: 0, zoom: 1 },
        fitted: false,
        placed: false,
        kept: undefined,
        address: { screen: null, view: null },
        size: [1280, 800],
        free: null,
        stage: null,
        page: [1280, 800],
        columns: COLUMNS,
        namesBelow: null,
        xray: '',
        hover: null,
        dropping: null,
        dropAt: '',
        leftCard: null,
        touched: false,
        wanted: null,
        menu: null,
        status: '',
        seq: 0,
        write: null,
        go: null,
        keep: null,
        clearNew: 0
    };
}

/** The size of the app's screens: the frame chosen (`<width>x<height>`), swapped when it is turned */
export function frameSize(frame: unknown, turned: unknown): [number, number] {
    const [width, height] = typeof frame === 'string' && /^\d+x\d+$/.test(frame) ? frame.split('x').map(Number) : [1280, 800];
    return turned === true ? [height as number, width as number] : [width as number, height as number];
}

const has = (held: BoardHeld, name: string | null): name is string => name !== null && held.screens.some((screen) => screen.name === name);
const indexOf = (held: BoardHeld, name: string): number => Math.max(0, held.screens.findIndex((screen) => screen.name === name));
const lane = (index: number): string => `c${index}`;

/** A card's box on the board, in the screens' pixels: its column across, its row down, its head and screen */
function boxAt(held: BoardHeld, index: number): Box {
    const [width, height] = held.size;
    const column = index % held.columns;
    return { x: column * (width + 2 * FRAME + GAP), y: Math.floor(index / held.columns) * (height + HEAD + GAP), width, height: HEAD + height };
}

/** How much of a card's box is in the area the editor's panels leave free, at the view as it is */
function areaInView(held: BoardHeld, box: Box): number {
    const free = held.free;
    if (free === null) return 0;
    const { x, y, zoom } = held.view;
    const left = x + box.x * zoom;
    const top = y + box.y * zoom;
    const across = Math.min(left + box.width * zoom, free.left + free.width) - Math.max(left, free.left);
    const down = Math.min(top + box.height * zoom, free.top + free.height) - Math.max(top, free.top);
    return across > 0 && down > 0 ? across * down : 0;
}

/** The screen whose card has the most in view, or null when none is; the one worked on keeps a tie */
function mostInView(held: BoardHeld): string | null {
    let most: string | null = null;
    let largest = 0;
    if (has(held, held.current)) {
        largest = areaInView(held, boxAt(held, indexOf(held, held.current)));
        if (largest > 0) most = held.current;
    }
    held.screens.forEach((screen, index) => {
        const area = areaInView(held, boxAt(held, index));
        if (area > largest) {
            largest = area;
            most = screen.name;
        }
    });
    return most;
}

/** The zoom that fits a card into the stage area, never past 100% */
function fitZoom(held: BoardHeld, box: Box): number {
    const stage = held.stage ?? { left: 0, top: 0, width: box.width, height: box.height };
    return Math.max(0.1, Math.min(1, stage.width / box.width, stage.height / box.height));
}

function go(held: BoardHeld, change: Record<string, unknown>, push: boolean): void {
    held.seq += 1;
    held.go = { ...change, push, at: held.seq };
    if ('screen' in change) held.address.screen = change['screen'] as string | null;
    // A screen the person chose: the one the address first asked for no longer holds
    if (push && 'screen' in change) held.wanted = null;
    if ('view' in change) held.address.view = change['view'] as View | null;
}

/** Fits the card worked on, or the first, into the stage area: the board's own fit, which the address leaves out */
function fit(held: BoardHeld): void {
    const index = has(held, held.current) ? indexOf(held, held.current) : 0;
    const box = boxAt(held, index);
    const stage = held.stage ?? { left: 0, top: 0, width: box.width, height: box.height };
    const zoom = fitZoom(held, box);
    held.view = { x: stage.left + (stage.width - box.width * zoom) / 2 - box.x * zoom, y: stage.top + (stage.height - box.height * zoom) / 2 - box.y * zoom, zoom };
    held.fitted = true;
    if (held.address.view !== null) go(held, { view: null }, false);
    settle(held);
}

/** Every card shows only its name below the zoom chosen, or before a choice below the lesser of the two lines */
function settle(held: BoardHeld): void {
    const line = held.namesBelow ?? Math.min(NAMES_BELOW_ZOOM, fitZoom(held, boxAt(held, 0)) * NAMES_BELOW_FIT);
    const names = held.view.zoom < line;
    if (names !== held.names) {
        held.names = names;
        if (!names) held.selected = null;
    }
}

/**
 * Makes a screen the one worked on. A screen chosen pushes an entry of the address; 'follow' (the board following the
 * view) replaces it, and 'history' (Back or Forward) leaves it as it is
 */
function choose(held: BoardHeld, name: string | null, how = ''): void {
    if (!has(held, name)) return;
    held.status = '';
    const moved = name !== held.current;
    held.current = name;
    if (moved && how !== 'history') go(held, { screen: name }, how !== 'follow');
    settle(held);
}

/** Out of names, the screen with the most in view becomes the one worked on */
function followView(held: BoardHeld): void {
    // Before the person does anything, the screen the address asked for stays the one worked on
    if (held.wanted !== null && held.current === held.wanted) return;
    const most = held.names ? null : mostInView(held);
    if (most !== null && most !== held.current) choose(held, most, 'follow');
}

/** Pressing a card: in names it selects the screen, so it shows; the screen becomes the one worked on */
function press(held: BoardHeld, name: string): void {
    // The press that took the live app off this card is the app's own, not a choice of the card
    if (name === held.leftCard) {
        held.leftCard = null;
        return;
    }
    if (held.names) held.selected = name;
    choose(held, name);
}

/** The board opens where it was left (the address's view, else the one kept on the server), or fits the live card */
function place(held: BoardHeld): void {
    if (held.placed || !held.listed || held.kept === undefined || held.stage === null) return;
    held.placed = true;
    const kept = held.address.view ?? held.kept;
    if (kept !== null) {
        held.view = { ...kept };
        held.fitted = false;
        settle(held);
        followView(held);
    } else fit(held);
}

/** The screens listed: the one worked on is the one the address names, else the one the app opens on */
function listed(held: BoardHeld, screens: unknown, opens: unknown): void {
    held.listed = true;
    held.screens = (Array.isArray(screens) ? screens : []).filter(isRecord).map((screen) => ({ name: text(screen['name']), title: text(screen['title']) || text(screen['name']) }));
    held.start = typeof opens === 'string' ? opens : null;
    // Until the person chooses, a later list that holds the screen the address names (one an earlier list lacked) turns to it
    const asked = held.wanted ?? held.address.screen;
    if (!has(held, held.current) || (held.wanted !== null && has(held, held.wanted))) {
        held.current = has(held, asked) ? asked : held.start ?? held.screens[0]?.name ?? null;
    }
    if (held.screens.length === 0) held.current = null;
    if (held.first === undefined) held.first = held.current;
    // A screen the address names that is gone (deleted, renamed, never there) gives way to the one worked on
    if (held.address.screen !== null && held.address.screen !== held.current) go(held, { screen: held.current }, false);
    if (held.selected !== null && !has(held, held.selected)) held.selected = null;
    place(held);
    settle(held);
}

/** The live app moved to another screen itself: that screen becomes the one worked on */
function followed(held: BoardHeld, screen: string): void {
    if (screen === held.current || !has(held, screen)) return;
    // The app opens on its own first screen before it is moved to the one the address asked for: that is not a move
    if (screen === held.start && held.wanted !== null && held.current === held.wanted && has(held, held.wanted)) return;
    if (held.selected !== null) held.selected = screen;
    held.leftCard = held.current;
    held.current = screen;
    if (held.touched) go(held, { screen }, true);
    else if (held.address.screen === null) held.first = screen;
    else go(held, { screen }, false);
}

/** Back or Forward: the screen, and the view, the address names */
function addressMoved(held: BoardHeld, screen: string | null, view: View | null): void {
    held.address = { screen, view };
    const to = screen ?? held.first ?? null;
    if (to !== null && to !== held.current && has(held, to)) choose(held, to, 'history');
    if (!held.placed) return;
    if (view !== null) {
        if (view.x === Math.round(held.view.x) && view.y === Math.round(held.view.y) && view.zoom === Number(held.view.zoom.toFixed(3))) return;
        held.view = { ...view };
        held.fitted = false;
        settle(held);
    } else if (!held.fitted) fit(held);
}

/** One change to the screens, sent through the editor's screens write; one at a time */
function change(held: BoardHeld, body: Record<string, unknown>, after: Omit<Write, 'seq' | 'body'> = {}): void {
    if (held.write !== null) return;
    held.status = '';
    held.seq += 1;
    held.write = { seq: held.seq, body, ...after };
}

function freeName(held: BoardHeld, stem: string): string {
    let name = stem;
    for (let n = 2; has(held, name); n += 1) name = `${stem}-${n}`;
    return name;
}

/** The screens' names with one moved to an index */
function movedTo(held: BoardHeld, name: string, index: number): string[] {
    const order = held.screens.map((screen) => screen.name).filter((other) => other !== name);
    order.splice(Math.max(0, Math.min(index, order.length)), 0, name);
    return order;
}

/** Moves the screens on the board at once; the answer follows, and a refusal puts them back */
function reorder(held: BoardHeld, order: string[], closeMenu = false): void {
    if (order.join() === held.screens.map((screen) => screen.name).join() || held.write !== null) return;
    const before = held.screens;
    held.screens = order.map((name) => before.find((screen) => screen.name === name)).filter((screen): screen is Screen => screen !== undefined);
    change(held, { action: 'order', order }, { before, closeMenu });
}

function openMenu(held: BoardHeld, name: string, confirming: boolean): void {
    const screen = held.screens.find((candidate) => candidate.name === name);
    if (screen === undefined) return;
    held.menu = { for: name, title: screen.title, name, confirming, status: '' };
}

/** What a press in the open menu asks for, of the screen it is open for */
function onMenu(held: BoardHeld, kind: string, value: unknown, words: Words): void {
    const menu = held.menu;
    if (kind === 'menuClosed') {
        held.menu = null;
        return;
    }
    if (menu === null) return;
    if (kind === 'menuTitleText') {
        menu.title = text(value);
        return;
    }
    if (kind === 'menuNameText') {
        menu.name = text(value);
        return;
    }
    const name = menu.for;
    const screen = held.screens.find((candidate) => candidate.name === name);
    if (screen === undefined) {
        held.menu = null;
        return;
    }
    const says = (key: string): void => {
        held.status = said(words, key);
    };
    if (kind === 'menuWorkOn') {
        held.menu = null;
        press(held, name);
    } else if (kind === 'menuTitle') {
        const title = menu.title.trim();
        if (title === '') says('screens_titleRule');
        else if (title !== screen.title) change(held, { action: 'title', name, title }, { closeMenu: true });
    } else if (kind === 'menuName') {
        const to = menu.name.trim();
        if (to === name) return;
        if (!NAME.test(to)) says('screens_nameRule');
        else change(held, { action: 'rename', name, to }, { closeMenu: true, renamed: { from: name, to } });
    } else if (kind === 'menuEarlier' || kind === 'menuLater') {
        held.menu = null;
        reorder(held, movedTo(held, name, indexOf(held, name) + (kind === 'menuEarlier' ? -1 : 1)));
    } else if (kind === 'menuHome') change(held, { action: 'home', name }, { closeMenu: true });
    else if (kind === 'menuCopy') change(held, { action: 'copy', name, to: freeName(held, `${name}-copy`) }, { closeMenu: true });
    else if (kind === 'menuDelete') menu.confirming = true;
    else if (kind === 'menuConfirm') change(held, { action: 'delete', name }, { closeMenu: true, ...(name === held.current ? { choose: '' } : {}) });
    else if (kind === 'menuCancel') held.menu = null;
}

/** What the editor asks: go to a screen, add, rename, copy, make home, delete, or fit the card worked on (its Fit the app) */
function onAsk(held: BoardHeld, ask: string, value: string, words: Words): void {
    const current = held.current;
    if (ask === 'go') {
        if (has(held, value)) press(held, value);
    } else if (ask === 'add') {
        const name = value.trim();
        if (!NAME.test(name)) held.status = said(words, 'screens_nameRule');
        else change(held, { action: 'add', name }, { press: name, clearNew: true });
    } else if (ask === 'rename') {
        const to = value.trim();
        if (current === null || to === current) return;
        if (!NAME.test(to)) held.status = said(words, 'screens_nameRule');
        else change(held, { action: 'rename', name: current, to }, { renamed: { from: current, to } });
    } else if (ask === 'copy') {
        if (current !== null) change(held, { action: 'copy', name: current, to: freeName(held, `${current}-copy`) }, { press: freeName(held, `${current}-copy`) });
    } else if (ask === 'home') {
        if (current !== null) change(held, { action: 'home', name: current });
    } else if (ask === 'delete') {
        // The question is the board's dialog
        if (current !== null) openMenu(held, current, true);
    } else if (ask === 'fit') fit(held);
}

/** The screens write answered: the new list and what follows, or why it was refused */
function written(held: BoardHeld, event: Record<string, unknown>, words: Words): void {
    const write = held.write;
    if (write === null) return;
    held.write = null;
    if (event['state'] === 'ready') {
        const value = isRecord(event['value']) ? event['value'] : {};
        // A screen renamed stays the one worked on, and chosen, under its new name
        const renamed = write.renamed !== undefined && held.current === write.renamed.from;
        if (write.renamed !== undefined && held.selected === write.renamed.from) held.selected = write.renamed.to;
        if (renamed && write.renamed !== undefined) held.current = write.renamed.to;
        if (Array.isArray(value['screens'])) listed(held, value['screens'], value['start']);
        if (renamed && write.renamed !== undefined) go(held, { screen: write.renamed.to }, true);
        if (write.closeMenu === true) held.menu = null;
        if (write.clearNew === true) held.clearNew += 1;
        if (write.press !== undefined) press(held, write.press);
        if (write.choose !== undefined) choose(held, write.choose !== '' && has(held, write.choose) ? write.choose : held.start ?? held.screens[0]?.name ?? null);
        return;
    }
    if (write.before !== undefined) held.screens = write.before;
    const error = isRecord(event['error']) ? event['error'] : {};
    const value = isRecord(error['value']) ? error['value'] : {};
    held.status = error['status'] === 409 ? said(words, 'views_changedElsewhere') : typeof error['status'] === 'number' ? text(value['message']) || said(words, 'inspect_changeRefused') : said(words, 'inspect_requestFailed');
}

/** The events a person makes, after which the live app moving is a step to go back from */
const PERSON = new Set(['press', 'menu', 'deselect', 'canvas', 'add', 'move', 'view', 'pan', 'ask', 'escape']);

/** The screen an event of a card is about: its ⋯ and × send the card's id, its app { app, screen } */
function screenOf(value: unknown): string | null {
    if (typeof value === 'string' && value !== '') return value;
    return isRecord(value) && typeof value['screen'] === 'string' ? value['screen'] : null;
}

const heldOf = (value: unknown): BoardHeld => (isRecord(value) && Array.isArray(value['screens']) ? (structuredClone(value) as unknown as BoardHeld) : start());

/**
 * The board's sources, in the order they are folded: what the editor hands the page (each as an event of its kind)
 * and what its nodes raised (`got.<kind>`, each { value, at })
 */
const SOURCES: readonly [string, (value: unknown) => Record<string, unknown> | null][] = [
    ['frame', (value) => (isRecord(value) ? { ...value, kind: 'size' } : null)],
    ['settings', (value) => (isRecord(value) ? { ...value, kind: 'settings' } : null)],
    ['area', (value) => (isRecord(value) ? { ...value, kind: 'area' } : null)],
    ['address', (value) => (isRecord(value) ? { ...value, kind: 'address' } : null)],
    ['kept', (value) => (isRecord(value) && 'value' in value ? { kind: 'kept', value: value['value'] } : null)],
    ['list', (value) => (isRecord(value) && Array.isArray(value['screens']) ? { ...value, kind: 'list' } : null)],
    ['written', (value) => (isRecord(value) && typeof value['state'] === 'string' ? { ...value, kind: 'written' } : null)],
    ['dropping', (value) => ({ kind: 'dropping', value })],
    ['tool', (value) => (typeof value === 'string' ? { kind: 'tool', value } : null)],
    ['view', (value) => ({ kind: 'view', value })],
    ['pan', (value) => (isRecord(value) ? { kind: 'pan', value } : null)],
    ['escape', (value) => (typeof value === 'number' && value > 0 ? { kind: 'escape' } : null)],
    ['ask', (value) => (isRecord(value) && typeof value['ask'] === 'string' ? { ...value, kind: 'ask' } : null)]
];
/** The sources whose null is an event of its own: what is placed, let go of */
const ENDED_BY_NULL = new Set(['dropping']);
/** What the board's nodes raise, each kept at `got.<kind>` */
export const BOARD_RAISED = ['press', 'menu', 'navigated', 'deselect', 'canvas', 'add', 'move', 'hover', 'dropHover', 'xray', 'menuClosed', 'menuWorkOn', 'menuTitleText', 'menuTitle', 'menuNameText', 'menuName', 'menuEarlier', 'menuLater', 'menuHome', 'menuCopy', 'menuDelete', 'menuConfirm', 'menuCancel'] as const;

/**
 * Folds into what the board holds every source that changed since it last looked, in order: a compute runs once for
 * all the changes of one run of the logic, so each source is an input of its own rather than one event field
 */
export function boardStep(heldValue: unknown, sources: unknown, words: Words): { next: BoardHeld } {
    const held = heldOf(heldValue);
    const given = isRecord(sources) ? sources : {};
    const got = isRecord(given['got']) ? given['got'] : {};
    const all: [string, unknown, (value: unknown) => Record<string, unknown> | null][] = [
        ...SOURCES.map(([name, event]): [string, unknown, (value: unknown) => Record<string, unknown> | null] => [name, given[name], event]),
        ...BOARD_RAISED.map((kind): [string, unknown, (value: unknown) => Record<string, unknown> | null] => [
            `got.${kind}`,
            got[kind],
            (value) => (isRecord(value) ? (kind === 'hover' && isRecord(value['value']) ? { ...value['value'], kind } : { kind, value: value['value'] }) : null)
        ])
    ];
    for (const [name, value, event] of all) {
        const json = JSON.stringify(value ?? null);
        if (held.seen[name] === json) continue;
        held.seen[name] = json;
        // A source let go of is an event too where it ends something: what is placed, once placed, takes its drop zones away
        const made = (value === undefined || value === null) && !ENDED_BY_NULL.has(name) ? null : event(value);
        if (made !== null) fold(held, made, words);
    }
    return { next: held };
}

/** Folds one event of the board into what it holds */
export function boardFold(heldValue: unknown, event: Record<string, unknown>, words: Words): BoardHeld {
    const held = heldOf(heldValue);
    fold(held, event, words);
    return held;
}

function fold(held: BoardHeld, event: Record<string, unknown>, words: Words): void {
    const kind = text(event['kind']);
    const value = event['value'];
    if (PERSON.has(kind) || kind.startsWith('menu')) {
        held.touched = true;
        if (kind !== 'press') held.leftCard = null;
    }
    if (kind.startsWith('menu') && kind !== 'menu') onMenu(held, kind, value, words);
    else if (kind === 'list') listed(held, event['screens'], event['start']);
    else if (kind === 'size') {
        held.size = frameSize(event['frame'], event['turned']);
        if (held.fitted) fit(held);
        else settle(held);
    } else if (kind === 'area') {
        held.free = areaOf(event['free']);
        held.stage = areaOf(event['stage']);
        const page = isRecord(event['page']) ? event['page'] : {};
        if (typeof page['width'] === 'number' && typeof page['height'] === 'number') held.page = [page['width'], page['height']];
        if (held.fitted) fit(held);
        place(held);
    } else if (kind === 'kept') {
        held.kept = viewOf(value);
        place(held);
    } else if (kind === 'address') {
        const screen = typeof event['screen'] === 'string' && event['screen'] !== '' ? event['screen'] : null;
        const view = viewOf(event['view']);
        if (event['move'] === true) addressMoved(held, screen, view);
        else {
            held.address = { screen, view };
            // The first address heard, before the board went anywhere, is the screen asked for until the person chooses one
            if (held.seq === 0) held.wanted = screen;
            // An address heard after the list, before the person chose anything, still names the screen worked on
            if (held.wanted === screen && screen !== null && screen !== held.current && has(held, screen)) {
                choose(held, screen, 'history');
                if (held.fitted) fit(held);
            }
        }
    } else if (kind === 'settings') {
        const columns = Number(event['columns']);
        const below = Number(event['namesBelow']);
        if (Number.isInteger(columns) && columns >= 1 && columns <= BOARD_COLUMNS_MOST) held.columns = columns;
        // Names below a zoom holds once chosen; before a choice the board reckons its own line
        held.namesBelow = event['chosen'] !== false && below >= NAMES_BELOW_RANGE[0] && below <= NAMES_BELOW_RANGE[1] ? below : null;
        settle(held);
    } else if (kind === 'view' || kind === 'pan') {
        const moved = viewOf(value) ?? (kind === 'pan' && isRecord(value) && finite(value['dx'], value['dy']) ? { x: held.view.x + (value['dx'] as number), y: held.view.y + (value['dy'] as number), zoom: held.view.zoom } : null);
        // The view the board itself drew, heard back from the canvas, is no move of the person's
        const same = moved !== null && Math.abs(moved.x - held.view.x) < 0.5 && Math.abs(moved.y - held.view.y) < 0.5 && Math.abs(moved.zoom - held.view.zoom) < 0.0005;
        if (moved === null || !held.placed || same) return;
        // The person moved the board: the screen most in view becomes the one worked on again
        held.wanted = null;
        const view = moved;
        held.view = view;
        held.fitted = false;
        held.seq += 1;
        held.keep = { place: view, at: held.seq };
        go(held, { view: { ...view } }, false);
        settle(held);
        followView(held);
    } else if (kind === 'fit') fit(held);
    else if (kind === 'press' && screenOf(value) !== null) press(held, screenOf(value) as string);
    else if (kind === 'navigated' && screenOf(value) !== null) followed(held, screenOf(value) as string);
    else if (kind === 'menu' && screenOf(value) !== null) openMenu(held, screenOf(value) as string, false);
    else if (kind === 'dropHover') held.dropAt = text(value);
    else if (kind === 'dropping') {
        held.dropping = isRecord(value) && (value['kind'] === 'part' || value['kind'] === 'records') ? { kind: value['kind'] } : null;
        held.dropAt = '';
    }
    else if (kind === 'deselect' || kind === 'canvas' || kind === 'escape') held.selected = null;
    else if (kind === 'add') {
        const name = freeName(held, 'home');
        change(held, { action: 'add', name }, { choose: name });
    } else if (kind === 'move' && isRecord(value)) {
        const column = Number(text(value['to']).slice(1));
        const index = Number(value['index']);
        if (typeof value['key'] === 'string' && Number.isInteger(column) && Number.isInteger(index)) reorder(held, movedTo(held, value['key'], index * held.columns + column));
    } else if (kind === 'ask') onAsk(held, text(event['ask']), text(value), words);
    else if (kind === 'written') written(held, event, words);
    else if (kind === 'hover') {
        const path = text(event['path']);
        if (path !== '' && held.hover?.path !== path) held.hover = { path, tag: `${text(event['component'])} · ${path.slice(path.lastIndexOf('.') + 1)}` };
    } else if (kind === 'tool' && value !== 'select' && value !== 'place') held.hover = null;
    else if (kind === 'xray') held.xray = text(value);
}

/** What the board draws from beside what it holds: the editor's tool, layers, selection, placing and Code mode */
export interface BoardContext {
    app: string;
    editing: boolean;
    tool: string;
    layers: Record<string, unknown>;
    mark: unknown;
    codeMode: string;
    space: boolean;
    /** The zones of a library block placed on the board: the whole of it, or the gaps between the screens; '' for none */
    blockZones: string;
}

/**
 * The zones of a library block on the board, in the board page's pixels (the view's offset and zoom over the cards'
 * places): one over the area the editor's panels leave free (a theme, a logic module, a dataset the screen shows no
 * records for), or one before the first card and one after each (a screen), in the room between them. Each says where
 * a block dropped there goes (`at`)
 */
function blockZonesOf(held: BoardHeld, context: BoardContext, words: Words): Record<string, unknown>[] {
    if (context.blockZones !== 'board' && context.blockZones !== 'gaps') return [];
    const free = held.free ?? { left: 0, top: 0, width: held.page[0], height: held.page[1] };
    const whole = (label: string, at: Record<string, unknown>): Record<string, unknown>[] => [{ id: 'whole', x: free.left + 12, y: free.top + 12, width: Math.max(0, free.width - 24), height: Math.max(0, free.height - 24), labelX: free.left + 24, labelY: free.top + 24, label, at, tagSize: 13 }];
    if (context.blockZones === 'board') return whole(said(words, 'zone_app'), {});
    if (held.screens.length === 0) return whole(said(words, 'zone_first'), { first: true });
    const { x, y, zoom } = held.view;
    const zone = (id: string, box: Box, left: number, label: string, at: Record<string, unknown>): Record<string, unknown> => ({
        id,
        x: Number((x + left * zoom).toFixed(2)),
        y: Number((y + box.y * zoom).toFixed(2)),
        labelX: Number((x + left * zoom + 8).toFixed(2)),
        labelY: Number((y + box.y * zoom + 8).toFixed(2)),
        width: Number((GAP * 0.6 * zoom).toFixed(2)),
        height: Number((box.height * zoom).toFixed(2)),
        label,
        at,
        tagSize: 13
    });
    const first = boxAt(held, 0);
    return [
        zone('first', first, first.x - GAP * 0.8, said(words, 'zone_first'), { first: true }),
        ...held.screens.map((screen, at) => {
            const box = boxAt(held, at);
            return zone(`after-${screen.name}`, box, box.x + box.width + 2 * FRAME + GAP * 0.2, fill(said(words, 'zone_after'), { screen: screen.title || screen.name }), { after: screen.name });
        })
    ];
}

const LAYER_XRAYS = ['layout', 'data', 'logic'];

/** The live card's marks: the selection outlined solid, the part under the pointer dashed with its layout */
function marksOf(held: BoardHeld, mark: unknown): Record<string, unknown>[] {
    const unit = 1 / (held.view.zoom || 1);
    const size = (value: number): number => Number((value * unit).toFixed(2));
    const chip = (tag: string): Record<string, number> => {
        const height = 18;
        return { tagSize: size(11), tagWidth: size(Math.ceil(tag.length * 6.4) + 10), tagHeight: size(height), tagTop: size(-height), tagTextX: size(5), tagTextY: size(-5), tagRadius: 0 };
    };
    const selected = isRecord(mark) && typeof mark['path'] === 'string' ? { path: mark['path'], tag: text(mark['tag']) } : null;
    const list: Record<string, unknown>[] = [];
    if (selected !== null) list.push({ path: selected.path, tag: selected.tag, strokeWidth: size(2), dash: [], ...chip(selected.tag) });
    const hover = held.hover;
    if (hover !== null && !(selected !== null && hover.path === selected.path)) list.push({ path: hover.path, tag: hover.tag, strokeWidth: size(1), dash: [size(4), size(3)], ...chip(hover.tag), layout: true });
    return list;
}

/** The cards, one per screen, or the one Add a screen card of an app with none */
function tiles(held: BoardHeld, context: BoardContext, words: Words): Record<string, unknown>[] {
    const [width, height] = held.size;
    const plain = { measure: [], noBoxes: true, noInspect: true, marks: [], xray: '', focus: '', noXray: true, overlayZoom: 1, drop: {}, dropAt: '', viewBox: { x: 0, y: 0, width, height } };
    if (held.screens.length === 0) {
        return [{ id: '-add', app: context.app, title: said(words, 'screens_addFirst'), note: '', live: false, active: false, width, height, ...plain, column: lane(0), row: 0, add: true, noAdd: false, noHead: true, noCode: true, mode: 'preview', noMore: true, noClose: true, moreLabel: '', closeLabel: '' }];
    }
    const selecting = context.tool === 'select' || context.tool === 'place';
    const dropping = held.dropping;
    return held.screens.map((screen, index) => {
        const live = context.editing && screen.name === held.current && (!held.names || held.selected === screen.name);
        const boxes = live && context.layers['boxes'] === true;
        const xray = live ? LAYER_XRAYS.find((layer) => context.layers[layer] === true) ?? '' : '';
        const inspecting = live && (selecting || context.tool === 'move') && xray === '';
        return {
            id: screen.name,
            app: context.app,
            title: screen.title,
            note: live ? `${width} × ${height}` : '',
            live,
            active: live,
            width,
            height,
            measure: boxes || inspecting ? 'screen' : [],
            noBoxes: !boxes,
            noInspect: !inspecting,
            marks: inspecting ? marksOf(held, context.mark) : [],
            xray,
            focus: xray === '' ? '' : held.xray,
            noXray: xray === '',
            overlayZoom: xray === '' ? 1 : 0.667,
            drop: inspecting && dropping !== null ? { ...dropping, unit: Number((1 / (held.view.zoom || 1)).toFixed(4)) } : {},
            dropAt: inspecting && dropping !== null ? held.dropAt : '',
            viewBox: { x: 0, y: 0, width, height },
            column: lane(index % held.columns),
            row: Math.floor(index / held.columns),
            add: false,
            noAdd: true,
            noHead: held.names,
            noCode: !live || held.names,
            mode: live && context.codeMode === 'code' ? 'code' : 'preview',
            noMore: !held.names,
            noClose: !(held.names && held.selected === screen.name),
            moreLabel: fill(said(words, 'screens_more'), { name: screen.title }),
            closeLabel: said(words, 'screens_namesOnly')
        };
    });
}

/** The board's own sizes: a column as wide as a screen and its frame, a card's row its head, screen and gap */
function boardTheme(held: BoardHeld): Record<string, unknown> {
    const [width, height] = held.size;
    const card = height + HEAD + GAP;
    const rows = Math.ceil(Math.max(1, held.screens.length) / held.columns);
    return {
        board: { column: `${width + 2 * FRAME}px`, card: `${card}px`, gap: `${held.names ? HEAD + GAP : GAP}px`, height: `${rows * card}px` },
        space: { gap: { md: `${GAP}px` } },
        border: { width: { thin: `${FRAME}px` } },
        embed: { radius: '0px' },
        size: { control: { lg: `${CORNER}px` }, icon: { lg: `${Math.round(CORNER / 2)}px` } },
        panel: { padding: `0px ${EDGE}px`, border: { width: '0px' } },
        ...(held.names ? { text: { title: { size: `${Math.round(20 / Math.max(0.01, held.view.zoom))}px` } } } : {})
    };
}

/** What the board shows and asks, from what it holds */
export function boardShown(heldValue: unknown, contextValue: unknown, words: Words): Record<string, unknown> {
    const held = isRecord(heldValue) && Array.isArray(heldValue['screens']) ? (heldValue as unknown as BoardHeld) : start();
    const raw = isRecord(contextValue) ? contextValue : {};
    const context: BoardContext = {
        app: text(raw['app']),
        editing: raw['editing'] !== false,
        tool: text(raw['tool']) || 'use',
        layers: isRecord(raw['layers']) ? raw['layers'] : {},
        mark: raw['mark'],
        codeMode: text(raw['codeMode']),
        space: raw['space'] === true,
        blockZones: text(raw['blockZones'])
    };
    const zones = blockZonesOf(held, context, words);
    const used = Math.min(held.columns, Math.max(1, held.screens.length));
    const menu = held.menu;
    const menuScreen = menu === null ? undefined : held.screens.find((screen) => screen.name === menu.for);
    const index = menu === null ? 0 : indexOf(held, menu.for);
    const title = menuScreen?.title ?? '';
    const write = held.write;
    const places = Object.fromEntries(held.screens.map((screen, at) => [screen.name, boxAt(held, at)]));
    return {
        tiles: tiles(held, context, words),
        zoneRects: zones,
        noZones: zones.length === 0,
        zonesBox: { x: 0, y: 0, width: held.page[0], height: held.page[1] },
        lanes: Object.fromEntries(Array.from({ length: used }, (_, at) => [lane(at), { _title: '' }])),
        names: held.names,
        theme: boardTheme(held),
        view: held.view,
        hand: context.space || context.tool === 'move',
        menu: {
            open: menu !== null,
            label: fill(said(words, 'screens_menu'), { name: title }),
            workOn: fill(said(words, 'screens_workOn'), { name: title }),
            title: menu?.title ?? '',
            name: menu?.name ?? '',
            question: fill(said(words, 'screens_deleteConfirm'), { name: title }),
            status: menu === null ? '' : held.status,
            noStatus: menu === null || held.status === '',
            confirming: menu?.confirming === true,
            notConfirming: menu?.confirming !== true,
            noEarlier: index <= 0,
            noLater: index >= held.screens.length - 1,
            noHome: menu !== null && menu.for === held.start
        },
        // The editor's Screens panel
        rows: Object.fromEntries(held.screens.map((screen) => [screen.name, {
            id: screen.name,
            name: screen.name,
            title: screen.title,
            note: screen.name === held.start ? `${screen.name} · ${said(words, 'screens_isHome')}` : screen.name,
            current: screen.name === held.current
        }])),
        current: held.current ?? '',
        isHome: held.current !== null && held.current === held.start,
        notHome: !(held.current !== null && held.current === held.start),
        status: held.status,
        noStatus: held.status === '',
        noScreens: held.listed && held.screens.length === 0,
        unplaced: !held.placed,
        columns: held.columns,
        namesBelow: held.namesBelow ?? NAMES_BELOW_ZOOM,
        clearNew: held.clearNew,
        // What the editor and its page follow
        go: held.go,
        zoom: held.view.zoom,
        pick: held.selected ?? mostInView(held) ?? held.current ?? '',
        selected: held.selected ?? '',
        places,
        write: write === null ? null : { app: context.app, ...write.body, at: write.seq },
        keep: held.keep === null ? null : { app: context.app, view: 'screens', place: held.keep.place, at: held.keep.at }
    };
}
