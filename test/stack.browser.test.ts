import { afterEach, describe, expect, it } from 'vitest';
import { mountComponent } from './harness/mountComponent.js';
import type { NodeState } from './harness/createMountComponent.js';

/** stackBelow: components that stack while the layout they sit in is narrower than a breakpoint */

const frames = async (count: number): Promise<void> => {
    for (let n = 0; n < count; n++) await new Promise((resolve) => requestAnimationFrame(resolve));
};

/** The first element with `tag` below `from`, crossing shadow roots */
function findDeep(from: ParentNode, tag: string): Element | undefined {
    for (const candidate of Array.from(from.querySelectorAll('*'))) {
        if (candidate.localName === tag) return candidate;
        const inner = candidate.shadowRoot ? findDeep(candidate.shadowRoot, tag) : undefined;
        if (inner) return inner;
    }
    return undefined;
}

const part = (element: Element, selector: string): HTMLElement => element.shadowRoot?.querySelector(selector) as HTMLElement;

/** A column panel `width` px wide holding `node`; the panel's layout is the width that decides */
const mountIn = async (width: number, node: NodeState, tag: string) => {
    const mounted = mountComponent('panel', { layout: { type: 'column' }, children: { one: node } });
    mounted.host.style.inlineSize = `${width}px`;
    await frames(3);
    return { ...mounted, inner: findDeep(mounted.host, tag) as Element };
};

const actions = { day: { _label: 'Day' }, week: { _label: 'Week' }, month: { _label: 'Month' } };
const ONE = '$.app.children.one';

describe('stackBelow in Chromium', () => {
    afterEach(() => {
        mountComponent.unmountAll();
    });

    it('should stack a buttonGroup below its breakpoint and keep it in a row above it', async () => {
        // Arrange and Act
        const narrow = await mountIn(390, { component: 'buttonGroup', actions, stackBelow: 'sm' }, 'ui-button-group');
        const wide = await mountIn(600, { component: 'buttonGroup', actions, stackBelow: 'sm' }, 'ui-button-group');

        // Assert
        expect(narrow.store.get(`${ONE}.stacked`)).toBe(true);
        expect(narrow.inner.hasAttribute('stacked')).toBe(true);
        expect(getComputedStyle(part(narrow.inner, '.group')).flexDirection).toBe('column');
        expect(wide.store.get(`${ONE}.stacked`)).toBe(false);
        expect(getComputedStyle(part(wide.inner, '.group')).flexDirection).not.toBe('column');
    });

    it('should never stack for none, the default of buttonGroup', async () => {
        // Arrange and Act
        const mounted = await mountIn(300, { component: 'buttonGroup', actions }, 'ui-button-group');

        // Assert
        expect(mounted.store.get(`${ONE}.stacked`)).toBe(false);
    });

    it('should say a stacked segmented is vertical', async () => {
        // Arrange and Act
        const mounted = await mountIn(390, { component: 'segmented', options: { list: { _label: 'List' }, grid: { _label: 'Grid' } }, stackBelow: 'md' }, 'ui-segmented');

        // Assert
        expect(part(mounted.inner, '.group').getAttribute('aria-orientation')).toBe('vertical');
    });

    it('should put a descriptionList in one column below md by default', async () => {
        // Arrange
        const items = { a: { _term: 'A', field: 'a' }, b: { _term: 'B', field: 'b' } };

        // Act
        const narrow = await mountIn(600, { component: 'descriptionList', columns: 2, items, record: { a: 1, b: 2 } }, 'ui-description-list');
        const wide = await mountIn(1000, { component: 'descriptionList', columns: 2, items, record: { a: 1, b: 2 } }, 'ui-description-list');

        // Assert
        expect(getComputedStyle(part(narrow.inner, '.list')).gridTemplateColumns.split(' ')).toHaveLength(1);
        expect(getComputedStyle(part(wide.inner, '.list')).gridTemplateColumns.split(' ')).toHaveLength(2);
    });

    it('should stand the panes of a splitPane one above the other below md and hide the divider', async () => {
        // Arrange
        const node = { component: 'splitPane', start: { component: 'text', _text: 'Start' }, end: { component: 'text', _text: 'End' } };

        // Act
        const narrow = await mountIn(600, node, 'ui-split-pane');
        const wide = await mountIn(1000, node, 'ui-split-pane');

        // Assert
        expect(getComputedStyle(part(narrow.inner, '.divider')).display).toBe('none');
        expect(getComputedStyle(part(wide.inner, '.divider')).display).not.toBe('none');
    });

    it('should hand a form\'s left titles on as top below sm, and left again above it', async () => {
        // Arrange
        const form = { component: 'form', titlePosition: 'left', children: { name: { component: 'textField', _label: 'Name' } } };

        // Act
        const narrow = await mountIn(390, form, 'ui-text-field');
        const wide = await mountIn(600, form, 'ui-text-field');

        // Assert
        expect(narrow.inner.getAttribute('form-title-position')).toBe('top');
        expect(wide.inner.getAttribute('form-title-position')).toBe('left');
    });
    it('should draw a table as cards below sm, one titled line per column, and as rows above it', async () => {
        // Arrange
        const node = {
            component: 'table',
            stackBelow: 'sm',
            items: [{ id: 'a', name: 'Ada', total: 12 }, { id: 'b', name: 'Bo', total: 7 }],
            columns: { name: { _title: 'Name', field: 'name' }, total: { _title: 'Total', field: 'total', align: 'end' } }
        };

        // Act
        const narrow = await mountIn(390, node, 'ui-table');
        const wide = await mountIn(600, node, 'ui-table');
        await frames(2);

        // Assert
        expect(narrow.inner.hasAttribute('stacked')).toBe(true);
        expect(getComputedStyle(part(narrow.inner, '.head-row')).display).toBe('none');
        const row = findDeep(narrow.inner.shadowRoot as ShadowRoot, 'ui-table-row') as Element;
        const line = part(row, '.row');
        expect(getComputedStyle(line).gridTemplateColumns.split(' ')).toHaveLength(1);
        const label = getComputedStyle(part(row, '.cell'), '::before');
        expect(label.content).toBe('"Name" / ""');
        expect(label.display).toBe('block');
        const endLabel = getComputedStyle(row.shadowRoot?.querySelectorAll('.cell')[1] as Element, '::before');
        expect(endLabel.content).toBe('"Total" / ""');
        expect(endLabel.textAlign).toBe('start');
        expect(line.getBoundingClientRect().height).toBeGreaterThan(2 * part(row, '.cell').getBoundingClientRect().height - 1);
        expect(wide.inner.hasAttribute('stacked')).toBe(false);
        expect(getComputedStyle(part(wide.inner, '.head-row')).display).not.toBe('none');
        const wideRow = findDeep(wide.inner.shadowRoot as ShadowRoot, 'ui-table-row') as Element;
        expect(getComputedStyle(part(wideRow, '.row')).gridTemplateColumns.split(' ')).toHaveLength(2);
        expect(part(wideRow, '.cell').hasAttribute('data-label')).toBe(false);
    });
    it('should give a stacked table a sort bar and a titled filter row, sorting and filtering as the headers do', async () => {
        // Arrange
        const node = {
            component: 'table',
            stackBelow: 'sm',
            items: [{ id: 'a', name: 'Ada', total: 12 }, { id: 'b', name: 'Bo', total: 7 }],
            columns: {
                name: { _title: 'Name', field: 'name', sortable: true, filter: 'text' },
                total: { _title: 'Total', field: 'total', sortable: true }
            }
        };
        const mounted = await mountIn(390, node, 'ui-table');
        const sorts: unknown[] = [];
        mounted.inner.addEventListener('sort', (event) => sorts.push((event as CustomEvent).detail));
        const select = part(mounted.inner, '.stack-sort-field') as unknown as HTMLSelectElement;

        // Act
        select.value = 'total';
        select.dispatchEvent(new Event('input', { bubbles: true }));
        await frames(2);
        part(mounted.inner, '.stack-sort-direction').click();
        await frames(2);

        // Assert
        expect(sorts).toEqual([{ sortBy: 'total', sortDir: 'asc' }, { sortBy: 'total', sortDir: 'desc' }]);
        expect(part(mounted.inner, '.stack-sort-direction').getAttribute('aria-label')).toBe('Descending, press for ascending');
        const cells = Array.from(mounted.inner.shadowRoot?.querySelectorAll<HTMLElement>('.filter-cell') ?? []);
        expect(cells.map((cell) => getComputedStyle(cell).display)).toEqual(['flex', 'none']);
        expect(cells[0]?.querySelector('.filter-title')?.textContent).toBe('Name');
    });

    it('should filter a stacked table by what is typed in its filter row', async () => {
        // Arrange
        const node = {
            component: 'table',
            stackBelow: 'sm',
            items: [{ id: 'a', name: 'Ada' }, { id: 'b', name: 'Bo' }],
            columns: { name: { _title: 'Name', field: 'name', filter: 'text' } }
        };
        const mounted = await mountIn(390, node, 'ui-table');
        const filter = part(mounted.inner, '.filter') as unknown as HTMLInputElement;

        // Act
        filter.value = 'bo';
        filter.dispatchEvent(new Event('input', { bubbles: true }));
        await frames(4);

        // Assert
        expect(mounted.store.get(`${ONE}.filters`)).toEqual({ name: 'bo' });
        const list = mounted.inner.shadowRoot?.querySelector('ui-record-list')?.shadowRoot;
        const shown = Array.from(list?.querySelectorAll<HTMLElement>('.slot') ?? []).filter((slot) => !slot.hidden);
        expect(shown.map((slot) => slot.querySelector('sui-node')?.firstElementChild?.shadowRoot?.querySelector('.cell')?.textContent?.trim())).toEqual(['Bo']);
    });
    it('should put the media of a horizontal card beside its content, and above it below sm', async () => {
        // Arrange
        const node = {
            component: 'card',
            orientation: 'horizontal',
            _title: 'Ada',
            media: { component: 'text', _text: 'Picture' },
            children: { body: { component: 'text', _text: 'Body' } }
        };

        // Act
        const narrow = await mountIn(390, node, 'ui-card');
        const wide = await mountIn(600, node, 'ui-card');

        // Assert
        expect(narrow.inner.hasAttribute('stacked')).toBe(true);
        expect(getComputedStyle(part(narrow.inner, '.surface')).display).toBe('flex');
        expect(wide.inner.hasAttribute('stacked')).toBe(false);
        expect(getComputedStyle(part(wide.inner, '.surface')).display).toBe('grid');
        const media = part(wide.inner, '.media').getBoundingClientRect();
        const header = part(wide.inner, '.header').getBoundingClientRect();
        expect(header.left).toBeGreaterThanOrEqual(media.right);
        expect(header.top).toBeLessThan(media.bottom);
    });
});
