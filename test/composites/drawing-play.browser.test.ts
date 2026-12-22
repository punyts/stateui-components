import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountComponent } from '../harness/mountComponent.js';
import type { MountedComponent, NodeState } from '../harness/createMountComponent.js';

const ROOT = '$.app.children';

const frame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));

/** Waits a frame at a time until `done` is true, at most `frames` frames */
async function until(done: () => boolean, frames = 300): Promise<void> {
    for (let at = 0; at < frames && !done(); at += 1) await frame();
    if (!done()) throw new Error('it did not happen in time');
}

interface Contact {
    shape: string;
    key: string;
    with: string;
    side: string;
    repeat?: string;
}

/** Mounts a drawing, records its contacts, and waits until it is drawn */
async function mountGame(node: NodeState, data: Record<string, unknown> = { game: { score: 0 } }): Promise<MountedComponent & { contacts: Contact[] }> {
    const mounted = mountComponent('drawing', node, { data });
    const contacts: Contact[] = [];
    mounted.element.addEventListener('contact', (event) => contacts.push((event as CustomEvent<Contact>).detail));
    await Promise.resolve();
    await until(() => mounted.element.getAttribute('data-render') === 'ready', 100);
    return Object.assign(mounted, { contacts });
}

const boxOf = (mounted: MountedComponent): HTMLElement => mounted.element.shadowRoot?.querySelector('.drawing') as HTMLElement;

const key = (target: EventTarget, type: 'keydown' | 'keyup', name: string): KeyboardEvent => {
    const event = new KeyboardEvent(type, { key: name, bubbles: true, cancelable: true, composed: true });
    target.dispatchEvent(event);
    return event;
};

const floor = { component: 'rect', x: 0, y: 90, width: 200, height: 10, fill: '#444444', body: { solid: true } };

/** A 200 by 100 drawing with a floor and the given bodies, running unless `running` is false */
const game = (bodies: Record<string, unknown>, running = true, extra: Record<string, unknown> = {}): NodeState => ({
    _title: 'Game',
    viewBox: { x: 0, y: 0, width: 200, height: 100 },
    play: { running },
    children: { floor, ...bodies },
    ...extra
});

describe('drawing play (docs/design/stateui-game-2d.md)', () => {
    afterEach(() => {
        mountComponent.unmountAll();
        vi.restoreAllMocks();
    });

    it('should drop a falling circle onto the floor, write where it landed, and run the contact on entry', async () => {
        // Arrange
        const ball = {
            component: 'circle',
            x: 100,
            y: 20,
            r: 5,
            fill: '#ff0000',
            body: { solid: true, falls: true },
            on: { contact: { command: 'set', target: '$.data.game.score', value: 1 } }
        };

        // Act
        const mounted = await mountGame(game({ ball }));
        await until(() => mounted.contacts.length === 2);
        await until(() => mounted.element.getAttribute('data-play') === null);

        // Assert
        expect(mounted.contacts).toEqual([
            { shape: `${ROOT}.ball`, key: 'ball', with: 'floor', side: 'bottom' },
            { shape: `${ROOT}.floor`, key: 'floor', with: 'ball', side: 'top' }
        ]);
        // A circle's x and y are an offset from its centre (cx, cy are 0): the centre rests 5 above the floor's top
        expect(mounted.store.get<number>(`${ROOT}.ball.y`)).toBeCloseTo(85, 3);
        expect(mounted.store.get<number>(`${ROOT}.ball.x`)).toBeCloseTo(100, 3);
        expect(mounted.store.get('$.data.game.score')).toBe(1);
    });

    it('should move a body sideways while its control key is held, and take the key from the page', async () => {
        // Arrange
        const paddle = { component: 'rect', x: 90, y: 80, width: 20, height: 10, fill: '#00ff00', body: { solid: true, control: { ArrowRight: [100, 0] } } };
        const mounted = await mountGame(game({ paddle }));
        const box = boxOf(mounted);
        await until(() => box.getAttribute('tabindex') === '0');
        box.focus();

        // Act
        const down = key(box, 'keydown', 'ArrowRight');
        for (let at = 0; at < 10; at += 1) await frame();
        key(box, 'keyup', 'ArrowRight');
        await until(() => mounted.element.getAttribute('data-play') === null);

        // Assert
        expect(down.defaultPrevented).toBe(true);
        expect(box.getAttribute('aria-keyshortcuts')).toBe('ArrowRight');
        expect(mounted.store.get<number>(`${ROOT}.paddle.x`)).toBeGreaterThan(90);
        expect(mounted.store.get<number>(`${ROOT}.paddle.y`)).toBeCloseTo(80, 3);
    });

    it('should raise key for a key the drawing lists in keys', async () => {
        // Arrange
        const mounted = await mountGame(game({}, false, { keys: ['Space'] }));
        const box = boxOf(mounted);
        await until(() => box.getAttribute('tabindex') === '0');
        const keys: string[] = [];
        mounted.element.addEventListener('key', (event) => keys.push((event as CustomEvent<{ key: string }>).detail.key));

        // Act
        key(box, 'keydown', ' ');

        // Assert
        expect(keys).toEqual(['Space']);
    });

    it('should leave a stopped drawing still', async () => {
        // Arrange
        const ball = { component: 'circle', x: 100, y: 20, r: 5, body: { falls: true } };

        // Act
        const mounted = await mountGame(game({ ball }, false));
        for (let at = 0; at < 10; at += 1) await frame();

        // Assert
        expect(mounted.element.getAttribute('data-play')).toBeNull();
        expect(mounted.store.get(`${ROOT}.ball.y`)).toBe(20);
    });
});
