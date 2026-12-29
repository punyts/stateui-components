import { readFile, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const components = resolve(import.meta.dirname, '..', 'components');

/** Every component stylesheet, by its path under components */
async function stylesheets(): Promise<string[]> {
    const entries = await readdir(components, { recursive: true });
    return entries.filter((entry) => entry.endsWith('.view.css'));
}

describe('tone and category', () => {
    it('should give every rule that colours a component by tone to its category as well', async () => {
        // Arrange
        const files = await stylesheets();
        const missing: string[] = [];

        // Act
        for (const file of files) {
            const css = await readFile(join(components, file), 'utf8');
            for (const match of css.matchAll(/:host\(\[tone\]\)([^,{]*)/g)) {
                const rest = match[1].trim();
                if (!css.includes(`:host([category]) ${rest}`.trim())) {
                    missing.push(`${file}: :host([tone]) ${rest}`);
                }
            }
        }

        // Assert
        expect(missing).toEqual([]);
    });
});
