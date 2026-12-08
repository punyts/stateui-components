import type { JsonValue } from '@punyts/stateui-app/core';
import { recordSeconds } from './recording.js';
import { sculptStroke } from './sculpt.js';

/** A flat grid of 3 by 3 vertices on y = 0, its faces facing +y */
const grid = (): JsonValue => ({
    kind: 'custom',
    vertices: [0, 1, 2].flatMap((z) => [0, 1, 2].map((x) => [x, 0, z])),
    faces: [
        [0, 3, 4, 1],
        [1, 4, 5, 2],
        [3, 6, 7, 4],
        [4, 7, 8, 5]
    ]
});

const heightOf = (geometry: JsonValue | undefined, index: number): number => ((geometry as { vertices: number[][] }).vertices[index] as number[])[1] as number;

describe('sculptStroke (V7)', () => {
    it('should raise the vertex under each dab with the brush, and lower it with lower', () => {
        // Act
        const raised = sculptStroke(grid(), { kind: 'raise', radius: 0.5, amount: 0.2 }, [[1, 0, 1]]);
        const twice = sculptStroke(grid(), { kind: 'raise', radius: 0.5, amount: 0.2 }, [[1, 0, 1], [1, 0, 1]]);
        const lowered = sculptStroke(grid(), { kind: 'lower', radius: 0.5, amount: 0.2 }, [[1, 0, 1]]);

        // Assert: the middle vertex moves; a corner, out of reach, does not
        expect(heightOf(raised, 4)).toBeCloseTo(0.2);
        expect(heightOf(twice, 4)).toBeGreaterThan(heightOf(raised, 4));
        expect(heightOf(lowered, 4)).toBeCloseTo(-0.2);
        expect(heightOf(raised, 0)).toBe(0);
    });

    it('should raise by the default brush without one, and leave a geometry that is not custom alone', () => {
        // Act
        const plain = sculptStroke(grid(), undefined, [[1, 0, 1]]);
        const box = sculptStroke({ kind: 'box' }, undefined, [[0, 0, 0]]);

        // Assert
        expect(heightOf(plain, 4)).toBeGreaterThan(0);
        expect(box).toBeUndefined();
    });
});

describe('recordSeconds (V7)', () => {
    it('should take the request seconds within 0.5 to 30, and 5 without', () => {
        // Act
        const results = [recordSeconds({ seconds: 2 }), recordSeconds({ seconds: 90 }), recordSeconds({ seconds: 0 }), recordSeconds(1)];

        // Assert
        expect(results).toEqual([2, 30, 0.5, 5]);
    });
});

describe('sculptStroke amount (V7 review)', () => {
    it('should move nothing with an amount of 0', () => {
        // Act
        const still = sculptStroke(grid(), { kind: 'raise', radius: 0.5, amount: 0 }, [[1, 0, 1]]);

        // Assert
        expect(heightOf(still, 4)).toBe(0);
    });
});
