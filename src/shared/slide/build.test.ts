import { describe, expect, it } from 'vitest';
import { buildOf, buildsOf, clockText } from './build.js';

describe('slide builds', () => {
    it('should take a whole placement build of at least 1 and treat anything else as always shown', () => {
        // Arrange
        const children = {
            a: { component: 'text', placement: { build: 2 } },
            b: { component: 'text', placement: { build: 1.5 } },
            c: { component: 'text', placement: { build: 0 } },
            d: { component: 'text' }
        };

        // Act
        const each = Object.values(children).map(buildOf);

        // Assert
        expect(each).toEqual([2, 0, 0, 0]);
        expect(buildsOf(children)).toBe(2);
        expect(buildsOf(undefined)).toBe(0);
    });

    it('should write the timer as minutes and seconds, with hours from the first hour', () => {
        // Arrange
        const times = [0, 59_999, 61_000, 3_725_000];

        // Act
        const shown = times.map(clockText);

        // Assert
        expect(shown).toEqual(['0:00', '0:59', '1:01', '1:02:05']);
    });
});
