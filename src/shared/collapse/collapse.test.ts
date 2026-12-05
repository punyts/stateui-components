import { describe, expect, it } from 'vitest';
import { planCollapse } from './collapse.js';

const items = (...widths: number[]) => widths.map((width, index) => ({ key: `k${String.fromCharCode(97 + index)}`, width }));

describe('planCollapse', () => {
    it('should move nothing when every item fits', () => {
        // Arrange
        const strip = items(100, 100, 100);

        // Act
        const keys = planCollapse(strip, 320, 10, 40);

        // Assert
        expect(keys).toEqual([]);
    });

    it('should fill the room beside the more button from the start and move the rest', () => {
        // Arrange
        const strip = items(100, 100, 100, 100);

        // Act
        const keys = planCollapse(strip, 300, 10, 40);

        // Assert: 300 - 40 - 10 leaves 250, which holds two items and their gap
        expect(keys).toEqual(['kc', 'kd']);
    });

    it('should keep the kept item on the line and move the ones before it that no longer fit', () => {
        // Arrange
        const strip = items(100, 100, 100, 100);

        // Act
        const keys = planCollapse(strip, 300, 10, 40, 'kd');

        // Assert
        expect(keys).toEqual(['kb', 'kc']);
    });

    it('should stop at the first item that does not fit, so the line keeps its order', () => {
        // Arrange
        const strip = items(100, 200, 20);

        // Act
        const keys = planCollapse(strip, 250, 0, 40);

        // Assert
        expect(keys).toEqual(['kb', 'kc']);
    });

    it('should place a fixed item first and never move it', () => {
        // Arrange
        const strip = [{ key: 'a', width: 100 }, { key: 'b', width: 100 }, { key: 'field', width: 100, fixed: true }];

        // Act
        const keys = planCollapse(strip, 250, 0, 40);

        // Assert
        expect(keys).toEqual(['b']);
    });
});
