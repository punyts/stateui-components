import { cp, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildComponents, compactCss } from '../scripts/buildComponents.mjs';
import { COMPONENT_GROUPS } from '../src/index.js';

const fixtures = resolve(import.meta.dirname, 'fixtures/components');
const folders: string[] = [];

async function outFolder(): Promise<string> {
    const folder = await mkdtemp(join(tmpdir(), 'stateui-components-'));
    folders.push(folder);
    return join(folder, 'components');
}

// each test builds real component folders, which takes far longer than the default 5 s while the whole suite runs
describe('buildComponents', { timeout: 60_000 }, () => {
    afterEach(async () => {
        for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true, maxRetries: 5 });
    });

    it('should build the fixture component into modules, the German overlay and catalog.json', async () => {
        // Arrange
        const out = await outFolder();

        // Act
        const result = await buildComponents(fixtures, out);

        // Assert
        expect(result.errors).toEqual([]);
        const files = await readdir(out);
        expect(files).toEqual(expect.arrayContaining(['catalog.json', 'index.js', 'probe.js', 'probe.locale.de.json']));
        const catalog = JSON.parse(await readFile(join(out, 'catalog.json'), 'utf8')) as {
            components: { name: string; tag: string; size: string }[];
            locales: string[];
        };
        expect(catalog.components.map(({ name, tag, size }) => ({ name, tag, size }))).toEqual([
            { name: 'orderEditor', tag: 'ui-order-editor', size: 'composite' },
            { name: 'probe', tag: 'ui-probe', size: 'atom' }
        ]);
        expect(catalog.locales).toEqual(['de']);
    });

    it('should write the register helper next to the components folder', async () => {
        // Arrange
        const out = await outFolder();

        // Act
        await buildComponents(fixtures, out);

        // Assert
        const register = await readFile(join(out, '..', 'register.js'), 'utf8');
        expect(register).toContain("from './components/index.js'");
        expect(register).toContain('export function register(window)');
        expect(await readFile(join(out, '..', 'register.d.ts'), 'utf8')).toContain('export declare function register');
    });

    it('should build the package components folder, which has no components yet, without errors', async () => {
        // Arrange
        const out = await outFolder();

        // Act
        const result = await buildComponents(resolve(import.meta.dirname, '../components'), out);

        // Assert
        expect(result.errors).toEqual([]);
        expect(result.catalog.components.every((component) => component.name !== '')).toBe(true);
    }, 30_000);

    describe('with the search keys required', () => {
        /** A temporary copy of the fixture components, with one key taken out of one file */
        async function fixturesWithout(file: string, key: string): Promise<string> {
            const folder = await mkdtemp(join(tmpdir(), 'stateui-components-src-'));
            folders.push(folder);
            const source = join(folder, 'components');
            await cp(fixtures, source, { recursive: true });
            const path = join(source, file);
            const { [key]: _removed, ...rest } = JSON.parse(await readFile(path, 'utf8')) as Record<string, unknown>;
            await writeFile(path, JSON.stringify(rest, null, 4));
            return source;
        }

        it.each([
            ['category', 'atoms/probe/probe.state.json', 'SUI-BUILD-CATEGORY'],
            ['purposes', 'atoms/probe/probe.state.json', 'SUI-BUILD-PURPOSES'],
            ['summary', 'composed/order-editor/order-editor.composed.json', 'SUI-BUILD-SUMMARY']
        ])('should report a component without its %s', async (key, file, code) => {
            // Arrange
            const source = await fixturesWithout(file, key);

            // Act
            const result = await buildComponents(source, await outFolder());

            // Assert
            expect(result.errors.map((error) => [error.code, error.file])).toEqual([[code, file]]);
        });
    });

    it('should name the four grouping folders', () => {
        // Assert
        expect(COMPONENT_GROUPS).toEqual(['atoms', 'molecules', 'composites', 'composed']);
    });
});

describe('compactCss', () => {
    it('should drop the comments, blank lines and indentation and keep every rule', () => {
        // Arrange
        const css = '/* the host */\n:host {\n    display: block;\n}\n\n\n/* two\n   lines */\n.items > * {\n    flex: 1 1 0;\n}\n';

        // Act
        const compact = compactCss(css);

        // Assert
        expect(compact).toBe(':host {\ndisplay: block;\n}\n.items > * {\nflex: 1 1 0;\n}');
    });
});
