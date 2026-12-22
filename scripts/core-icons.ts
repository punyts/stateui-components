import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CORE_ICON_NAMES } from '../src/icons/coreNames.ts';

const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** The icons org's owner number (`SEED_OWNERS.icons` of `@punyts/statenet`) */
const ICONS_OWNER = '7';

/**
 * One path of a core icon: path data, or `{ d, fill?, stroke?, opacity? }` for a path the icon styles on its own (an
 * icon asset's `outline` or `filled` entry)
 */
export type CoreIconPath = string | { readonly d: string; readonly fill?: true; readonly stroke?: false; readonly opacity?: number };

/** The path data of one core icon: an icon asset of the icons org without its type, taxonomy, tags and release */
export interface CoreIcon {
    readonly outline: readonly CoreIconPath[];
    readonly filled?: readonly CoreIconPath[];
}

/**
 * The icons org's seed folder (`statenet/seed/7`): `PUNYTS_ICON_SEED` when set, else `statenet/seed/7` beside this
 * library in the workspace. The seed is committed in statenet, so the folder needs no build
 */
export function findIconSeed(from: string = PACKAGE_ROOT): string {
    const given = process.env['PUNYTS_ICON_SEED'];
    if (given !== undefined && given !== '') return resolve(given);
    let folder = resolve(from);
    for (;;) {
        const candidate = join(folder, 'statenet', 'seed', ICONS_OWNER);
        if (existsSync(join(candidate, 'bundle', 'core.json'))) return candidate;
        const parent = dirname(folder);
        if (parent === folder) throw new Error(`The icons org's seed (statenet/seed/${ICONS_OWNER}/bundle/core.json) is not beside ${from}; clone statenet or set PUNYTS_ICON_SEED`);
        folder = parent;
    }
}

/**
 * Reads the icons org's `core` pack from its seed: every icon it names, with its outline and filled paths. Fails when a
 * name of `CORE_ICON_NAMES` (the icons the components draw) is not in the pack, so nothing a component draws can go
 * missing from the runtime
 */
export async function buildCoreIcons(seedDir: string = findIconSeed()): Promise<Record<string, CoreIcon>> {
    const pack = JSON.parse(await readFile(join(seedDir, 'bundle', 'core.json'), 'utf8')) as { parts?: { assets?: unknown } };
    const names = Array.isArray(pack.parts?.assets) ? (pack.parts.assets as unknown[]).filter((name): name is string => typeof name === 'string') : [];
    const missing = CORE_ICON_NAMES.filter((name) => !names.includes(name));
    if (missing.length > 0) {
        throw new Error(`The icons org's core pack lacks icons the components draw: ${missing.join(', ')}. Run npm run icons:build -w @punyts/stateui-mcp`);
    }
    const icons: Record<string, CoreIcon> = {};
    for (const name of [...names].sort()) {
        const part = JSON.parse(await readFile(join(seedDir, 'asset', `${name}.json`), 'utf8')) as { outline?: CoreIconPath[]; filled?: CoreIconPath[] };
        if (!Array.isArray(part.outline) || part.outline.length === 0) throw new Error(`The core icon "${name}" has no outline paths`);
        icons[name] = Array.isArray(part.filled) ? { outline: part.outline, filled: part.filled } : { outline: part.outline };
    }
    return icons;
}

/**
 * The text of `icons/core.js`: the core pack's icons, as plain data. The icon controller imports it, so the set is part
 * of the compiled library and draws with no request
 */
export function coreIconsModule(icons: Readonly<Record<string, CoreIcon>>): string {
    return [
        "/** Path data of the icons org's core pack: the icons the library's own components draw (embedded from statenet's seed by scripts/core-icons.ts) */",
        `export const CORE_ICONS = ${JSON.stringify(icons)};`,
        ''
    ].join('\n');
}

/** The text of `icons/core.d.ts` */
export function coreIconsTypes(): string {
    return [
        'export type CoreIconPath = string | { readonly d: string; readonly fill?: true; readonly stroke?: false; readonly opacity?: number };',
        '',
        'export interface CoreIcon {',
        '    readonly outline: readonly CoreIconPath[];',
        '    readonly filled?: readonly CoreIconPath[];',
        '}',
        '',
        'export declare const CORE_ICONS: Readonly<Record<string, CoreIcon>>;',
        ''
    ].join('\n');
}
