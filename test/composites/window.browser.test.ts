import { page, userEvent } from 'vitest/browser';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { mountComponent } from '../harness/mountComponent.js';

type Mounted = ReturnType<typeof mountComponent>;

const root = (element: Element): ShadowRoot => element.shadowRoot as ShadowRoot;
const part = (element: Element, selector: string): HTMLElement => root(element).querySelector(selector) as HTMLElement;
const text = (value: string): Record<string, unknown> => ({ component: 'text', _text: value });
const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 60));
const PLACEMENT = '$.app.children.win.placement';

/** The window inside the adhoc panel the tests mount */
const win = (mounted: Mounted): HTMLElement => part(mounted.element, '.body ui-window');
const area = (mounted: Mounted): HTMLElement => part(mounted.element, '.body');
/** The window's box relative to the layout box */
const boxOf = (mounted: Mounted): { x: number; y: number; width: number; height: number } => {
    const outer = area(mounted).getBoundingClientRect();
    const inner = win(mounted).getBoundingClientRect();
    return { x: Math.round(inner.left - outer.left), y: Math.round(inner.top - outer.top), width: Math.round(inner.width), height: Math.round(inner.height) };
};
const events = (element: Element, names: readonly string[]): { name: string; detail: unknown }[] => {
    const seen: { name: string; detail: unknown }[] = [];
    for (const name of names) element.addEventListener(name, (event) => seen.push({ name, detail: (event as CustomEvent).detail }));
    return seen;
};

const mount = async (node: Record<string, unknown> = {}): Promise<Mounted> => {
    const mounted = mountComponent('panel', {
        layout: { type: 'adhoc' },
        children: {
            win: {
                component: 'window',
                _title: 'Notes',
                placement: { x: '100px', y: '50px', width: '300px', height: '200px', z: 2 },
                children: { body: text('Hello') },
                ...node
            }
        }
    });
    mounted.host.style.inlineSize = '900px';
    await flush();
    area(mounted).style.blockSize = '600px';
    area(mounted).style.padding = '0';
    await flush();
    return mounted;
};

/** Synthetic pointer events: press on `target`, move by steps, then release or not */
const pointer = (target: Element, type: string, x: number, y: number): void => {
    target.dispatchEvent(new PointerEvent(type, { bubbles: true, composed: true, pointerId: 1, button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX: x, clientY: y }));
};
const dragFrom = async (target: HTMLElement, dx: number, dy: number, release = true): Promise<void> => {
    const rect = target.getBoundingClientRect();
    const x = rect.left + Math.min(20, rect.width / 2);
    const y = rect.top + rect.height / 2;
    pointer(target, 'pointerdown', x, y);
    pointer(target, 'pointermove', x + dx / 2, y + dy / 2);
    pointer(target, 'pointermove', x + dx, y + dy);
    if (release) pointer(target, 'pointerup', x + dx, y + dy);
    await flush();
};
/** Drags the title to a point of the layout box (from its top left), and releases there or not */
const dragTitleTo = async (mounted: Mounted, px: number, py: number, release = true): Promise<void> => {
    const title = part(win(mounted), '.title');
    const rect = title.getBoundingClientRect();
    const origin = area(mounted).getBoundingClientRect();
    await dragFrom(title, origin.left + px - (rect.left + Math.min(20, rect.width / 2)), origin.top + py - (rect.top + rect.height / 2), release);
};

describe('window in Chromium', () => {
    beforeAll(async () => {
        await page.viewport(1200, 900);
    });
    afterAll(async () => {
        await page.viewport(414, 896);
    });
    afterEach(() => {
        mountComponent.unmountAll();
    });

    it('should render a named window at its placement with its content and the default buttons', async () => {
        // Arrange
        const mounted = await mount();
        const element = win(mounted);

        // Assert
        expect(boxOf(mounted)).toEqual({ x: 100, y: 50, width: 300, height: 200 });
        expect(part(element, '.window').getAttribute('aria-label')).toBe('Notes');
        expect(part(element, '.title').textContent?.trim()).toBe('Notes');
        expect(part(element, '.body ui-text')).not.toBeNull();
        const shown = Array.from(root(element).querySelectorAll('[data-control]')).map((button) => button.getAttribute('data-control'));
        expect(shown).toEqual(['minimize', 'maximize', 'close']);
        expect(part(element, '[data-control=maximize]').getAttribute('aria-label')).toBe('Maximize');
    });

    it('should show the buttons controls lists and only raise one event per button without manage', async () => {
        // Arrange
        const mounted = await mount({ controls: ['snapLeft', 'snapRight', 'close'], manage: false });
        const element = win(mounted);
        const seen = events(element, ['snapLeft', 'snapRight', 'minimize', 'maximize', 'close']);

        // Act
        for (const name of ['snapLeft', 'snapRight', 'close']) part(element, `[data-control=${name}]`).click();
        await flush();

        // Assert
        expect(part(element, '[data-control=minimize]')).toBeNull();
        expect(seen.map((event) => event.name)).toEqual(['snapLeft', 'snapRight', 'close']);
        expect(mounted.store.get(PLACEMENT)).toEqual({ x: '100px', y: '50px', width: '300px', height: '200px', z: 2 });
    });

    it('should bring a pressed window in front of the windows beside it and make it the active one', async () => {
        // Arrange: another window in front and active, and a panel above both that is not a window
        const mounted = mountComponent('panel', {
            layout: { type: 'adhoc' },
            children: {
                win: { component: 'window', _title: 'Notes', placement: { x: '100px', y: '50px', width: '300px', height: '200px', z: 2 } },
                other: { component: 'window', _title: 'Mail', active: true, placement: { x: '150px', y: '80px', width: '300px', height: '200px', z: 5 } },
                dock: { component: 'panel', placement: { x: '0px', y: '0px', width: '40px', height: '100%', z: 999 } }
            }
        });
        await flush();
        const seen = events(win(mounted), ['activate']);

        // Act
        pointer(part(win(mounted), '.title'), 'pointerdown', 0, 0);
        pointer(part(win(mounted), '.title'), 'pointerup', 0, 0);
        await flush();

        // Assert
        expect(mounted.store.get('$.app.children.win.placement.z')).toBe(6);
        expect(mounted.store.get('$.app.children.win.active')).toBe(true);
        expect(mounted.store.get('$.app.children.other.active')).toBe(false);
        expect(mounted.store.get('$.app.children.dock.placement.z')).toBe(999);
        expect(seen.map((event) => event.name)).toEqual(['activate']);
    });

    it('should come to the front when it is made active or shown', async () => {
        // Arrange
        const mounted = mountComponent('panel', {
            layout: { type: 'adhoc' },
            children: {
                win: { component: 'window', _title: 'Notes', hidden: true, placement: { x: '100px', y: '50px', width: '300px', height: '200px', z: 2 } },
                other: { component: 'window', _title: 'Mail', placement: { x: '150px', y: '80px', width: '300px', height: '200px', z: 5 } },
                third: { component: 'window', _title: 'Files', active: true, placement: { x: '200px', y: '90px', width: '300px', height: '200px', z: 4 } }
            }
        });
        await flush();

        // Act: one made active by a write, then another shown
        mounted.store.set('$.app.children.third.active', false);
        mounted.store.set('$.app.children.third.active', true);
        const madeActive = mounted.store.get('$.app.children.third.placement.z');
        mounted.store.set('$.app.children.win.hidden', false);
        await flush();

        // Assert
        expect(madeActive).toBe(6);
        expect(mounted.store.get('$.app.children.win.placement.z')).toBe(7);
        expect(mounted.store.get('$.app.children.win.active')).toBe(true);
        expect(mounted.store.get('$.app.children.third.active')).toBe(false);
    });

    it('should fill the area on maximize and put its box back on the next', async () => {
        // Arrange
        const mounted = await mount();
        const element = win(mounted);
        const seen = events(element, ['maximize']);

        // Act
        part(element, '[data-control=maximize]').click();
        await flush();
        const maximized = { placement: { ...(mounted.store.get(PLACEMENT) as object) }, maximized: mounted.store.get('$.app.children.win.maximized'), box: boxOf(mounted) };
        part(element, '[data-control=maximize]').click();
        await flush();

        // Assert
        expect(maximized).toEqual({ placement: { x: '0px', y: '0px', width: '100%', height: '100%', z: 2 }, maximized: true, box: { x: 0, y: 0, width: area(mounted).clientWidth, height: 600 } });
        expect(mounted.store.get(PLACEMENT)).toEqual({ x: '100px', y: '50px', width: '300px', height: '200px', z: 2 });
        expect(mounted.store.get('$.app.children.win.maximized')).toBe(false);
        expect(mounted.store.get('$.app.children.win.restore')).toEqual({});
        expect(seen.map((event) => event.name)).toEqual(['maximize', 'maximize']);
    });

    it('should fill a half on a snap and put back the box it had before the first snap', async () => {
        // Arrange
        const mounted = await mount({ controls: ['snapLeft', 'snapRight', 'maximize', 'close'] });
        const element = win(mounted);

        // Act: snapped left, then right, then maximized and restored
        part(element, '[data-control=snapLeft]').click();
        await flush();
        const left = boxOf(mounted);
        part(element, '[data-control=snapRight]').click();
        await flush();
        const right = { placement: { ...(mounted.store.get(PLACEMENT) as object) }, box: boxOf(mounted) };
        part(element, '[data-control=maximize]').click();
        await flush();
        part(element, '[data-control=maximize]').click();
        await flush();

        // Assert
        const half = Math.round(area(mounted).clientWidth / 2);
        expect(left).toEqual({ x: 0, y: 0, width: half, height: 600 });
        expect(right).toEqual({ placement: { x: '50%', y: '0px', width: '50%', height: '100%', z: 2 }, box: { x: half, y: 0, width: half, height: 600 } });
        expect(mounted.store.get(PLACEMENT)).toEqual({ x: '100px', y: '50px', width: '300px', height: '200px', z: 2 });
    });

    it('should move by a title drag, write the changed fields on release and raise move', async () => {
        // Arrange
        const mounted = await mount();
        const element = win(mounted);
        const seen = events(element, ['move', 'resize']);
        const written: string[] = [];
        const set = mounted.store.set.bind(mounted.store);
        mounted.store.set = ((path: string, value: unknown) => {
            if (path.startsWith(PLACEMENT)) written.push(path.slice(PLACEMENT.length + 1) || 'placement');
            return set(path, value as never);
        }) as typeof mounted.store.set;

        // Act
        await dragFrom(part(element, '.title'), 120, 40);

        // Assert
        expect(mounted.store.get(PLACEMENT)).toEqual({ x: '220px', y: '90px', width: '300px', height: '200px', z: 2 });
        expect(written).toEqual(['x', 'y']);
        expect(seen).toEqual([{ name: 'move', detail: { x: 220, y: 90, width: 300, height: 200 } }]);
        expect(boxOf(mounted)).toEqual({ x: 220, y: 90, width: 300, height: 200 });
        expect(element.style.translate).toBe('');
    });

    it('should keep a z written while a drag runs', async () => {
        // Arrange
        const mounted = await mount();
        const title = part(win(mounted), '.title');
        await dragFrom(title, 120, 40, false);

        // Act
        mounted.store.set(`${PLACEMENT}.z`, 9);
        pointer(title, 'pointerup', 0, 0);
        await flush();

        // Assert
        expect(mounted.store.get(PLACEMENT)).toEqual({ x: '220px', y: '90px', width: '300px', height: '200px', z: 9 });
    });

    it('should not move for a press under the drag threshold', async () => {
        // Arrange
        const mounted = await mount();
        const seen = events(win(mounted), ['move']);

        // Act
        await dragFrom(part(win(mounted), '.title'), 2, 1);

        // Assert
        expect(seen).toEqual([]);
        expect(mounted.store.get(`${PLACEMENT}.x`)).toBe('100px');
    });

    it('should keep the title bar inside the layout box', async () => {
        // Arrange: no snap button and no maximize, so the edges do not snap
        const mounted = await mount({ controls: ['close'] });

        // Act
        await dragFrom(part(win(mounted), '.title'), -1000, -500);

        // Assert
        expect(mounted.store.get(PLACEMENT)).toMatchObject({ x: '-252px', y: '0px' });
    });

    it('should resize by the corner and the edges, never under the minimum size', async () => {
        // Arrange
        const mounted = await mount();
        const seen = events(win(mounted), ['resize']);

        // Act
        await dragFrom(part(win(mounted), '.corner-se'), 50, 30);
        await dragFrom(part(win(mounted), '.edge-e'), -400, 0);
        await dragFrom(part(win(mounted), '.edge-s'), 0, 10);

        // Assert
        expect(seen.map((event) => event.detail)).toEqual([
            { x: 100, y: 50, width: 350, height: 230 },
            { x: 100, y: 50, width: 240, height: 230 },
            { x: 100, y: 50, width: 240, height: 240 }
        ]);
        expect(boxOf(mounted)).toEqual({ x: 100, y: 50, width: 240, height: 240 });
    });

    it('should resize from the west and north edges and corners, moving the window so the opposite edge stays', async () => {
        // Arrange
        const mounted = await mount();
        const seen = events(win(mounted), ['resize']);

        // Act
        await dragFrom(part(win(mounted), '.edge-w'), -50, 0);
        await dragFrom(part(win(mounted), '.corner-nw'), 30, 20);
        await dragFrom(part(win(mounted), '.edge-n'), 0, -500);

        // Assert
        expect(seen.map((event) => event.detail)).toEqual([
            { x: 50, y: 50, width: 350, height: 200 },
            { x: 80, y: 70, width: 320, height: 180 },
            { x: 80, y: 0, width: 320, height: 250 }
        ]);
        expect(mounted.store.get(PLACEMENT)).toEqual({ x: '80px', y: '0px', width: '320px', height: '250px', z: 2 });
        expect(boxOf(mounted)).toEqual({ x: 80, y: 0, width: 320, height: 250 });
    });

    it('should show where a move would snap at an edge, and only raise the snap on release without manage', async () => {
        // Arrange
        const mounted = await mount({ controls: ['snapLeft', 'snapRight', 'maximize', 'close'], manage: false });
        const element = win(mounted);
        const outline = part(element, '.snap-preview');
        const seen = events(element, ['move', 'snapLeft', 'snapRight', 'maximize']);
        const outlineBox = (): { x: number; y: number; width: number; height: number } => {
            const outer = area(mounted).getBoundingClientRect();
            const inner = outline.getBoundingClientRect();
            return { x: Math.round(inner.left - outer.left), y: Math.round(inner.top - outer.top), width: Math.round(inner.width), height: Math.round(inner.height) };
        };

        // Act: held at the left edge, then dropped there; then at the right edge and the top
        await dragTitleTo(mounted, 4, 300, false);
        const held = { hidden: outline.hidden, box: outlineBox() };
        pointer(part(element, '.title'), 'pointerup', 0, 0);
        await flush();
        await dragTitleTo(mounted, area(mounted).clientWidth - 3, 300);
        await dragTitleTo(mounted, 450, 2);

        // Assert
        expect(held).toEqual({ hidden: false, box: { x: 0, y: 0, width: Math.floor(area(mounted).clientWidth / 2), height: 600 } });
        expect(seen.map((event) => event.name)).toEqual(['snapLeft', 'snapRight', 'maximize']);
        expect(outline.hidden).toBe(true);
        expect(mounted.store.get(PLACEMENT)).toEqual({ x: '100px', y: '50px', width: '300px', height: '200px', z: 2 });
        expect(element.style.translate).toBe('');
    });

    it('should snap a managed window dragged to a side to that half, though its buttons have no snap', async () => {
        // Arrange: the default buttons, which have no snap to a side
        const mounted = await mount();
        const seen = events(win(mounted), ['move', 'snapLeft', 'snapRight']);
        const width = area(mounted).clientWidth;

        // Act
        await dragTitleTo(mounted, 4, 300);
        const left = { ...mounted.store.get(PLACEMENT) };
        await dragTitleTo(mounted, width - 3, 300);

        // Assert
        expect(seen.map((event) => event.name)).toEqual(['snapLeft', 'snapRight']);
        expect(left).toMatchObject({ x: '0px', y: '0px', width: '50%', height: '100%' });
        expect(mounted.store.get(PLACEMENT)).toMatchObject({ x: '50%', y: '0px', width: '50%', height: '100%' });
    });

    it('should snap only to what the frame buttons offer without manage, and move as usual away from the edges', async () => {
        // Arrange: the default buttons, which have no snap to a side
        const mounted = await mount({ manage: false });
        const seen = events(win(mounted), ['move', 'snapLeft', 'maximize']);

        // Act
        await dragTitleTo(mounted, 4, 300);
        await dragTitleTo(mounted, 450, 2);

        // Assert
        expect(seen.map((event) => event.name)).toEqual(['move', 'maximize']);
    });

    it('should put the window back on Escape during a drag and write nothing', async () => {
        // Arrange
        const mounted = await mount();
        const element = win(mounted);
        const seen = events(element, ['move']);

        // Act
        await dragFrom(part(element, '.title'), 120, 40, false);
        const during = boxOf(mounted);
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        pointer(part(element, '.title'), 'pointerup', 0, 0);
        await flush();

        // Assert
        expect(during.x).toBe(220);
        expect(boxOf(mounted)).toEqual({ x: 100, y: 50, width: 300, height: 200 });
        expect(seen).toEqual([]);
        expect(mounted.store.get(`${PLACEMENT}.x`)).toBe('100px');
    });

    it('should move with the arrow keys and resize with Shift, and raise maximize on Enter and a double click', async () => {
        // Arrange
        const mounted = await mount();
        const element = win(mounted);
        const seen = events(element, ['move', 'resize', 'maximize']);

        // Act
        part(element, '.title').focus();
        await userEvent.keyboard('{ArrowRight}{ArrowDown}{Shift>}{ArrowRight}{/Shift}{Enter}');
        await flush();
        part(element, '.titlebar').dispatchEvent(new MouseEvent('dblclick', { bubbles: true, composed: true }));
        await flush();

        // Assert
        expect(seen.map((event) => event.name)).toEqual(['move', 'move', 'resize', 'maximize', 'maximize']);
        expect(mounted.store.get(PLACEMENT)).toEqual({ x: '116px', y: '66px', width: '316px', height: '200px', z: 2 });
    });

    it('should not drag a maximized or unmovable window, and hide the grips of one that is not resizable', async () => {
        // Arrange
        const mounted = await mount({ maximized: true });
        const element = win(mounted);
        const seen = events(element, ['move']);

        // Act
        await dragFrom(part(element, '.title'), 120, 40);
        mounted.store.set('$.app.children.win.maximized', false);
        mounted.store.set('$.app.children.win.movable', false);
        mounted.store.set('$.app.children.win.resizable', false);
        await flush();
        await dragFrom(part(element, '.title'), 120, 40);

        // Assert
        expect(seen).toEqual([]);
        expect(getComputedStyle(part(element, '.corner')).display).toBe('none');
        expect(part(element, '.title').getAttribute('aria-disabled')).toBe('true');
    });

    it('should show the restore label and glyph when maximized', async () => {
        // Arrange
        const mounted = await mount({ maximized: true });

        // Assert
        expect(part(win(mounted), '[data-control=maximize]').getAttribute('aria-label')).toBe('Restore');
        expect(mounted.store.get('$.app.children.win.maximizeGlyph')).toBe('squares');
    });

    it('should raise activate once for a press and when focus comes in from outside', async () => {
        // Arrange
        const mounted = await mount();
        const element = win(mounted);
        const seen = events(element, ['activate']);

        // Act
        pointer(part(element, '.body'), 'pointerdown', 0, 0);
        pointer(part(element, '.body'), 'pointerup', 0, 0);
        await flush();
        part(element, '[data-control=close]').focus();
        await flush();
        part(element, '.title').focus();
        await flush();

        // Assert
        expect(seen).toHaveLength(2);
    });

    it('should speak German with the de locale', async () => {
        // Arrange
        const mounted = await mount();
        mounted.setLocale('de');
        await flush();

        // Assert
        expect(part(win(mounted), '[data-control=close]').getAttribute('aria-label')).toBe('Schließen');
    });
});
