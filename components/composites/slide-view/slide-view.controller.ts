import type { ControllerContext } from '@punyts/stateui';

/** A slide view draws a slide node by its path; the deck that owns the slide writes its builds, so there is nothing to own here */
export default function controller(_context: ControllerContext) {
    return { dispose: () => undefined };
}
