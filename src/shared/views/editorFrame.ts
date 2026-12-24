/*
 * The editor's frame and choices as its own logic (docs/design/editor-all-stateui.md, 6d): the sizes the frame offers
 * for its device and the one it has (`frameShown`), and whether the blank app's hint shows (`hintShown`)
 */

/**
 * The common sizes of each device, in CSS pixels, landscape for Desktop and portrait for Tablet and Phone; the first is
 * the device's default. The board fits the frame into the canvas, so a frame keeps its device's shape on any window
 */
export const FRAME_SIZES: Readonly<Record<string, readonly string[]>> = {
    desktop: ['1280x800', '1366x768', '1440x900', '1536x864', '1920x1080', '2560x1440'],
    tablet: ['834x1112', '768x1024', '810x1080', '820x1180', '800x1280', '1024x1366'],
    phone: ['390x844', '360x800', '375x667', '393x852', '412x915', '430x932']
};

/**
 * The frame's sizes as the size picker's options (`1280 × 800`), and the frame among them: one the device does not
 * have (another device's, or none) gives the device's default (`next`). A device not known is Desktop
 */
export function frameShown(size: unknown, frame: unknown): { frames: Record<string, { _label: string }>; next: string } {
    const sizes = FRAME_SIZES[typeof size === 'string' && Object.hasOwn(FRAME_SIZES, size) ? size : 'desktop'] as readonly string[];
    return {
        frames: Object.fromEntries(sizes.map((each) => [each, { _label: each.replace('x', ' × ') }])),
        next: typeof frame === 'string' && sizes.includes(frame) ? frame : (sizes[0] as string)
    };
}

/** What the blank app's hint follows */
export interface HintAsk {
    readonly closed?: unknown;
    readonly chatHidden?: unknown;
    readonly blank?: unknown;
    readonly noScreens?: unknown;
    readonly appView?: unknown;
    readonly tool?: unknown;
}

/**
 * The blank app's hint shows over the frame of a blank app with screens, while the chat is closed, in the Screens view,
 * until closed; it also goes while something is placed, so the drop zones under it show
 */
export function hintShown(ask: HintAsk): { hidden: boolean } {
    return { hidden: ask.closed === true || ask.chatHidden === false || ask.blank !== true || ask.noScreens === true || ask.appView === true || ask.tool === 'place' };
}
