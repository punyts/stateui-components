/*
 * The editor's canvas and views as its own logic (docs/design/editor-all-stateui.md, 6o): what the editor's panels leave
 * of the window, measured as the boxes of its stage's children (a panel's `boxes`), where the board and Statenet show,
 * the frame the board draws, the zoom the zoom control says, which view's page shows, what the chat says the view is,
 * and how much room the window has
 */

/** A box in pixels from the stage's top left */
export interface CanvasBox {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}

/** An area of the window: where it starts and how big it is */
export interface CanvasArea {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
}

/** What each edge of the window has covered, in pixels */
export interface CanvasInset {
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
    readonly left: number;
}

/** The editor's views, in the selector's order; Theme, Logic and Locale have no zoom of their own */
export const CANVAS_VIEWS = ['screens', 'statenet', 'theme', 'components', 'logic', 'locale'] as const;
const NO_BOARD = ['theme', 'logic', 'locale'];
/** The layers a chip names in the chat while on, in the Screens view */
const LAYERS = ['layout', 'data', 'logic', 'boxes'];
/** The panels beside the rail that open over the canvas: the stage area leaves them out */
const BESIDE_RAIL = ['screens', 'connections', 'shared', 'inspector'];
/** Below this width the rail runs along the top; below this height the wide rail folds its layers; below this width the chat has no model menu */
const NARROW = 760;
const SHORT = 748;
const PHONE = 480;
const GAP = 24;

/** What the canvas follows */
export interface CanvasSources {
    readonly boxes?: unknown;
    readonly sidePanel?: unknown;
    readonly sideHidden?: unknown;
    readonly view?: unknown;
    readonly frame?: unknown;
    readonly turned?: unknown;
    readonly boardZoom?: unknown;
    readonly statenetLook?: unknown;
    readonly componentsLook?: unknown;
    readonly led?: unknown;
    readonly words?: unknown;
    readonly layers?: unknown;
    readonly models?: unknown;
}

/** What the canvas shows; a field is absent while what it comes from is not known yet */
export interface CanvasShown {
    readonly area?: { free: CanvasArea; stage: CanvasArea; page: { width: number; height: number } };
    readonly inset?: CanvasInset;
    readonly statenetInset?: CanvasInset;
    readonly boardFrame: { frame: string; turned: false };
    readonly zoom?: string;
    readonly boardHidden: boolean;
    readonly statenetHidden: boolean;
    readonly themeHidden: boolean;
    readonly componentsHidden: boolean;
    readonly logicHidden: boolean;
    readonly localeHidden: boolean;
    readonly notScreensView: boolean;
    readonly noBoard: boolean;
    readonly appView: boolean;
    readonly noBack: boolean;
    readonly contextItems: Record<string, { text: string }>;
    readonly isNarrow?: boolean;
    readonly isShort?: boolean;
    readonly notShort?: boolean;
    readonly narrowHidden?: boolean;
    readonly wideHidden?: boolean;
    readonly noModels?: boolean;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isBox = (value: unknown): value is CanvasBox =>
    isRecord(value) && ['x', 'y', 'width', 'height'].every((key) => typeof value[key] === 'number');

/**
 * Where the board can show without the editor's panels covering it: right of the rail, below the corners, above the chat
 * bar and the zoom. With `beside` it also leaves out a panel beside the rail that runs down the side; without, it is the
 * stage area, which those panels cover rather than shrink
 */
export function freeArea(children: Readonly<Record<string, CanvasBox>>, page: { width: number; height: number }, sidePanel: string, beside: boolean): CanvasArea {
    const rail = children['railTop'] ?? children['rail'];
    const upright = rail !== undefined && rail.height > rail.width;
    const corner = children['nameCorner'];
    const bar = children['chatBar'];
    const zoom = children['zoom'];
    const library = beside && BESIDE_RAIL.includes(sidePanel) ? children[sidePanel] : undefined;
    const left = library !== undefined && library.height > page.height / 2 && library.x < page.width / 2
        ? library.x + library.width + GAP
        : rail !== undefined && upright ? rail.x + rail.width + GAP : GAP;
    const top = Math.max(corner ? corner.y + corner.height : 0, rail !== undefined && !upright ? rail.y + rail.height : 0) + GAP + 8;
    const bottom = Math.min(bar ? bar.y : page.height, zoom ? zoom.y : page.height) - GAP;
    return { left, top, width: Math.max(1, page.width - GAP - left), height: Math.max(1, bottom - top) };
}

/** What an area leaves covered at each edge of the page */
function insetOf(area: CanvasArea, page: { width: number; height: number }): CanvasInset {
    return { top: area.top, left: area.left, right: Math.max(0, page.width - area.left - area.width), bottom: Math.max(0, page.height - area.top - area.height) };
}

/** The zoom a canvas page reports, as the zoom control says it */
function zoomOf(value: unknown): string | undefined {
    const zoom = typeof value === 'number' ? value : isRecord(value) && typeof value['zoom'] === 'number' ? value['zoom'] : undefined;
    return zoom === undefined || !Number.isFinite(zoom) ? undefined : `${Math.round(zoom * 100)}%`;
}

/**
 * The editor's canvas from the boxes of its stage's children (`{ width, height, children }`): the board's areas and
 * what they leave covered, Statenet's inset with the side panel open over it, the frame the board draws (turned, its
 * sides swap), the zoom of the view's canvas (the board's in the views without one), the pages hidden but the view's,
 * whether the way back to Statenet shows (`led`, the view a card of Statenet led to, by name), the chips that say the view and
 * the layers on in the chat, and the window's room: narrow, short, and too narrow for the model menu
 */
export function canvasShown(sources: CanvasSources): CanvasShown {
    const view = typeof sources.view === 'string' && (CANVAS_VIEWS as readonly string[]).includes(sources.view) ? sources.view : 'screens';
    const words = isRecord(sources.words) ? sources.words : {};
    const word = (key: string): string => (typeof words[key] === 'string' ? (words[key] as string) : key);
    const layers = isRecord(sources.layers) ? sources.layers : {};
    const [width, height] = typeof sources.frame === 'string' && /^\d+x\d+$/.test(sources.frame) ? sources.frame.split('x').map(Number) as [number, number] : [1280, 800];
    const zoom = zoomOf(view === 'statenet' ? sources.statenetLook : view === 'components' ? sources.componentsLook : sources.boardZoom);
    const shown: Record<string, unknown> = {
        boardFrame: { frame: sources.turned === true ? `${height}x${width}` : `${width}x${height}`, turned: false },
        ...(zoom !== undefined && { zoom }),
        ...Object.fromEntries(CANVAS_VIEWS.map((name) => [`${name === 'screens' ? 'board' : name}Hidden`, name !== view])),
        notScreensView: view !== 'screens',
        noBoard: NO_BOARD.includes(view),
        appView: view !== 'screens',
        noBack: sources.led !== view,
        contextItems: {
            view: { text: word(`view_${view}`) },
            ...(view === 'screens' ? Object.fromEntries(LAYERS.filter((name) => layers[name] === true).map((name) => [name, { text: word(`layer_${name}`) }])) : {})
        }
    };
    const boxes = isRecord(sources.boxes) ? sources.boxes : {};
    if (typeof boxes['width'] !== 'number' || typeof boxes['height'] !== 'number' || boxes['width'] < 1) return shown as unknown as CanvasShown;
    const page = { width: boxes['width'], height: boxes['height'] };
    const children = Object.fromEntries(Object.entries(isRecord(boxes['children']) ? boxes['children'] : {}).filter(([, box]) => isBox(box))) as Record<string, CanvasBox>;
    const sidePanel = typeof sources.sidePanel === 'string' ? sources.sidePanel : '';
    const free = freeArea(children, page, sidePanel, true);
    const inset = insetOf(free, page);
    const statenet = { top: inset.top, right: inset.right, bottom: inset.bottom, left: inset.left };
    const side = sources.sideHidden === false ? children['side'] : undefined;
    if (side !== undefined) {
        // Across the window (a sheet along the bottom), or at one side
        if (side.width >= page.width * 0.9) statenet.bottom = Math.max(statenet.bottom, page.height - side.y);
        else if (side.x + side.width / 2 > page.width / 2) statenet.right = Math.max(statenet.right, page.width - side.x);
        else statenet.left = Math.max(statenet.left, side.x + side.width);
    }
    const narrow = page.width < NARROW;
    const short = page.height < SHORT;
    const models = isRecord(sources.models) ? Object.keys(sources.models).length : 0;
    return {
        ...shown,
        area: { free, stage: freeArea(children, page, sidePanel, false), page },
        inset,
        statenetInset: statenet,
        isNarrow: narrow,
        isShort: short,
        notShort: !short,
        narrowHidden: !narrow,
        wideHidden: narrow || view !== 'screens',
        noModels: models < 2 || page.width < PHONE
    } as unknown as CanvasShown;
}
