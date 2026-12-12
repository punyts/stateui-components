import type { ControllerContext } from '@punyts/stateui';
import { clockText } from '../shared/slide/build.js';

const count = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0);

/**
 * A presenter's timer. It starts counting the first time it shows and keeps its count in runtime state (`elapsed`,
 * `since`), so a clock shown again, as when the presenter view opens a second time, goes on from where it was.
 * `running` turns it on and off, the pause button flips it, and reset counts from 0 again
 */
export default function controller({ store, basePath }: ControllerContext) {
    const read = (name: string): unknown => store.get<unknown>(`${basePath}.${name}`);
    const now = (): number => count(read('elapsed')) + (count(read('since')) === 0 ? 0 : Date.now() - count(read('since')));
    const tick = (): void => {
        const text = clockText(now());
        if (read('clock') !== text) store.set(`${basePath}.clock`, text);
    };
    /** Follows running: starts counting from now, or banks what was counted */
    const follow = (): void => {
        const running = read('running') !== false;
        const since = count(read('since'));
        if (running && since === 0) store.set(`${basePath}.since`, Date.now());
        if (!running && since !== 0) {
            store.set(`${basePath}.elapsed`, now());
            store.set(`${basePath}.since`, 0);
        }
        tick();
    };
    follow();
    const ticker = setInterval(tick, 1000);
    const watched = [`${basePath}.running`];
    store.on(watched, follow);

    return {
        onTiming: () => store.set(`${basePath}.running`, read('running') === false),
        onReset: () => {
            store.set(`${basePath}.elapsed`, 0);
            if (count(read('since')) !== 0) store.set(`${basePath}.since`, Date.now());
            tick();
        },
        dispose: () => {
            clearInterval(ticker);
            store.off(watched, follow);
        }
    };
}
