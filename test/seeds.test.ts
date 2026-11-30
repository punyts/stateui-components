import { readdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import catalogJson from '../.test-build/real/components/catalog.json';

/** The starter seeds every new owner gets (docs/design/statenet-seed.md, "Seeds"): the demo apps (2) and the showcase (3) */
const SEED_DIRS = ['2', '3'].map((owner) => resolve(import.meta.dirname, '..', '..', 'statenet', 'seed', owner));

/** Every component name placed in a value, under any key */
function placedComponents(value: unknown, names: Set<string>): Set<string> {
    if (Array.isArray(value)) {
        for (const item of value) placedComponents(item, names);
    } else if (value !== null && typeof value === 'object') {
        const record = value as Record<string, unknown>;
        if (typeof record['component'] === 'string') names.add(record['component']);
        for (const item of Object.values(record)) placedComponents(item, names);
    }
    return names;
}

describe('the starter seeds', () => {
    it('should place every component of the catalog in the demo and showcase seeds', async () => {
        // Arrange
        const names = (catalogJson as { components: { name: string }[] }).components.map((component) => component.name);
        const placed = new Set<string>();

        // Act
        for (const dir of SEED_DIRS) {
            for (const entry of await readdir(dir, { recursive: true, withFileTypes: true })) {
                if (entry.isFile() && entry.name.endsWith('.json')) placedComponents(JSON.parse(await readFile(join(entry.parentPath, entry.name), 'utf8')), placed);
            }
        }
        const missing = names.filter((name) => !placed.has(name));

        // Assert
        expect(names.length).toBeGreaterThanOrEqual(75);
        expect(missing).toEqual([]);
    });
});
