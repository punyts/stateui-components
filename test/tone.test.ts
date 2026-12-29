import { readFile, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const components = resolve(import.meta.dirname, '..', 'components');

/** Every component stylesheet, by its path under components */
async function stylesheets(): Promise<string[]> {
    const entries = await readdir(components, { recursive: true });
    return entries.filter((entry) => entry.endsWith('.view.css'));
}

/**
 * The selectors of a stylesheet that test `[tone]` without `[category]`: a `[tone]` is covered when it is written
 * `[tone], [category]` (inside `:is()` or `:not()`), or as `:host([tone]) <rest>` beside `:host([category]) <rest>`
 */
function uncovered(css: string): string[] {
    const found: string[] = [];
    const rest = css.replaceAll('[tone], [category]', '');
    for (const match of rest.matchAll(/[^\s,{}]*\[tone\][^,{]*/g)) {
        const selector = match[0].trim();
        const paired = /^:host\(\[tone\]\)(.*)$/.exec(selector);
        if (paired !== null && css.includes(`:host([category])${paired[1]}`)) continue;
        found.push(selector);
    }
    return found;
}

describe('tone and category', () => {
    it('should give every selector that tests a tone the category as well', async () => {
        // Arrange
        const files = await stylesheets();
        const missing: string[] = [];

        // Act
        for (const file of files) {
            const css = await readFile(join(components, file), 'utf8');
            for (const selector of uncovered(css)) missing.push(`${file}: ${selector}`);
        }

        // Assert
        expect(missing).toEqual([]);
    });

    it('should find a tone selector written without its category', () => {
        // Arrange
        const css = ':host([variant=solid][tone]) .box { color: var(--tone); }\n:host([tone]) .a,\n:host([category]) .a { color: red; }';

        // Act
        const found = uncovered(css);

        // Assert
        expect(found).toEqual([':host([variant=solid][tone]) .box']);
    });
});
