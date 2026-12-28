import { describe, expect, it } from 'vitest';
import { fillSummary, joinPoints, sparkShape, sparkValues } from './spark.js';

describe('sparkShape', () => {
    it('should run the line across the box with the highest value at the top', () => {
        // Act
        const shape = sparkShape([0, 10]);

        // Assert
        expect(shape.line).toBe('M0 30 L100 2');
        expect(shape.area).toBe('M0 30 L100 2 L100 32 L0 32 Z');
    });

    it('should grow bars up and down from zero with keys that are not integer-like', () => {
        // Act
        const shape = sparkShape([5, -5]);

        // Assert
        expect(Object.keys(shape.bars)).toEqual(['b0', 'b1']);
        expect(shape.bars['b0']?.y).toBe('2');
        expect(shape.bars['b1']?.y).toBe('16');
        expect(shape.bars['b1']?.negative).toBe(true);
    });

    it('should draw nothing for no values and keep only numbers', () => {
        // Act and Assert
        expect(sparkShape([])).toEqual({ line: '', area: '', bars: {}, markers: {} });
        expect(sparkValues([1, '2', null, Number.NaN, 3])).toEqual([1, 3]);
    });

    it('should join the values by a smooth curve or by steps', () => {
        // Act
        const smooth = sparkShape([0, 10, 5], { curve: 'smooth' });
        const step = sparkShape([0, 10], { curve: 'step' });

        // Assert
        expect(smooth.line).toMatch(/^M0 30 C\S+ \S+ \S+ \S+ 50 2 C\S+ \S+ \S+ \S+ 100 16$/);
        expect(step.line).toBe('M0 30 L50 30 L50 2 L100 2');
        expect(step.area).toBe('M0 30 L50 30 L50 2 L100 2 L100 32 L0 32 Z');
    });

    it('should mark the last, the ends or the lowest and highest values', () => {
        // Act and Assert
        expect(sparkShape([0, 10, 5], { marker: 'last' }).markers).toEqual({ m2: { d: 'M100 16 L100 16' } });
        expect(Object.keys(sparkShape([0, 10, 5], { marker: 'ends' }).markers)).toEqual(['m0', 'm2']);
        expect(Object.keys(sparkShape([5, 10, 0], { marker: 'extremes' }).markers)).toEqual(['m1', 'm2']);
        expect(sparkShape([0, 10, 5]).markers).toEqual({});
    });
});

describe('joinPoints', () => {
    it('should keep a smooth curve flat at a peak so it never overshoots', () => {
        // Act
        const d = joinPoints([[0, 10], [10, 0], [20, 10]], 'smooth');

        // Assert
        expect(d).toBe(' C3.33 6.67 6.67 0 10 0 C13.33 0 16.67 6.67 20 10');
    });
});

describe('fillSummary', () => {
    it('should fill known placeholders and keep unknown ones', () => {
        // Act and Assert
        expect(fillSummary('{first} to {last} {other}', { first: '1', last: '2' })).toBe('1 to 2 {other}');
    });
});
