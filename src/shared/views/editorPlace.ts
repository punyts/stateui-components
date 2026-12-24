/** What the editor's address names as open, in this order: the panel beside the rail, then the sheet */
export const OPEN_NAMES = ['screens', 'connections', 'shared', 'themes', 'share', 'prefs', 'mounts', 'feedback'] as const;

const SHEETS = ['share', 'prefs', 'mounts', 'feedback'] as const;

/**
 * What is open in the editor, as its address names it (`?open=`): the side panel when the address can name it (the
 * inspector it cannot), then each sheet shown, joined with commas in `OPEN_NAMES`' order. `hidden` holds each sheet's
 * hidden flag; one not `false` is closed
 */
export function openShown(side: unknown, hidden: Record<string, unknown>): { open: string } {
    const open = OPEN_NAMES.filter((name) => ((SHEETS as readonly string[]).includes(name) ? hidden[name] === false : side === name));
    return { open: open.join(',') };
}

/**
 * The model of the agent's next request, from the one kept in this browser: kept when it is still one of `models` (the
 * model menu's options, by id), else the first of them; `''` when there are none
 */
export function keptModel(kept: unknown, models: unknown): { model: string } {
    const ids = models !== null && typeof models === 'object' && !Array.isArray(models) ? Object.keys(models) : [];
    return { model: typeof kept === 'string' && ids.includes(kept) ? kept : (ids[0] ?? '') };
}

/** A read of a value kept in this browser, as a `kept` browser effect takes it */
interface KeptRead {
    readonly key: string;
    readonly read: true;
    readonly narrow?: boolean;
}

/**
 * What the editor reads of what it kept in this browser, once it knows its app: the frame of the app (read again when
 * the window turns narrow or wide, whose device it starts on while none is kept), the layers, the model of the agent's
 * next request, the mode of the app's screens and the screens board's settings (screens in a row, names below a zoom). Each is null while there is no app
 */
export function keptReads(app: unknown, narrow: unknown): { frame: KeptRead | null; layers: KeptRead | null; model: KeptRead | null; mode: KeptRead | null; board: KeptRead | null; view: KeptRead | null } {
    if (typeof app !== 'string' || app === '') return { frame: null, layers: null, model: null, mode: null, board: null, view: null };
    return {
        frame: { key: `magnetic.frame.${app}`, read: true, narrow: narrow === true },
        layers: { key: 'magnetic.layers', read: true },
        model: { key: 'magnetic.model', read: true },
        mode: { key: `magnetic.screensMode.${app}`, read: true },
        board: { key: 'magnetic.board', read: true },
        view: { key: `magnetic.editorView.${app}`, read: true }
    };
}
