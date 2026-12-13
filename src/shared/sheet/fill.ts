import { literalOf } from './calc.js';
import { isFormula } from './formula.js';

/**
 * The inputs a fill writes along one line. `source` holds the line's selected inputs at positions 0 to n - 1; each
 * of `positions` (before the source, negative, or after it) takes the source input it lines up with, repeated, with a
 * formula moved by `move` for the distance between them. Two or more numbers and nothing else continue as a series
 * of the same step instead
 */
export function fillLine(source: readonly string[], positions: readonly number[], move: (input: string, distance: number) => string): string[] {
    const count = source.length;
    if (count === 0) return positions.map(() => '');
    const numbers = source.map((input) => (isFormula(input) ? null : literalOf(input)));
    const series = count >= 2 && numbers.every((value) => typeof value === 'number');
    if (series) {
        const first = numbers[0] as number;
        const step = ((numbers[count - 1] as number) - first) / (count - 1);
        // a step such as 0.1 adds rounding noise: fifteen significant digits drop it
        return positions.map((position) => String(Number.parseFloat((first + step * position).toPrecision(15))));
    }
    return positions.map((position) => {
        const index = ((position % count) + count) % count;
        return move(source[index] as string, position - index);
    });
}
