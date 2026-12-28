import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountComponent } from '../harness/mountComponent.js';

const root = (element: Element): ShadowRoot => element.shadowRoot as ShadowRoot;
const part = (element: Element, selector: string): HTMLElement | null => root(element).querySelector(selector);
const all = (element: Element, selector: string): HTMLElement[] => Array.from(root(element).querySelectorAll<HTMLElement>(selector));
/** The rendered text of each node: a `sui-node` holds one component whose own shadow root has the text */
const texts = (element: Element, selector: string): string[] =>
    all(element, selector).map((item) => item.firstElementChild?.shadowRoot?.textContent?.trim() ?? '');
const boxes = (element: Element, selector: string): DOMRect[] => all(element, selector).map((item) => box(item.firstElementChild as Element));
const text = (value: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({ component: 'text', _text: value, ...extra });
const box = (element: Element): DOMRect => element.getBoundingClientRect();
describe('panel in Chromium', () => {
    afterEach(() => {
        mountComponent.unmountAll();
    });

    it('should render its children in key order and draw no header of its own', () => {
        // Arrange
        const mounted = mountComponent('panel', {
            children: { heading: text('Details', { textRole: 'heading' }), b: text('Second'), a: text('First') }
        });

        // Assert
        expect(part(mounted.element, '.header')).toBeNull();
        expect(texts(mounted.element, '.body > sui-node')).toEqual(['Details', 'Second', 'First']);
    });

    it('should keep the boxes of the children it shows while it measures, and follow a child that comes', async () => {
        // Arrange
        const next = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
        const mounted = mountComponent('panel', { measure: true, children: { a: text('First'), b: text('Second') } });
        await next();

        // Assert
        const boxes = mounted.store.get('$.app.boxes') as { children: Record<string, { width: number; height: number }> };
        expect(Object.keys(boxes.children)).toEqual(['a', 'b']);
        expect(boxes.children['a']?.height).toBeGreaterThan(0);

        // Act
        mounted.store.set('$.app.children.c' as never, text('Third') as never);
        await next();
        await next();

        // Assert
        const after = mounted.store.get('$.app.boxes') as { children: Record<string, unknown> };
        expect(Object.keys(after.children)).toEqual(['a', 'b', 'c']);
    });

    it('should give a header row the fill of its solid or soft horizontal nav, and leave a row with a plain nav bare', () => {
        // Arrange
        const header = (variant: string): Record<string, unknown> => ({
            layout: { type: 'row' },
            children: {
                title: text('Ledgerly'),
                menu: { component: 'nav', orientation: 'horizontal', variant, children: { home: { component: 'menuItem', _label: 'Home' } } }
            }
        });
        const solid = mountComponent('panel', header('solid'));
        const soft = mountComponent('panel', header('soft'));
        const ghost = mountComponent('panel', header('ghost'));
        const bare = mountComponent('panel', { layout: { type: 'row' }, children: { title: text('Ledgerly') } });
        const fill = (element: Element): string => getComputedStyle(part(element, '.panel') as HTMLElement).backgroundColor;
        const navFill = (element: Element): string => {
            const nav = root(element).querySelector('ui-nav') as Element;
            return getComputedStyle(nav.shadowRoot?.querySelector('.nav') as HTMLElement).backgroundColor;
        };

        // Assert
        expect(fill(solid.element)).toBe(navFill(solid.element));
        expect(fill(soft.element)).toBe(navFill(soft.element));
        expect(fill(solid.element)).not.toBe(fill(bare.element));
        expect(fill(ghost.element)).toBe(fill(bare.element));
    });

    it('should drop the box of card sections and rule above each when divided, leave only space when plain, and leave a layout panel alone', () => {
        // Arrange
        const children = (): Record<string, unknown> => ({
            card: { component: 'card', _title: 'Sales', children: { body: text('12') } },
            layout: { component: 'panel', padding: 'none', children: { body: text('Plain') } }
        });
        const boxed = mountComponent('panel', { children: children() });
        const divided = mountComponent('panel', { sections: 'divided', children: children() });
        const plain = mountComponent('panel', { sections: 'plain', children: children() });
        const surface = (element: Element): CSSStyleDeclaration => {
            const card = part(element, '.body > sui-node > ui-card') as HTMLElement;
            return getComputedStyle(root(card).querySelector('.surface') as Element);
        };
        const host = (element: Element, selector: string): CSSStyleDeclaration => getComputedStyle(part(element, selector) as Element);

        // Assert
        expect(surface(boxed.element).borderTopColor).not.toBe('rgba(0, 0, 0, 0)');
        expect(surface(divided.element).borderTopColor).toBe('rgba(0, 0, 0, 0)');
        expect(surface(divided.element).boxShadow).toBe('none');
        expect(host(divided.element, '.body > sui-node > ui-card').borderTopStyle).toBe('solid');
        expect(host(divided.element, '.body > sui-node > ui-panel').borderTopStyle).toBe('none');
        expect(surface(plain.element).borderTopColor).toBe('rgba(0, 0, 0, 0)');
        expect(host(plain.element, '.body > sui-node > ui-card').borderTopStyle).toBe('none');
    });

    it('should name a landmark panel by its label, and give a plain panel no role', () => {
        // Arrange
        const nav = mountComponent('panel', { landmark: 'navigation', _label: 'Where you are' });
        const plain = mountComponent('panel', {});

        // Act
        const box = part(nav.element, '.panel');
        const plainBox = part(plain.element, '.panel');

        // Assert
        expect(box?.getAttribute('role')).toBe('navigation');
        expect(box?.getAttribute('aria-label')).toBe('Where you are');
        expect(plainBox?.hasAttribute('role')).toBe(false);
        expect(plainBox?.hasAttribute('aria-label')).toBe(false);
    });

    it('should draw a column of texts beside a growing child of a row as wide as its words, never one letter a line', () => {
        // Arrange
        const mounted = mountComponent('panel', {
            layout: { type: 'row' },
            children: {
                who: { component: 'panel', padding: 'none', layout: { type: 'column', gap: 'none' }, children: { name: text('Rae Morgan'), role: text('Owner') } },
                rest: { component: 'panel', padding: 'none', placement: { grow: 1 }, children: { note: text('Notes') } }
            }
        });

        // Act
        const [who] = boxes(mounted.element, '.body > sui-node');
        const name = all(mounted.element, '.body > sui-node')[0]?.firstElementChild?.shadowRoot?.querySelector('.body > sui-node > *');

        // Assert
        expect(who?.width).toBeGreaterThan(40);
        expect(box(name as Element).height).toBeLessThan(40);
    });

    it('should hide the body of a panel with no children', () => {
        // Arrange
        const mounted = mountComponent('panel', {});

        // Assert
        expect(getComputedStyle(part(mounted.element, '.body') as HTMLElement).display).toBe('none');
    });

    it('should default to a flat elevation and follow elevation raised', () => {
        // Arrange
        const flat = mountComponent('panel', { children: { a: text('A') } });
        const raised = mountComponent('panel', { elevation: 'raised', children: { a: text('A') } });

        // Assert
        expect(flat.element.getAttribute('elevation')).toBe('flat');
        expect(getComputedStyle(part(flat.element, '.panel') as HTMLElement).boxShadow).toBe('none');
        expect(getComputedStyle(part(raised.element, '.panel') as HTMLElement).boxShadow).not.toBe('none');
    });

    it('should draw a border only with variant outline', () => {
        // Arrange
        const plain = mountComponent('panel', {});
        const bordered = mountComponent('panel', { variant: 'outline' });
        const colour = (element: Element): string => getComputedStyle(part(element, '.panel') as HTMLElement).borderTopColor;

        // Assert
        expect(colour(plain.element)).toBe('rgba(0, 0, 0, 0)');
        expect(colour(bordered.element)).not.toBe('rgba(0, 0, 0, 0)');
    });

    it('should shrink the padding with density compact', () => {
        // Arrange
        const padding = (density: string): number =>
            parseFloat(getComputedStyle(part(mountComponent('panel', { density }).element, '.panel') as HTMLElement).paddingLeft);

        // Assert
        expect(padding('compact')).toBeLessThan(padding('spacious'));
    });

    it('should let a press on its own area through with passThrough, draw no surface there, and give its children theirs', () => {
        // Arrange
        const under = document.createElement('button');
        under.style.cssText = 'position: fixed; inset: 0; z-index: 0;';
        document.body.append(under);
        const mounted = mountComponent('panel', { passThrough: true, padding: 'none', children: { inner: { component: 'button', _title: 'Inner' } } });
        const element = mounted.element as HTMLElement;
        element.style.cssText = 'position: fixed; inset: 0; z-index: 1;';
        const button = part(element, '.body > sui-node > ui-button') as HTMLElement;
        const inner = box(button);
        /** The element hit at a point, down through the shadow roots */
        const deepest = (x: number, y: number): Element | null => {
            let found = document.elementFromPoint(x, y);
            while (found?.shadowRoot) {
                const next = found.shadowRoot.elementFromPoint(x, y);
                if (next === null || next === found) break;
                found = next;
            }
            return found;
        };

        // Act
        const empty = document.elementFromPoint(innerWidth - 5, innerHeight - 5);
        const child = deepest(inner.left + inner.width / 2, inner.top + inner.height / 2);
        const surface = getComputedStyle(part(element, '.panel') as HTMLElement);
        under.remove();

        // Assert
        expect(empty).toBe(under);
        expect(surface.backgroundColor).toBe('rgba(0, 0, 0, 0)');
        expect(surface.boxShadow).toBe('none');
        expect(child === button || button.shadowRoot?.contains(child)).toBe(true);
    });

    it('should drop the padding with padding none and step it with sm and lg', () => {
        // Arrange
        const padding = (value: string): number =>
            parseFloat(getComputedStyle(part(mountComponent('panel', { padding: value }).element, '.panel') as HTMLElement).paddingTop);

        // Assert
        expect(padding('none')).toBe(0);
        expect(padding('sm')).toBeLessThan(padding('md'));
        expect(padding('lg')).toBeGreaterThan(padding('md'));
    });

    it('should lay the children out as a column, a row, a grid, a region and ad hoc through layout and placement', () => {
        // Arrange
        const place = (layout: Record<string, unknown>, placed: Record<string, Record<string, unknown>>): DOMRect[] => {
            const mounted = mountComponent('panel', {
                layout,
                children: {
                    a: text('A', { placement: placed.a }),
                    b: text('B', { placement: placed.b }),
                    c: text('C', { placement: placed.c })
                }
            });
            return all(mounted.element, '.body > sui-node > ui-text').map(box);
        };

        // Act
        const column = place({ type: 'column' }, { a: {}, b: {}, c: {} });
        const row = place({ type: 'row' }, { a: {}, b: {}, c: {} });
        const grid = place({ type: 'grid', cols: 2 }, { a: {}, b: {}, c: {} });
        const region = place({ type: 'region' }, { a: { region: 'nw' }, b: { region: 'ne' }, c: { region: 'center' } });
        const adhoc = place({ type: 'adhoc' }, { a: { x: '0px', y: '0px' }, b: { x: '100px', y: '20px' }, c: { x: '50px', y: '40px' } });

        // Assert
        expect(column[1]?.top).toBeGreaterThan(column[0]?.top ?? 0);
        expect(column[1]?.left).toBe(column[0]?.left);
        expect(row[1]?.left).toBeGreaterThan(row[0]?.left ?? 0);
        expect(row[1]?.top).toBe(row[0]?.top);
        expect(grid[1]?.top).toBe(grid[0]?.top);
        expect(grid[2]?.top).toBeGreaterThan(grid[0]?.top ?? 0);
        expect(grid[2]?.left).toBe(grid[0]?.left);
        expect(region[1]?.left).toBeGreaterThan(region[0]?.left ?? 0);
        expect(region[2]?.top).toBeGreaterThan(region[0]?.top ?? 0);
        expect((adhoc[1]?.left ?? 0) - (adhoc[0]?.left ?? 0)).toBeCloseTo(100, 0);
        expect((adhoc[2]?.top ?? 0) - (adhoc[0]?.top ?? 0)).toBeCloseTo(40, 0);
    });

    it('should put the children of a row in the order their placement gives, and follow a change of it', async () => {
        // Arrange
        const mounted = mountComponent('panel', {
            layout: { type: 'row' },
            children: { a: text('A', { placement: { order: 2 } }), b: text('B', { placement: { order: 1 } }), c: text('C') }
        });
        const lefts = (): number[] => all(mounted.element, '.body > sui-node > ui-text').map((item) => box(item).left);
        const before = lefts();

        // Act
        mounted.store.set('$.app.children.c.placement', { order: 3 });
        await vi.waitFor(() => expect(lefts()[2]).toBeGreaterThan(lefts()[0] ?? 0));
        const after = lefts();

        // Assert
        expect(before[2]).toBeLessThan(before[1] ?? 0);
        expect(before[1]).toBeLessThan(before[0] ?? 0);
        expect(after[1]).toBeLessThan(after[0] ?? 0);
        expect(after[0]).toBeLessThan(after[2] ?? 0);
    });

    it('should write the width and height inside its padding and follow a resize', async () => {
        // Arrange
        const mounted = mountComponent('panel', { padding: 'sm', overflow: 'scroll', children: { a: text('A') } });
        const element = mounted.element as HTMLElement;
        element.style.display = 'block';
        element.style.inlineSize = '400px';
        element.style.blockSize = '300px';
        const inner = part(mounted.element, '.panel') as HTMLElement;
        await vi.waitFor(() => expect(mounted.store.get('$.app.width')).toBeGreaterThan(0));
        const first = { width: mounted.store.get('$.app.width'), height: mounted.store.get('$.app.height') };
        const style = getComputedStyle(inner);
        const expected = Math.round(inner.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight));

        // Act
        element.style.inlineSize = '250px';
        await vi.waitFor(() => expect(mounted.store.get('$.app.width')).toBeLessThan(first.width as number));

        // Assert
        expect(first.width).toBe(expected);
        expect(first.height).toBeGreaterThan(0);
        expect((first.width as number) - (mounted.store.get('$.app.width') as number)).toBeCloseTo(150, -1);
    });

    it('should render nested panels with their own layouts', () => {
        // Arrange
        const mounted = mountComponent('panel', {
            children: {
                heading: text('Outer', { textRole: 'heading' }),
                inner: {
                    component: 'panel',
                    layout: { type: 'row' },
                    children: { a: text('A'), b: text('B') }
                }
            }
        });
        const inner = part(mounted.element, '.body ui-panel') as HTMLElement;
        const [a, b] = all(inner, '.body ui-text').map(box);
        const heading = part(mounted.element, '.body > sui-node > ui-text') as HTMLElement;

        // Assert
        expect(b?.left).toBeGreaterThan(a?.left ?? 0);
        expect(b?.top).toBe(a?.top);
        expect(box(inner).top).toBeGreaterThan(box(heading).top);
    });

    it('should fill the height a column gives it with grow, so its own growing child fills it in turn', () => {
        // Arrange
        const mounted = mountComponent('panel', {
            padding: 'none',
            layout: { type: 'column' },
            children: {
                header: text('Header'),
                body: { component: 'panel', padding: 'none', placement: { grow: 1 }, layout: { type: 'column' }, children: { fill: { component: 'panel', placement: { grow: 1 } } } },
                footer: text('Footer')
            }
        });

        // Act: a min-height, as an app gives its screen, is no definite height for a percentage to resolve against
        (mounted.element as HTMLElement).style.minHeight = '400px';
        const body = part(mounted.element, '.body ui-panel') as HTMLElement;
        const fill = part(body, '.body ui-panel') as HTMLElement;
        const footer = all(mounted.element, '.body > sui-node')[2]?.firstElementChild as HTMLElement;

        // Assert
        expect(box(body).height).toBeGreaterThan(300);
        expect(box(part(body, '.panel') as HTMLElement).height).toBeCloseTo(box(body).height, 0);
        // Inside the body's border, a pixel each side
        expect(box(fill).height).toBeGreaterThanOrEqual(box(body).height - 2);
        expect(box(footer).bottom).toBeGreaterThanOrEqual(box(mounted.element).bottom - 2);
    });

    it('should add a child after load without re-creating the others', () => {
        // Arrange
        const mounted = mountComponent('panel', { children: { a: text('A'), b: text('B') } });
        const [a, b] = all(mounted.element, '.body > sui-node');

        // Act
        mounted.store.set('$.app.children.c', text('C'));

        // Assert
        const after = all(mounted.element, '.body > sui-node');
        expect(texts(mounted.element, '.body > sui-node')).toEqual(['A', 'B', 'C']);
        expect(after[0]).toBe(a);
        expect(after[1]).toBe(b);
    });

    it('should remove a child and reorder the keys without re-creating the others', () => {
        // Arrange
        const mounted = mountComponent('panel', { children: { a: text('A'), b: text('B'), c: text('C') } });
        const [a, , c] = all(mounted.element, '.body > sui-node');

        // Act
        mounted.store.replace('$.app.children', { c: text('C'), a: text('A') });

        // Assert
        const after = all(mounted.element, '.body > sui-node');
        expect(texts(mounted.element, '.body > sui-node')).toEqual(['C', 'A']);
        expect(after[0]).toBe(c);
        expect(after[1]).toBe(a);
    });

    it('should show children that were added to a panel that had none', () => {
        // Arrange
        const mounted = mountComponent('panel', {});

        // Act
        mounted.store.set('$.app.children', { a: text('Late') });

        // Assert
        expect(texts(mounted.element, '.body > sui-node')).toEqual(['Late']);
        expect(getComputedStyle(part(mounted.element, '.body') as HTMLElement).display).not.toBe('none');
    });

    it("should run a flow panel's children as one line of text", () => {
        // Arrange
        const mounted = mountComponent('panel', {
            flow: true,
            layout: { type: 'row', wrap: true },
            children: { a: text('Data belongs to '), b: { component: 'panel', flow: true, children: { name: text('Northwind') } }, c: text("'s team.") }
        });
        const inner = part(mounted.element, '[layout-host] > sui-node > ui-panel') as Element;
        /** The box of a text's words, without the white space around them */
        const words = (item: Element): DOMRect => box(root(item).querySelector('.text') as Element);

        // Act
        const [a, c] = all(mounted.element, '[layout-host] > sui-node > ui-text').map(words) as [DOMRect, DOMRect];
        const name = words(root(inner).querySelector('[layout-host] > sui-node > ui-text') as Element);

        // Assert
        expect(getComputedStyle(inner).display).toBe('inline');
        expect(name.left - a.right).toBeLessThan(1);
        expect(c.left - name.right).toBeLessThan(1);
        expect(c.top).toBeCloseTo(a.top, 0);
    });
});

describe('toolbar in Chromium', () => {
    afterEach(() => {
        mountComponent.unmountAll();
    });

    const buttons = { a: { component: 'button', _title: 'A' }, b: { component: 'button', _title: 'B' } };
    const bounds = (align: string): { host: DOMRect; first: DOMRect; last: DOMRect } => {
        const mounted = mountComponent('toolbar', { justify: align, children: buttons });
        const items = boxes(mounted.element, '.row > sui-node');
        return { host: box(part(mounted.element, '.row') as HTMLElement), first: items[0] as DOMRect, last: items[1] as DOMRect };
    };

    it('should move the buttons that do not fit into a more menu with overflow collapse in order from the end', async () => {
        // Arrange
        const children = {
            search: { component: 'textField', _label: 'Search' },
            a: { component: 'button', _title: 'Alpha' },
            b: { component: 'button', _title: 'Bravo' },
            c: { component: 'button', _title: 'Charlie' },
            d: { component: 'button', _title: 'Delta' }
        };
        const mounted = mountComponent('toolbar', { overflow: 'collapse', children });
        (mounted.element as HTMLElement).style.width = '360px';
        await new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));

        // Act
        const row = part(mounted.element, '.row') as HTMLElement;
        const moved = all(mounted.element, '.row > sui-node[data-collapsed]').map((node) => (node.getAttribute('state') ?? '').split('.').pop());
        const entries = all(mounted.element, '.more-item').filter((entry) => !entry.hidden).map((entry) => entry.dataset.key);

        // Assert
        expect(moved.length).toBeGreaterThan(0);
        expect(moved).not.toContain('search');
        expect(entries).toEqual(moved);
        expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth + 1);
    });

    it('should draw the controls that are not buttons and do not fit at the top of the more menu', async () => {
        // Arrange
        const children = {
            a: { component: 'button', _title: 'Alpha' },
            first: { component: 'textField', _label: 'First' },
            second: { component: 'textField', _label: 'Second' },
            b: { component: 'button', _title: 'Bravo' }
        };
        const mounted = mountComponent('toolbar', { overflow: 'collapse', children });
        (mounted.element as HTMLElement).style.width = '200px';
        await new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));

        // Act
        const row = part(mounted.element, '.row') as HTMLElement;
        const fields = all(mounted.element, '.more-fields sui-node').map((node) => (node.getAttribute('state') ?? '').split('.').pop());
        const entries = all(mounted.element, '.more-item').filter((entry) => !entry.hidden).map((entry) => entry.dataset.key);

        // Assert
        expect(mounted.store.get('$.app.collapsedKeys')).toEqual(['first', 'second', 'b']);
        expect(fields).toEqual(['first', 'second']);
        expect(entries).toEqual(['b']);
        expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth + 1);
    });

    it('should render the children as a row in key order', () => {
        // Arrange
        const mounted = mountComponent('toolbar', { children: { b: text('Second'), a: text('First') } });
        const [b, a] = boxes(mounted.element, '.row > sui-node');

        // Assert
        expect(part(mounted.element, '.row')?.getAttribute('role')).toBe('toolbar');
        expect(texts(mounted.element, '.row > sui-node')).toEqual(['Second', 'First']);
        expect(a?.left).toBeGreaterThan(b?.left ?? 0);
        expect(a?.top).toBe(b?.top);
    });

    it('should align the row to the start, center, end or between', () => {
        // Arrange
        const start = bounds('start');
        const center = bounds('center');
        const end = bounds('end');
        const between = bounds('between');

        // Assert
        expect(start.first.left - start.host.left).toBeLessThan(center.first.left - center.host.left);
        expect(center.first.left - center.host.left).toBeLessThan(end.first.left - end.host.left);
        expect(end.host.right - end.last.right).toBeLessThan(center.host.right - center.last.right);
        expect(between.last.right).toBeGreaterThan(start.last.right);
        expect(between.first.left - between.host.left).toBeCloseTo(start.first.left - start.host.left, 0);
    });

    it('should wrap the children only with overflow wrap', () => {
        // Arrange
        const many = Object.fromEntries(Array.from({ length: 12 }, (_, index) => [`k${index}`, { component: 'button', _title: `Button number ${index}` }]));
        const narrow = (wrap: boolean): HTMLElement => {
            const mounted = mountComponent('toolbar', { overflow: wrap ? 'wrap' : 'scroll', children: many });
            mounted.host.style.width = '320px';
            return part(mounted.element, '.row') as HTMLElement;
        };
        const tops = (row: HTMLElement): Set<number> => new Set(Array.from(row.querySelectorAll(':scope > sui-node')).map((item) => Math.round(box(item.firstElementChild as Element).top)));

        // Assert
        expect(tops(narrow(false)).size).toBe(1);
        expect(tops(narrow(true)).size).toBeGreaterThan(1);
    });

    it('should reject a layout, because the toolbar lays its children out itself', () => {
        // Assert
        expect(() => mountComponent('toolbar', { layout: { type: 'column' }, children: buttons })).toThrow(/SUI-LAYOUT-UNSUPPORTED/);
    });

    it('should add and remove children after load without re-creating the others', () => {
        // Arrange
        const mounted = mountComponent('toolbar', { children: { a: text('A'), b: text('B') } });
        const [a] = all(mounted.element, '.row > sui-node');

        // Act
        mounted.store.set('$.app.children.c', text('C'));
        mounted.store.replace('$.app.children', { a: text('A'), c: text('C') });

        // Assert
        expect(texts(mounted.element, '.row > sui-node')).toEqual(['A', 'C']);
        expect(all(mounted.element, '.row > sui-node')[0]).toBe(a);
    });

    it('should show nothing and not fail with no children', () => {
        // Arrange
        const mounted = mountComponent('toolbar', {});

        // Assert
        expect(all(mounted.element, '.row > sui-node')).toHaveLength(0);
    });

    it('should work as a child of a panel', () => {
        // Arrange
        const mounted = mountComponent('panel', {
            children: { bar: { component: 'toolbar', justify: 'end', children: buttons } }
        });
        const bar = part(mounted.element, '.body ui-toolbar') as HTMLElement;

        // Assert
        expect(bar.getAttribute('justify')).toBe('end');
        expect(all(bar, '.row ui-button')).toHaveLength(2);
    });

    it('should leave a child out below its hideBelow width and show a showBelow child only below it', () => {
        // Arrange
        const children = {
            full: { component: 'button', _title: 'Reply all', placement: { hideBelow: 'md' } },
            short: { component: 'button', _title: 'Reply', placement: { showBelow: 'md' } },
            always: { component: 'button', _title: 'Delete' }
        };
        const shown = (width: string): string[] => {
            const mounted = mountComponent('panel', { layout: { type: 'column' }, children: { bar: { component: 'toolbar', children } } });
            mounted.host.style.width = width;
            const bar = part(mounted.element, '.body ui-toolbar') as HTMLElement;
            return all(bar, '.row > sui-node')
                .filter((node) => getComputedStyle(node.firstElementChild as Element).display !== 'none')
                .map((node) => (node.getAttribute('state') ?? '').split('.').pop() as string);
        };

        // Act
        const wide = shown('900px');
        const narrow = shown('400px');

        // Assert
        expect(wide).toEqual(['full', 'always']);
        expect(narrow).toEqual(['short', 'always']);
    });

    it('should leave a child hidden below its width out of the more menu of overflow collapse', async () => {
        // Arrange
        const children = {
            a: { component: 'button', _title: 'Alpha' },
            b: { component: 'button', _title: 'Bravo' },
            wide: { component: 'button', _title: 'Only on a wide screen', placement: { hideBelow: 'lg' } },
            c: { component: 'button', _title: 'Charlie' },
            d: { component: 'button', _title: 'Delta' },
            e: { component: 'button', _title: 'Echo' }
        };
        const mounted = mountComponent('panel', { layout: { type: 'column' }, children: { bar: { component: 'toolbar', overflow: 'collapse', children } } });
        mounted.host.style.width = '260px';
        await new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));

        // Act
        const moved = mounted.store.get('$.app.children.bar.collapsedKeys') as string[];

        // Assert
        expect(moved.length).toBeGreaterThan(0);
        expect(moved).not.toContain('wide');
    });

    it('should hide an empty body whatever layout it is given, also when it collapses', () => {
        // Arrange
        const layouts = [{ type: 'row' }, { type: 'grid', cols: 3 }, { type: 'region' }, { type: 'row', collapseBelow: 'xl' }];
        const components: [string, Record<string, unknown>][] = [
            ['panel', {}],
            ['card', { _title: 'Empty' }],
            ['form', {}],
            ['disclosure', { _title: 'Empty', open: true }],
            ['window', { _title: 'Empty' }]
        ];

        // Act
        const shown = components.flatMap(([component, properties]) =>
            layouts.map((layout) => {
                const mounted = mountComponent(component, { ...properties, layout, children: {} });
                const body = part(mounted.element, '[layout-host]') as HTMLElement;
                return `${component} ${JSON.stringify(layout)} ${getComputedStyle(body).display}`;
            })
        );

        // Assert
        expect(shown.filter((line) => !line.endsWith(' none'))).toEqual([]);
    });

    it('should lay out the children of a form by its own layout', () => {
        // Arrange
        const mounted = mountComponent('form', {
            layout: { type: 'row' },
            children: { a: { component: 'textField', _label: 'A' }, b: { component: 'textField', _label: 'B' } }
        });

        // Act
        const [a, b] = all(mounted.element, '[layout-host] > sui-node > *').map(box) as [DOMRect, DOMRect];

        // Assert
        expect(b.left).toBeGreaterThan(a.left);
        expect(b.top).toBeCloseTo(a.top, 0);
    });

    it('should move a stowed panel out past its edge and hide it, and bring it back with stow none', async () => {
        // Arrange
        const mounted = mountComponent('panel', { variant: 'outline', children: { a: text('Bar') } });
        const home = box(mounted.element);

        // Act
        const moved = (): Promise<void> =>
            new Promise((resolve) => {
                const end = (event: Event): void => {
                    if ((event as TransitionEvent).propertyName !== 'transform') return;
                    mounted.element.removeEventListener('transitionend', end);
                    resolve();
                };
                mounted.element.addEventListener('transitionend', end);
            });
        let done = moved();
        mounted.store.set('$.app.stow', 'down');
        await done;
        const stowed = box(mounted.element);
        const stowedVisibility = getComputedStyle(mounted.element).visibility;
        done = moved();
        mounted.store.set('$.app.stow', 'none');
        await done;

        // Assert
        expect(stowed.top).toBeGreaterThanOrEqual(window.innerHeight);
        expect(stowedVisibility).toBe('hidden');
        expect(box(mounted.element).top).toBeCloseTo(home.top, 0);
        expect(getComputedStyle(mounted.element).visibility).toBe('visible');
    });
});

describe('toolbar looks in Chromium', () => {
    afterEach(() => {
        mountComponent.unmountAll();
    });

    it('should fill the bar with variant soft and border it with variant outline', () => {
        // Arrange
        const plain = mountComponent('toolbar', { children: { a: text('One') } });
        const soft = mountComponent('toolbar', { children: { a: text('One') }, variant: 'soft' });
        const outlined = mountComponent('toolbar', { children: { a: text('One') }, variant: 'outline' });

        // Act
        const row = (element: Element): CSSStyleDeclaration => getComputedStyle(part(element, '.row') as HTMLElement);

        // Assert
        expect(row(soft.element).backgroundColor).not.toBe(row(plain.element).backgroundColor);
        expect(row(plain.element).borderTopWidth).toBe('0px');
        expect(row(outlined.element).borderTopWidth).toBe('1px');
    });
});
