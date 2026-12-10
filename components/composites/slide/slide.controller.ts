import type { ControllerContext } from '@punyts/stateui';
import { buildOf } from '../shared/slide/build.js';

/**
 * One slide. Its children are laid out by its layout (a column by default) inside a box of the deck's proportions
 * (16:9 unless the deck says otherwise), and the slide sets the theme's text, space and icon sizes for them as shares
 * of its own width, so a slide looks the same as a thumbnail, on a laptop and on a projector. `background` fills it,
 * `backdrop` (a node, usually an image) lies behind the content under a `dim` layer. A child whose placement `build`
 * is above the slide's `step` is hidden, keeping its place; the deck writes `step` (and `position`, the number the
 * footer shows with `numbered`), and a slide outside a deck shows every child. The slide writes nothing itself
 */
export default function controller(_context: ControllerContext) {
    return {
        isLater: (child: unknown, step: unknown): boolean => {
            const build = buildOf(child);
            return build > 0 && typeof step === 'number' && step >= 0 && build > step;
        }
    };
}
