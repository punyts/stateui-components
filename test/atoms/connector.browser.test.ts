import { afterEach, describe, expect, it } from 'vitest';
import { mountComponent } from '../harness/mountComponent.js';
import type { MountedComponent, NodeState } from '../harness/createMountComponent.js';

const ROOT = '$.app.children';

/** The drawings are 200 by 100 CSS pixels with a 100 by 50 `viewBox`, so a drawing unit is two pixels */
const SCALE = 2;
const VIEW_BOX = { x: 0, y: 0, width: 100, height: 50 };

const frame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));

/** Waits until the drawing says it is drawn (`data-render="ready"`), at most 50 frames */
async function drawn(mounted: MountedComponent): Promise<void> {
    await Promise.resolve();
    for (let at = 0; at < 50; at += 1) {
        if (mounted.element.getAttribute('data-render') === 'ready') return;
        await frame();
    }
    throw new Error(`the drawing is still ${mounted.element.getAttribute('data-render')}`);
}

interface Mounted extends MountedComponent {
    /** The `connect` events the drawing raised */
    readonly connected: Record<string, unknown>[];
}

async function mountDrawing(renderer: 'svg' | 'canvas', node: NodeState): Promise<Mounted> {
    const mounted = mountComponent('drawing', { renderer, viewBox: VIEW_BOX, ...node });
    mounted.host.style.width = '200px';
    (mounted.element as HTMLElement).style.setProperty('--ui-drawing-height', '100px');
    const connected: Record<string, unknown>[] = [];
    mounted.element.addEventListener('connect', (event) => connected.push((event as CustomEvent).detail));
    await drawn(mounted);
    return Object.assign(mounted, { connected });
}

const surfaceOf = (mounted: MountedComponent): HTMLElement => mounted.element.shadowRoot?.querySelector('.surface') as HTMLElement;

/** The element a pointer goes down on: the connector's line in SVG, or the canvas */
function pressTarget(mounted: MountedComponent, renderer: 'svg' | 'canvas', path: string): Element {
    const root = mounted.element.shadowRoot;
    const found = renderer === 'svg' ? root?.querySelector(`svg [data-shape-path="${ROOT}.${path}"]`) : root?.querySelector('.surface > canvas');
    if (!found) throw new Error(`no element for ${path}`);
    return found;
}

/** Dispatches a pointer event at a point in drawing units */
function pointer(mounted: MountedComponent, type: string, target: Element, x: number, y: number): void {
    const box = surfaceOf(mounted).getBoundingClientRect();
    const init = { bubbles: true, composed: true, cancelable: true, clientX: box.left + x * SCALE, clientY: box.top + y * SCALE, pointerId: 9, button: 0, buttons: 1, pointerType: 'mouse', isPrimary: true };
    target.dispatchEvent(new PointerEvent(type, init));
}

/** Two boxes joined by a connector whose ends drag, and a third box to drop an end on */
const boxes = {
    a: { component: 'rect', x: 10, y: 20, width: 20, height: 10 },
    b: { component: 'rect', x: 60, y: 20, width: 20, height: 10 },
    c: { component: 'rect', x: 40, y: 38, width: 10, height: 10 },
    link: { component: 'connector', from: 'a', to: 'b', end: 'none', interactive: true, draggable: 'both', _label: 'Link' }
};

for (const renderer of ['svg', 'canvas'] as const) {
    describe(`the connector with the ${renderer} renderer in Chromium`, () => {
        afterEach(() => {
            mountComponent.unmountAll();
        });

        it('should drop a dragged end on the anchor of another shape, write it and raise connect', async () => {
            // Arrange
            const mounted = await mountDrawing(renderer, { children: boxes });
            const target = pressTarget(mounted, renderer, renderer === 'svg' ? 'link.line' : 'link');

            // Act: the end at b's west side (60, 25) goes to c's top (45, 38)
            pointer(mounted, 'pointerdown', target, 58, 25);
            for (const [x, y] of [[54, 30], [48, 35], [45, 37]] as const) {
                pointer(mounted, 'pointermove', target, x, y);
                await frame();
            }
            pointer(mounted, 'pointerup', target, 45, 37);
            await drawn(mounted);

            // Assert
            expect(mounted.store.get(`${ROOT}.link.to`)).toBe('c');
            expect(mounted.store.get(`${ROOT}.link.toAnchor`)).toBe('n');
            expect(mounted.connected).toEqual([expect.objectContaining({ shape: `${ROOT}.link`, end: 'to', target: 'c', anchor: 'n' })]);
        });

        it('should place the shapes of a group once with the arrange command', async () => {
            // Arrange
            const mounted = await mountDrawing(renderer, {
                children: {
                    flow: {
                        component: 'drawGroup',
                        children: {
                            one: { component: 'rect', width: 10, height: 10 },
                            two: { component: 'rect', width: 10, height: 10 },
                            join: { component: 'connector', from: 'flow.one', to: 'flow.two' }
                        }
                    }
                }
            });

            // Act
            (mounted.element as Element & { commands: Record<string, (value?: unknown) => void> }).commands.arrange({ group: 'flow', kind: 'layered', direction: 'right', layerGap: 20 });

            // Assert
            expect([mounted.store.get(`${ROOT}.flow.children.one.x`), mounted.store.get(`${ROOT}.flow.children.two.x`)]).toEqual([0, 30]);
        });
    });
}

describe('the connector drawn in SVG', () => {
    afterEach(() => {
        mountComponent.unmountAll();
    });

    it('should draw its route between the shapes and follow a shape that moves', async () => {
        // Arrange
        const mounted = await mountDrawing('svg', { children: { ...boxes, link: { component: 'connector', from: 'a', to: 'b', end: 'arrowFilled' } } });
        const line = (): string | null => mounted.element.shadowRoot?.querySelector(`[data-shape-path="${ROOT}.link.line"]`)?.getAttribute('d') ?? null;
        const before = line();

        // Act
        mounted.store.set(`${ROOT}.b.y`, 30);
        await drawn(mounted);

        // Assert
        expect(before).toMatch(/^M 30 25 L /);
        expect(line()).not.toBe(before);
        expect(mounted.element.shadowRoot?.querySelector(`[data-shape-path="${ROOT}.link.end"]`)).not.toBeNull();
    });

    it('should land a dragged shape on the drawing\'s grid', async () => {
        // Arrange
        const mounted = await mountDrawing('svg', { snap: { grid: 10 }, children: { a: { component: 'rect', x: 10, y: 10, width: 10, height: 10, interactive: true, draggable: 'both', _label: 'Box' } } });
        const target = pressTarget(mounted, 'svg', 'a');

        // Act
        pointer(mounted, 'pointerdown', target, 15, 15);
        for (const [x, y] of [[20, 18], [27, 23], [28, 24]] as const) {
            pointer(mounted, 'pointermove', target, x, y);
            await frame();
        }
        pointer(mounted, 'pointerup', target, 28, 24);
        await drawn(mounted);

        // Assert
        expect([mounted.store.get(`${ROOT}.a.x`), mounted.store.get(`${ROOT}.a.y`)]).toEqual([20, 20]);
    });
});
