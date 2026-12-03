import { pathAt, pathStep, placeOf, scanJson } from './jsonScan.js';

const TEXT = '{\n    "root": {\n        "component": "panel",\n        "children": { "hero": { "_text": "Hi" } },\n        "items": [1, true]\n    }\n}';

describe('scanJson', () => {
    it('should give every value its path, offsets and first line', () => {
        // Arrange and Act
        const { places } = scanJson(TEXT);
        const byPath = new Map(places.map((place) => [place.path, place]));

        // Assert
        expect(byPath.get('$')).toMatchObject({ start: 0, end: TEXT.length, line: 0 });
        expect(byPath.get('$.root.component')?.line).toBe(2);
        expect(TEXT.slice(byPath.get('$.root.component')?.start, byPath.get('$.root.component')?.end)).toBe('"panel"');
        expect(byPath.get('$.root.children.hero._text')?.line).toBe(3);
        expect(byPath.get('$.root.items[1]')).toBeDefined();
    });

    it('should cut the tokens into lines and mark keys apart from string values', () => {
        // Arrange and Act
        const { lines } = scanJson(TEXT);

        // Assert
        expect(lines).toHaveLength(7);
        expect(lines[2]?.filter((token) => token.kind !== 'space')).toEqual([
            { kind: 'key', text: '"component"' },
            { kind: 'punct', text: ':' },
            { kind: 'string', text: '"panel"' },
            { kind: 'punct', text: ',' }
        ]);
        expect(lines[4]?.map((token) => token.kind)).toContain('number');
        expect(lines[4]?.map((token) => token.kind)).toContain('literal');
    });

    it('should keep scanning text that is not JSON, marking what it cannot read', () => {
        // Arrange and Act
        const { lines, places } = scanJson('{ "a": nope, "b": 2 ');

        // Assert
        expect(lines[0]?.some((token) => token.kind === 'invalid')).toBe(true);
        expect(places.map((place) => place.path)).toContain('$.b');
        expect(places.find((place) => place.path === '$')?.end).toBe(20);
    });

    it('should step into keys that are not plain names with brackets', () => {
        // Arrange and Act
        const { places } = scanJson('{ "<-value": 1, "a.b": 2 }');

        // Assert
        expect(pathStep('<-value')).toBe('.<-value');
        expect(places.map((place) => place.path)).toEqual(['$', '$.<-value', '$["a.b"]']);
    });
});

describe('pathAt and placeOf', () => {
    it('should find the innermost value at an offset and the place of a path or its nearest parent', () => {
        // Arrange
        const { places } = scanJson(TEXT);
        const offset = TEXT.indexOf('"Hi"') + 1;

        // Act
        const path = pathAt(places, offset);
        const place = placeOf(places, '$.root.children.gone.component');

        // Assert
        expect(path).toBe('$.root.children.hero._text');
        expect(place?.path).toBe('$.root.children');
        expect(pathAt(places, 0)).toBe('$');
    });
});
