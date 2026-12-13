/** A cell's style: every key a closed list, drawn from theme tokens */
export interface SheetStyle {
    bold?: boolean;
    italic?: boolean;
    underline?: boolean;
    strike?: boolean;
    wrap?: boolean;
    align?: string;
    valign?: string;
    size?: string;
    color?: string;
    fill?: string;
    format?: string;
    decimals?: number;
    borderTop?: string;
    borderRight?: string;
    borderBottom?: string;
    borderLeft?: string;
}

const TONES = ['accent', 'danger', 'success', 'warning', 'info', 'data1', 'data2', 'data3', 'data4', 'data5', 'data6', 'data7', 'data8'];

/** The values of each style key that takes a closed list */
export const STYLE_VALUES: Readonly<Record<string, readonly string[]>> = {
    align: ['start', 'center', 'end'],
    valign: ['top', 'middle', 'bottom'],
    size: ['sm', 'md', 'lg'],
    color: ['default', 'muted', ...TONES],
    fill: ['none', 'neutral', ...TONES],
    format: ['general', 'number', 'currency', 'percent', 'date', 'text'],
    borderTop: ['thin', 'thick'],
    borderRight: ['thin', 'thick'],
    borderBottom: ['thin', 'thick'],
    borderLeft: ['thin', 'thick']
};

/** The boolean style keys */
export const STYLE_FLAGS = ['bold', 'italic', 'underline', 'strike', 'wrap'] as const;
/** Every style key */
export const STYLE_KEYS: readonly string[] = [...STYLE_FLAGS, ...Object.keys(STYLE_VALUES), 'decimals'];
/** The most decimals a number shows */
export const MAX_DECIMALS = 6;

const isEntry = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);

/** The valid keys of a style, each value checked against its list; anything else is dropped */
export function cleanStyle(value: unknown): SheetStyle {
    if (!isEntry(value)) return {};
    const style: Record<string, unknown> = {};
    for (const flag of STYLE_FLAGS) if (typeof value[flag] === 'boolean') style[flag] = value[flag];
    for (const [key, allowed] of Object.entries(STYLE_VALUES)) {
        const item = value[key];
        if (typeof item === 'string' && allowed.includes(item)) style[key] = item;
    }
    const decimals = value['decimals'];
    if (typeof decimals === 'number' && Number.isInteger(decimals) && decimals >= 0 && decimals <= MAX_DECIMALS) style['decimals'] = decimals;
    return style as SheetStyle;
}

/** A cell's effective style: its column's, then its row's, then its own */
export function effectiveStyle(column: unknown, row: unknown, cell: unknown): SheetStyle {
    return { ...cleanStyle(column), ...cleanStyle(row), ...cleanStyle(cell) };
}

/** The decimals a number format shows when its style sets none */
export const defaultDecimals = (format: string | undefined): number => (format === 'number' || format === 'currency' ? 2 : 0);

/**
 * A style with a format patch applied. A flag's `toggle` flips the flag of `current` (the active cell's effective
 * style); `decimals` `more` and `less` and `size` `larger` and `smaller` step from `current`, and `next` takes the value after `current`'s in its list; `null` or `''` removes a key; invalid values are ignored
 */
export function patchStyle(style: SheetStyle, patch: Readonly<Record<string, unknown>>, current: SheetStyle): SheetStyle {
    const next: Record<string, unknown> = { ...style };
    for (const [key, value] of Object.entries(patch)) {
        if (!STYLE_KEYS.includes(key)) continue;
        if (value === null || value === '') {
            delete next[key];
            continue;
        }
        if ((STYLE_FLAGS as readonly string[]).includes(key)) {
            if (value === 'toggle') next[key] = !(current as Record<string, unknown>)[key];
            else if (typeof value === 'boolean') next[key] = value;
            continue;
        }
        if (key === 'decimals') {
            const now = current.decimals ?? defaultDecimals(current.format);
            const wanted = value === 'more' ? now + 1 : value === 'less' ? now - 1 : value;
            if (typeof wanted === 'number' && Number.isInteger(wanted)) next[key] = Math.min(MAX_DECIMALS, Math.max(0, wanted));
            continue;
        }
        if (key === 'size' && (value === 'larger' || value === 'smaller')) {
            const sizes = STYLE_VALUES['size'] as readonly string[];
            const now = sizes.indexOf(current.size ?? 'md');
            next[key] = sizes[Math.min(sizes.length - 1, Math.max(0, now + (value === 'larger' ? 1 : -1)))];
            continue;
        }
        const list = STYLE_VALUES[key];
        if (value === 'next' && list !== undefined) {
            const now = list.indexOf(String((current as Record<string, unknown>)[key] ?? list[0]));
            next[key] = list[(now + 1) % list.length];
            continue;
        }
        if (typeof value === 'string' && list?.includes(value)) next[key] = value;
    }
    return cleanStyle(next);
}

/** The keys a patch sets or removes, so formatting whole rows or columns can take them off the cells inside */
export const patchedKeys = (patch: Readonly<Record<string, unknown>>): string[] => Object.keys(patch).filter((key) => STYLE_KEYS.includes(key));
