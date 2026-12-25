/**
 * The editor's Theme view as layers (docs/design/editor-all-stateui.md, stage 5a): each layer a grid of cards of one
 * kind of part, themes or a kind of facet, each card the values it draws. `themeLayers` makes the cards from the theme
 * read (statenet's `GET views/theme`: `appThemes`, and `parts`, each with its values in light at the paths drawn)
 */

type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
type Record_ = Record<string, unknown>;

/** The layers, in the toolbar's order, each with the kind of part it holds */
export const THEME_LAYERS = [
    ['themes', 'theme'],
    ['palettes', 'palette'],
    ['typography', 'typography'],
    ['shapes', 'shape'],
    ['elevation', 'elevation'],
    ['spacing', 'spacing'],
    ['motion', 'motion'],
    ['materials', 'material'],
    ['diagrams', 'diagram'],
    ['presentations', 'presentation']
] as const;

/** The words the cards and the toolbar say, each an input: a layer's title, and the notes of a card */
export const THEME_LAYER_WORDS = [...THEME_LAYERS.map(([layer]) => `title_${layer}`), 'usedBy', 'names', 'namedBy', 'ownValues'] as const;

/** The colour roles a palette card shows with their soft and on colours, in order */
export const THEME_LAYER_ROLES = ['accent', 'secondary', 'tertiary', 'neutral', 'success', 'info', 'warning', 'danger'] as const;

/** The plain colours a palette card shows after the roles: surfaces, text, borders, the focus ring and the backdrop */
export const THEME_LAYER_PLAIN = ['surface.base', 'surface.raised', 'surface.sunken', 'surface.overlay', 'text.base', 'text.muted', 'text.inverse', 'text.disabled', 'border.base', 'border.strong', 'focus', 'backdrop'] as const;

/** How many categorical data colours a palette card shows */
export const THEME_LAYER_DATA = 8;

/** The shadow levels an elevation card shows, in order */
const LEVELS = ['raised', 'overlay', 'modal'] as const;

/** The rings a shadow is drawn as: rectangles growing out to its blur, each faint, so together they fade */
export const SHADOW_RINGS = 4;

/** The most materials a material card shows */
const MOST_MATERIALS = 6;

const isRecord = (value: unknown): value is Record_ => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '');

/** A length in pixels: rem at 16 pixels, px as written; undefined for anything else */
export function pixels(value: unknown): number | undefined {
    if (typeof value === 'number') return value;
    if (typeof value !== 'string') return undefined;
    const number = Number.parseFloat(value);
    if (!Number.isFinite(number)) return undefined;
    return Math.round(value.trim().endsWith('rem') ? number * 16 : number);
}

/** Two hex digits of a channel from 0 to 255 */
const hex2 = (channel: number): string => Math.max(0, Math.min(255, Math.round(channel))).toString(16).padStart(2, '0');

/** A colour as hex: a hex colour as written, an rgb() or rgba() one converted (its alpha kept), else undefined */
export function hexOf(value: unknown): string | undefined {
    if (typeof value !== 'string') return undefined;
    if (/^#[0-9a-fA-F]{3,8}$/.test(value)) return value;
    const match = /rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+))?\s*\)/.exec(value);
    if (match === null) return undefined;
    const alpha = match[4] === undefined ? '' : hex2(Number(match[4]) * 255);
    return `#${hex2(Number(match[1]))}${hex2(Number(match[2]))}${hex2(Number(match[3]))}${alpha}`;
}

/** A colour a card can fill with: the value as hex, else a neutral grey */
const colour = (value: unknown): string => hexOf(value) ?? '#cccccc';

/** The first family of a font stack, or "System sans" for the system's own */
export function fontName(value: unknown): string {
    const first = text(value).split(',')[0]?.replace(/['"]/g, '').trim() ?? '';
    return /^(system-ui|-apple-system|ui-sans-serif)/.test(first) || first === '' ? 'System sans' : first;
}

/** A record key from a part name: never integer-like, only letters, digits and underscores */
const keyOf = (name: string): string => `p_${name.replace(/[^A-Za-z0-9]/g, '_')}`;

/** The surface, raised surface and muted text in each mode, which the shadows are drawn on (`<m>bg`, `<m>rs`, `<m>mu`) */
function surfaces(values: Record_, dark: Record_): Record<string, Json> {
    const out: Record<string, Json> = {};
    for (const [mode, from] of [['l', values], ['d', inDark(values, dark)]] as const) {
        Object.assign(out, { [`${mode}bg`]: colour(from['color.surface.base']), [`${mode}rs`]: colour(from['color.surface.raised']), [`${mode}mu`]: colour(from['color.text.muted']) });
    }
    return out;
}

/** A theme's values in dark: its dark values over its light ones */
const inDark = (values: Record_, dark: Record_): Record_ => ({ ...values, ...dark });

/**
 * The swatches in each mode, light (`l`) and dark (`d`): each role's base (`<m>r<n>`, its hex `<m>x<n>`), soft
 * (`<m>s<n>`) and on (`<m>o<n>`); the plain colours (`<m>p<n>`); the data colours (`<m>k<n>`); and the mode's surface,
 * raised surface, text and muted text the card draws them on (`<m>bg`, `<m>rs`, `<m>tx`, `<m>mu`)
 */
function colours(values: Record_, dark: Record_): Record<string, Json> {
    const out: Record<string, Json> = {};
    for (const [mode, from] of [['l', values], ['d', inDark(values, dark)]] as const) {
        const at = (path: string): string => colour(from[`color.${path}`]);
        THEME_LAYER_ROLES.forEach((role, index) => {
            const base = at(`${role}.base`);
            Object.assign(out, { [`${mode}r${index + 1}`]: base, [`${mode}x${index + 1}`]: base.toUpperCase(), [`${mode}s${index + 1}`]: at(`${role}.soft`), [`${mode}o${index + 1}`]: at(`${role}.on`) });
        });
        THEME_LAYER_PLAIN.forEach((path, index) => { out[`${mode}p${index + 1}`] = at(path); });
        for (let index = 1; index <= THEME_LAYER_DATA; index += 1) out[`${mode}k${index}`] = at(`data.categorical.${index}.base`);
        Object.assign(out, { [`${mode}bg`]: at('surface.base'), [`${mode}rs`]: at('surface.raised'), [`${mode}tx`]: at('text.base'), [`${mode}mu`]: at('text.muted') });
    }
    return out;
}

function type(values: Record_): Record<string, Json> {
    const [display, heading, body, caption] = ['display', 'heading', 'body', 'caption'].map((role, index) => pixels(values[`text.${role}.size`]) ?? [36, 20, 16, 12][index] ?? 16);
    return {
        font: fontName(values['font.family.sans']),
        display: Math.min(display as number, 40),
        heading: Math.min(heading as number, 24),
        body: Math.min(body as number, 16),
        sizes: `${display} · ${heading} · ${body} · ${caption} px`
    };
}

function shape(values: Record_): Record<string, Json> {
    const [small, medium, large] = ['sm', 'md', 'lg'].map((size) => pixels(values[`radius.${size}`]) ?? 0) as [number, number, number];
    return { rs: Math.min(small, 22), rm: Math.min(medium, 22), rl: Math.min(large, 22), radii: `${small} · ${medium} · ${large} px` };
}

/**
 * A shadow's offset, blur, spread and opacity: its first layer, `x y blur spread colour`; none when it has no colour
 * with an alpha
 */
export function shadowOf(value: unknown): { y: number; blur: number; spread: number; alpha: number } | undefined {
    const match = /(-?[\d.]+)(?:px)?\s+(-?[\d.]+)(?:px)?\s+([\d.]+)(?:px)?(?:\s+(-?[\d.]+)(?:px)?)?\s+rgba?\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\)/.exec(text(value));
    if (match === null) return undefined;
    return { y: Number(match[2]), blur: Number(match[3]), spread: Number(match[4] ?? 0), alpha: Number(match[5]) };
}

/** The colour of a shadow's first layer, opaque (its alpha is the rings' opacity), or black */
function shadowColour(value: string): string {
    const found = /rgba?\([^)]*\)|#[0-9a-fA-F]{3,8}\b/.exec(value);
    return (hexOf(found?.[0]) ?? '#000000').slice(0, 7);
}

/**
 * The three shadow levels in each mode, light (`e`) and dark (`n`): each level's rings (`<m><level><ring>` with x, y,
 * w, h, o, r) and its colour (`<m><level>c`); and the light shadows as text (`stext`), with the dark ones after them
 * when dark changes them
 */
function shadows(values: Record_, dark: Record_): Record<string, Json> {
    const out: Record<string, Json> = {};
    const said: Record<string, string[]> = { e: [], n: [] };
    for (const [mode, from] of [['e', values], ['n', inDark(values, dark)]] as const) {
        LEVELS.forEach((level, index) => {
            const value = text(from[`elevation.${level}.shadow`]) || 'none';
            said[mode]?.push(value === 'none' ? 'none' : value.replace(/rgba?\([^)]*\)/g, '').replace(/\s+/g, ' ').trim());
            const shadow = shadowOf(value) ?? { y: 0, blur: 0, spread: 0, alpha: 0 };
            out[`${mode}${index + 1}c`] = shadowColour(value);
            for (let ring = 1; ring <= SHADOW_RINGS; ring += 1) {
                const grow = shadow.blur * (ring / SHADOW_RINGS) * 0.5 + shadow.spread;
                const at = `${mode}${index + 1}${ring}`;
                Object.assign(out, { [`${at}x`]: -grow, [`${at}y`]: shadow.y - grow, [`${at}w`]: 72 + grow * 2, [`${at}h`]: 48 + grow * 2, [`${at}o`]: Math.min(1, shadow.alpha * 0.28), [`${at}r`]: 6 + grow });
            }
        });
    }
    const light = (said['e'] ?? []).join(' / ');
    const night = (said['n'] ?? []).join(' / ');
    // the colours differ when the text does not: dark's rings are drawn in their own colour
    const changed = LEVELS.some((level) => text(values[`elevation.${level}.shadow`]) !== text(inDark(values, dark)[`elevation.${level}.shadow`]));
    return { ...out, stext: changed ? `${light} · dark ${night}` : light };
}

function spacing(values: Record_): Record<string, Json> {
    const factor = Number.parseFloat(text(values['density.factor'])) || 1;
    const steps = [2, 3, 4, 5, 6, 7].map((step) => (pixels(values[`scale.space.${step}`]) ?? 0) * factor);
    return { ...Object.fromEntries(steps.map((step, index) => [`sw${index + 1}`, Math.round(step * 6)])), density: `${factor} · ${steps.map((step) => Math.round(step)).join(' · ')} px` };
}

function motion(values: Record_): Record<string, Json> {
    const ms = (speed: string): number => Number.parseFloat(text(values[`motion.duration.${speed}`])) || 0;
    const easing = text(values['motion.easing.standard']) || 'cubic-bezier(0.4, 0, 0.2, 1)';
    const points = (/cubic-bezier\(([^)]+)\)/.exec(easing)?.[1] ?? '0.4, 0, 0.2, 1').split(',').map(Number);
    const x = (value: number | undefined): string => (8 + (value ?? 0) * 104).toFixed(1);
    const y = (value: number | undefined): string => (72 - (value ?? 0) * 64).toFixed(1);
    const [fast, base, slow] = [ms('fast'), ms('base'), ms('slow')];
    return {
        curve: `M8,72 C${x(points[0])},${y(points[1])} ${x(points[2])},${y(points[3])} 112,8`,
        mf: Math.max(2, fast / 6),
        mb: Math.max(2, base / 6),
        ms: Math.max(2, slow / 6),
        dtext: `${fast} · ${base} · ${slow} ms`
    };
}

function materials(values: Record_, names: readonly unknown[]): Record<string, Json> {
    const out: Record<string, Json> = {};
    for (let index = 0; index < MOST_MATERIALS; index += 1) {
        const name = text(names[index]);
        out[`m${index + 1}`] = name === '' ? 'transparent' : colour(values[`material.${name}.color`]);
        out[`mn${index + 1}`] = name;
    }
    return out;
}

function diagram(values: Record_): Record<string, Json> {
    return Object.fromEntries(
        ['step', 'decision', 'event'].flatMap((slot, index) => [
            [`f${index + 1}`, colour(values[`diagram.${slot}.fill`])],
            [`k${index + 1}`, colour(values[`diagram.${slot}.stroke`])]
        ])
    );
}

/**
 * A presentation's settings as its card says them, component by component (`shared` first): `field: titlePosition
 * inner, variant soft · list: divided`. Property and component names are the vocabulary's, the same in every language
 */
function presentation(values: Record_): Record<string, Json> {
    const lines = new Map<string, string[]>();
    for (const [path, value] of Object.entries(values)) {
        const match = /^presentation\.([^.]+)\.([^.]+)$/.exec(path);
        if (match === null || match[1] === undefined || match[2] === undefined) continue;
        const said = typeof value === 'boolean' ? (value ? match[2] : `no ${match[2]}`) : `${match[2]} ${text(value)}`;
        lines.set(match[1], [...(lines.get(match[1]) ?? []), said]);
    }
    return { ptext: [...lines].map(([component, said]) => `${component}: ${said.join(', ')}`).join(' · ') };
}

/** What a kind of part's card draws from its values */
const DRAWN: Record<string, (values: Record_, part: Record_, dark: Record_) => Record<string, Json>> = {
    theme: (values, _part, dark) => ({ ...colours(values, dark), ...type(values), ...shape(values), ...shadows(values, dark), ...spacing(values) }),
    palette: (values, _part, dark) => colours(values, dark),
    typography: (values) => type(values),
    shape: (values) => shape(values),
    elevation: (values, _part, dark) => ({ ...shadows(values, dark), ...surfaces(values, dark) }),
    spacing: (values) => spacing(values),
    motion: (values) => motion(values),
    material: (values, part) => materials(values, Array.isArray(part['materials']) ? part['materials'] : []),
    diagram: (values) => diagram(values),
    presentation: (values) => presentation(values)
};

const names = (value: unknown): string[] => (Array.isArray(value) ? value.filter((each): each is string => typeof each === 'string') : []);
const listed = (word: string, items: readonly string[]): string => `${word} ${items.join(', ')}`;
/** A facet's name as a theme's note says it: its last segment and its kind, `nord palette` */
const facetSaid = (kind: string, name: string): string => `${name.slice(name.lastIndexOf('.') + 1)} ${kind}`;

/**
 * The cards of each layer from the theme read, by title: a theme's card says the facets it names, else the apps that
 * use it, else that its values are its own, and is marked when the app uses it; a facet's card says the themes that
 * name it, else its summary. Each layer's title with its count is `titles.<layer>`. Nothing read gives empty layers
 */
export function themeLayers(read: unknown, words: Readonly<Record<string, string>>): Record<string, Json> {
    const value = isRecord(read) ? read : {};
    const parts = Array.isArray(value['parts']) ? value['parts'].filter(isRecord) : [];
    const appThemes = new Set(names(value['appThemes']));
    const out: Record<string, Json> = {};
    const titles: Record<string, Json> = {};
    for (const [layer, kind] of THEME_LAYERS) {
        const cards: Record<string, Json> = {};
        const ofKind = parts.filter((part) => part['kind'] === kind).sort((a, b) => text(a['title']).localeCompare(text(b['title'])));
        for (const part of ofKind) {
            const name = text(part['name']);
            const facets = isRecord(part['facets']) ? Object.entries(part['facets']).filter((entry): entry is [string, string] => typeof entry[1] === 'string') : [];
            const namedBy = names(part['namedBy']);
            const usedBy = names(part['usedBy']);
            const summary = text(part['summary']);
            const note =
                kind === 'theme'
                    ? facets.length > 0
                        ? listed(words['names'] ?? '', facets.map(([facetKind, facet]) => facetSaid(facetKind, facet)))
                        : usedBy.length > 0
                          ? listed(words['usedBy'] ?? '', usedBy)
                          : (words['ownValues'] ?? '')
                    : namedBy.length > 0
                      ? listed(words['namedBy'] ?? '', namedBy)
                      : summary.includes(':')
                        ? summary.slice(summary.indexOf(':') + 1).trim()
                        : summary;
            const drawn = DRAWN[kind]?.(isRecord(part['values']) ? part['values'] : {}, part, isRecord(part['dark']) ? part['dark'] : {}) ?? {};
            // a theme that names facets says them in its note, and the apps that use it on a line of its own
            const used = kind === 'theme' && facets.length > 0 && usedBy.length > 0 ? listed(words['usedBy'] ?? '', usedBy) : '';
            cards[keyOf(name)] = { id: keyOf(name), name, label: text(part['title']) || name, note, used, inApp: appThemes.has(name), library: part['source'] === 'library', ...drawn };
        }
        out[layer] = cards;
        titles[layer] = `${words[`title_${layer}`] ?? layer} · ${ofKind.length}`;
    }
    return { ...out, titles };
}

/** The words the drill says, each an input beside the layers' titles */
export const THEME_DRILL_WORDS = [...THEME_LAYERS.map(([layer]) => `title_${layer}`), 'usedBy', 'unused', 'ownValues', 'themeSets', 'thisApp'] as const;

/** The key of a facet choice of the edit panel: its kind and its name, never integer-like, unique among the choices */
const choiceKey = (kind: string, name: string): string => `o_${kind}_${name === '' ? 'own' : name.replace(/[^A-Za-z0-9]/g, '_')}`;

/** A theme's part as the drill draws it: the theme's own values of that kind, titled by the facet it names or as its own */
function partCard(kind: string, theme: Record_, facet: Record_ | undefined, words: Readonly<Record<string, string>>): Record<string, Json> {
    const summary = facet === undefined ? '' : text(facet['summary']);
    const drawn = DRAWN[kind]?.(isRecord(theme['values']) ? theme['values'] : {}, facet ?? theme, isRecord(theme['dark']) ? theme['dark'] : {}) ?? {};
    return {
        id: `p_${kind}`,
        kind,
        label: facet === undefined ? (words['ownValues'] ?? '') : text(facet['title']) || text(facet['name']),
        note: facet === undefined ? (words['themeSets'] ?? '') : summary.includes(':') ? summary.slice(summary.indexOf(':') + 1).trim() : summary,
        ...drawn
    };
}

/**
 * One theme opened from the theme read (`chosen`, a workspace theme's name): its title and note, the card of each of its
 * parts by layer (`parts.<layer>`, one card each, drawn from the theme's own values), and for the part open (`part`, a
 * facet kind) the edit panel: its title, the facets of that kind to choose from with the theme's own values first, the
 * choice the theme holds now (`choice`), and whether the panel hides (`noPart`). Nothing chosen, or a name the read does
 * not hold, gives empty parts and a hidden panel
 */
export function themeDrill(read: unknown, chosen: unknown, part: unknown, words: Readonly<Record<string, string>>): Record<string, Json> {
    const value = isRecord(read) ? read : {};
    const parts = Array.isArray(value['parts']) ? value['parts'].filter(isRecord) : [];
    const theme = parts.find((each) => each['kind'] === 'theme' && each['name'] === chosen);
    const facets = theme !== undefined && isRecord(theme['facets']) ? theme['facets'] : {};
    const byName = new Map(parts.filter((each) => each['kind'] !== 'theme').map((each) => [text(each['name']), each]));
    const out: Record<string, Json> = {};
    for (const [layer, kind] of THEME_LAYERS) {
        if (kind === 'theme') continue;
        out[layer] = theme === undefined ? {} : { [`p_${kind}`]: partCard(kind, theme, byName.get(text(facets[kind])), words) };
    }
    // this app first, then the other apps that use it
    const inApp = Array.isArray(value['appThemes']) && value['appThemes'].includes(chosen);
    const usedBy = theme === undefined ? [] : [...(inApp ? [words['thisApp'] ?? ''] : []), ...names(theme['usedBy'])];
    const open = theme === undefined ? undefined : THEME_LAYERS.find(([, kind]) => kind === part && kind !== 'theme');
    const options: Record<string, Json> = {};
    if (open !== undefined) {
        const [layer, kind] = open;
        options[choiceKey(kind, '')] = { _label: words['ownValues'] ?? '' };
        const ofKind = parts.filter((each) => each['kind'] === kind).sort((a, b) => text(a['title']).localeCompare(text(b['title'])));
        for (const facet of ofKind) options[choiceKey(kind, text(facet['name']))] = { _label: text(facet['title']) || text(facet['name']) };
        return {
            title: text(chosen),
            note: usedBy.length > 0 ? listed(words['usedBy'] ?? '', usedBy) : (words['unused'] ?? ''),
            parts: out,
            partTitle: words[`title_${layer}`] ?? layer,
            options,
            choice: choiceKey(kind, text(facets[kind])),
            noPart: false
        };
    }
    return { title: text(chosen), note: theme === undefined ? '' : usedBy.length > 0 ? listed(words['usedBy'] ?? '', usedBy) : (words['unused'] ?? ''), parts: out, partTitle: '', options, choice: '', noPart: true };
}

/**
 * The write of a facet chosen in the edit panel: a request of the edge's theme route (`action: 'facet'`, at the theme's
 * revision) when `choice` names another facet of the open part's kind than the theme holds, or the theme's own values
 * for one it names; null otherwise, so a part opened or a theme read again writes nothing
 */
export function themeFacetWrite(app: unknown, read: unknown, chosen: unknown, part: unknown, choice: unknown): Record<string, Json> | null {
    const value = isRecord(read) ? read : {};
    const parts = Array.isArray(value['parts']) ? value['parts'].filter(isRecord) : [];
    const theme = parts.find((each) => each['kind'] === 'theme' && each['name'] === chosen);
    const kind = text(part);
    if (typeof app !== 'string' || app === '' || theme === undefined || kind === '' || kind === 'theme' || typeof choice !== 'string') return null;
    const facets = isRecord(theme['facets']) ? theme['facets'] : {};
    const holds = text(facets[kind]);
    const candidates = ['', ...parts.filter((each) => each['kind'] === kind).map((each) => text(each['name']))];
    const picked = candidates.find((name) => choiceKey(kind, name) === choice);
    if (picked === undefined || picked === holds) return null;
    return { app, action: 'facet', theme: text(chosen), facet: kind, name: picked, ...(typeof theme['revision'] === 'number' && { revision: theme['revision'] }) };
}

/** The key of an app theme among the choices of the theme the screens show: never integer-like */
const shownKey = (name: string): string => `s_${name.replace(/[^A-Za-z0-9]/g, '_')}`;

/**
 * The editor rail's Themes panel from the theme read: every theme of the workspace (`rows`), the app's own first in
 * their order (the first its default), each with whether the app includes it, the look and title of the button that
 * takes it in or out (the app keeps one), and whether it can be made the default; the app's themes as the choices of
 * the theme the screens show (`shownOptions`), and the theme `shown` (a choice's key) names, else the default
 * (`shownName`), with its choice's key (`shownKey`)
 */
export function appThemes(read: unknown, shown: unknown, words: Readonly<Record<string, string>>): Record<string, Json> {
    const value = isRecord(read) ? read : {};
    const used = names(value['appThemes']);
    const parts = Array.isArray(value['parts']) ? value['parts'].filter(isRecord) : [];
    const others = parts.filter((each) => each['kind'] === 'theme').map((each) => text(each['name'])).filter((name) => name !== '' && !used.includes(name)).sort();
    const row = (name: string, included: boolean, index: number): Record<string, Json> => ({
        id: name,
        name,
        included,
        includeIcon: included ? 'check' : 'plus',
        includeLook: included ? 'soft' : 'ghost',
        includeTitle: (included ? words['takeOut'] : words['include']) ?? '',
        noToggle: included && used.length < 2,
        note: index === 0 ? (words['isDefault'] ?? '') : '',
        noNote: index !== 0,
        noDefault: !included || index === 0
    });
    const rows = [...used.map((name, index) => row(name, true, index)), ...others.map((name) => row(name, false, -1))];
    const shownOptions: Record<string, Json> = {};
    for (const name of used) shownOptions[shownKey(name)] = { _label: name };
    const shownName = used.find((name) => shownKey(name) === shown) ?? used[0] ?? '';
    return { rows, shownOptions, shownName, shownKey: shownName === '' ? '' : shownKey(shownName) };
}

/**
 * The write of the editor rail's Themes panel: the theme route's `default` for `makeDefault`, else `remove` or `add`
 * for `toggle` as the app includes it or not (the app keeps one), when it still applies; null otherwise. The effect
 * sends it at the revision the editor holds
 */
export function appThemeWrite(app: unknown, read: unknown, makeDefault: unknown, toggle: unknown): Record<string, Json> | null {
    if (typeof app !== 'string' || app === '') return null;
    const value = isRecord(read) ? read : {};
    const used = names(value['appThemes']);
    if (typeof makeDefault === 'string' && makeDefault !== '' && used.indexOf(makeDefault) > 0) return { app, action: 'default', theme: makeDefault };
    if (typeof toggle !== 'string' || toggle === '') return null;
    if (used.includes(toggle)) return used.length > 1 ? { app, action: 'remove', theme: toggle } : null;
    const parts = Array.isArray(value['parts']) ? value['parts'].filter(isRecord) : [];
    return parts.some((each) => each['kind'] === 'theme' && each['name'] === toggle) ? { app, action: 'add', theme: toggle } : null;
}
