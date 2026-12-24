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
