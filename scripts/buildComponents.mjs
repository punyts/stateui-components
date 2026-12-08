import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import ts from 'typescript';
import { buildLibrary } from '@punyts/stateui-app/build';
import { RUNTIME_PACKAGES } from '@punyts/stateui-app/core';
import { buildCoreIcons, coreIconsModule, coreIconsTypes } from './core-icons.ts';

/**
 * Drops the comments, blank lines and indentation of a component's CSS: the runtime bundle carries every core
 * component's CSS as text, so these count against its size gate. No component CSS holds a comment marker inside a
 * string
 *
 * @param {string} css
 * @returns {string}
 */
export function compactCss(css) {
    return css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]+/gm, '').replace(/\n{2,}/g, '\n').trim();
}

/** The shared CSS partials a component's `view.css` pulls in with `@include "<name>.css";` */
const SHARED_CSS_DIR = resolve(import.meta.dirname, '../src/shared/css');

/** The shared shape partials a component's `state.json` merges in with `"includes": ["<name>"]` */
const SHARED_SHAPE_DIR = resolve(import.meta.dirname, '../src/shared/shape');

/** The shared base controllers and helpers (every `.ts` file under `src/shared/`) a controller imports as `../shared/<folder>/<file>.js` */
const SHARED_SRC_DIR = resolve(import.meta.dirname, '../src/shared');

/** The `.ts` source files under `folder`, as paths relative to it, leaving out tests and declaration files */
async function sharedSources(folder) {
    const found = [];
    for (const entry of await readdir(folder, { recursive: true, withFileTypes: true })) {
        if (!entry.isFile() || !entry.name.endsWith('.ts')) continue;
        if (entry.name.endsWith('.d.ts') || entry.name.endsWith('.test.ts')) continue;
        found.push(relative(folder, join(entry.parentPath, entry.name)));
    }
    return found.sort();
}

/**
 * Writes every shared source as an ES module under `<registerDir>/shared/`, so a controller built into
 * `<registerDir>/components/` reaches it at `../shared/...`. A controller is transpiled and never type-checked against
 * the component, so the logic worth checking lives in `src/shared/`, which `tsc` does check
 */
async function writeSharedModules(registerDir) {
    for (const file of await sharedSources(SHARED_SRC_DIR)) {
        const text = await readFile(join(SHARED_SRC_DIR, file), 'utf8');
        const output = ts.transpileModule(text, {
            fileName: file,
            compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, newLine: ts.NewLineKind.LineFeed }
        });
        const target = join(registerDir, 'shared', file.replace(/\.ts$/, '.js'));
        await mkdir(dirname(target), { recursive: true });
        await writeFile(target, output.outputText);
    }
}

/** The names of the components a composed tree uses */
function treeComponents(node, found = new Set()) {
    if (Array.isArray(node)) for (const item of node) treeComponents(item, found);
    else if (typeof node === 'object' && node !== null) {
        if (typeof node.component === 'string') found.add(node.component);
        for (const value of Object.values(node)) treeComponents(value, found);
    }
    return found;
}

/**
 * The runtime package rules of the library (docs/design/stateui-runtime-packages.md): every component names its
 * `package`, a composed component is in the package of the latest-loading component its tree uses, or later, and a
 * component's default nodes (a `list`'s `recordList` body) use only components of its own package or one that loads
 * before it, since the runtime loads packages for the components a document names, not for those defaults.
 * Returns one message for each component that breaks them
 */
export function packageProblems(catalog) {
    const order = new Map(RUNTIME_PACKAGES.map((name, index) => [name, index]));
    const packages = new Map(catalog.components.map((entry) => [entry.name, entry.package]));
    const problems = [];
    for (const entry of catalog.components) {
        if (!order.has(entry.package)) {
            problems.push(`${entry.name} names no runtime package: give its file a "package" of ${RUNTIME_PACKAGES.join(', ')}`);
            continue;
        }
        for (const used of treeComponents(entry.shape?.properties)) {
            const usedPackage = packages.get(used);
            if (used !== entry.name && usedPackage !== undefined && order.get(usedPackage) > order.get(entry.package)) {
                problems.push(`${entry.name} is in ${entry.package} but a default node uses ${used} of ${usedPackage}, which loads later`);
            }
        }
        if (entry.tier !== 'composed') continue;
        for (const used of treeComponents(entry.tree)) {
            const usedPackage = packages.get(used);
            if (usedPackage !== undefined && order.get(usedPackage) > order.get(entry.package)) {
                problems.push(`The composed ${entry.name} is in ${entry.package} but its tree uses ${used} of ${usedPackage}, which loads later`);
            }
        }
    }
    return problems;
}

const REGISTER_JS = `import { components } from './components/index.js';

/**
 * Defines every component of the library on the page. StateUI defines elements on the global registry, so \`window\`
 * must be the page's own window; a component that is already defined is returned as it is, so calling twice is safe
 */
export function register(window) {
    if (window.customElements !== globalThis.customElements) {
        throw new Error('register needs the window the page runs in: StateUI defines elements on the global registry');
    }
    return components.map((component) => window.customElements.get(component.tag) ?? component.register());
}
`;

const REGISTER_DTS = `import type { StateUIElement } from '@punyts/stateui';

export declare function register(window: { readonly customElements: CustomElementRegistry }): (typeof StateUIElement)[];
`;

/**
 * Builds the component folder \`sourceDir\` into \`outDir\` with \`buildLibrary\` and writes the \`register(window)\` helper
 * next to it (in the parent of \`outDir\`, so it imports \`./components/index.js\` when \`outDir\` is \`<dist>/components\`)
 *
 * @param {string} sourceDir
 * @param {string} outDir
 * @returns {Promise<import('@punyts/stateui-app/build').BuildResult>}
 */
export async function buildComponents(sourceDir, outDir) {
    const patternsDir = resolve(sourceDir, '../patterns');
    const result = await buildLibrary(resolve(sourceDir), resolve(outDir), {
        cssTransforms: [compactCss],
        cssChecks: [],
        sharedCssDir: SHARED_CSS_DIR,
        sharedShapeDir: SHARED_SHAPE_DIR,
        requireSearchKeys: true,
        ...(existsSync(patternsDir) ? { patternsDir } : {})
    });
    const registerDir = dirname(resolve(outDir));
    await mkdir(registerDir, { recursive: true });
    await writeFile(join(registerDir, 'register.js'), REGISTER_JS);
    await writeFile(join(registerDir, 'register.d.ts'), REGISTER_DTS);
    await mkdir(join(registerDir, 'icons'), { recursive: true });
    await writeFile(join(registerDir, 'icons', 'core.js'), coreIconsModule(await buildCoreIcons()));
    await writeFile(join(registerDir, 'icons', 'core.d.ts'), coreIconsTypes());
    await writeSharedModules(registerDir);
    return result;
}
