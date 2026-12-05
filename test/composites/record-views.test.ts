import { createStore } from '@punyts/state';
import type { ControllerContext } from '@punyts/stateui';
import { runtimePath } from '@punyts/stateui-app/core';
// The built controllers, whose imports resolve beside the built shared modules
import board from '../../.test-build/real/components/board.controller.js';
import descriptionList from '../../.test-build/real/components/descriptionList.controller.js';
import list from '../../.test-build/real/components/list.controller.js';
import recordGrid from '../../.test-build/real/components/recordGrid.controller.js';
import table from '../../.test-build/real/components/table.controller.js';
import tree from '../../.test-build/real/components/tree.controller.js';

type Controller = (context: ControllerContext) => { dispose?: () => void };

const ROOMS = [
    { id: 'r1', name: 'Lobby', floor: 1 },
    { id: 'r2', name: 'Lab', floor: 2 },
    { id: 'r3', name: 'Office', floor: 2 }
];

/** Resize observers that report only when a test calls `resize` */
const observers: { callback: ResizeObserverCallback; targets: Element[] }[] = [];
class FakeResizeObserver {
    private readonly entry: { callback: ResizeObserverCallback; targets: Element[] };
    constructor(callback: ResizeObserverCallback) {
        this.entry = { callback, targets: [] };
        observers.push(this.entry);
    }
    observe(target: Element): void {
        this.entry.targets.push(target);
    }
    unobserve(): void {}
    disconnect(): void {
        this.entry.targets = [];
    }
}
const resize = (target: Element, width: number): void => {
    for (const observer of observers) {
        if (!observer.targets.includes(target)) continue;
        observer.callback([{ target, contentRect: { width, height: 400 } } as unknown as ResizeObserverEntry], observer as unknown as ResizeObserver);
    }
};

const mount = (controller: unknown, tag: string, node: Record<string, unknown>) => {
    const store = createStore({ runtime: {}, app: node });
    const element = document.createElement(tag);
    element.attachShadow({ mode: 'open' });
    const members = (controller as Controller)({ element, store, basePath: '$.app' } as unknown as ControllerContext);
    return { store, element, members };
};

const orderOf = (store: ReturnType<typeof createStore>): unknown => store.get(`${runtimePath('$.app')}.order`);

beforeEach(() => {
    observers.length = 0;
    vi.stubGlobal('ResizeObserver', FakeResizeObserver);
});

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('table columns at a narrow width', () => {
    it('should hide a hideBelow column below its breakpoint and drop its track', () => {
        // Arrange
        const { element, members } = mount(table, 'ui-table', {
            component: 'table',
            items: ROOMS,
            columns: { name: { _title: 'Name', field: 'name', minWidth: '7.5rem' }, floor: { _title: 'Floor', field: 'floor', hideBelow: 'sm' } }
        });
        const host = element as HTMLElement;
        const wide = host.style.getPropertyValue('--table-columns');

        // Act
        resize(host, 375);

        // Assert
        expect(wide).toBe('minmax(7.5rem, 1fr) minmax(0, 1fr)');
        expect(host.style.getPropertyValue('--table-columns')).toBe('minmax(7.5rem, 1fr)');
        expect(host.style.getPropertyValue('--table-min')).toBe('calc(7.5rem)');
        expect(host.style.getPropertyValue('--table-hide-1')).toBe('none');
        members.dispose?.();
    });

    it('should show the column again when the table is wide enough', () => {
        // Arrange
        const { element, members } = mount(table, 'ui-table', {
            component: 'table',
            items: ROOMS,
            columns: { name: { field: 'name' }, floor: { field: 'floor', hideBelow: 'md' } }
        });
        const host = element as HTMLElement;
        resize(host, 375);

        // Act
        resize(host, 900);

        // Assert
        expect(host.style.getPropertyValue('--table-hide-1')).toBe('');
        expect(host.style.getPropertyValue('--table-columns')).toBe('minmax(0, 1fr) minmax(0, 1fr)');
        members.dispose?.();
    });
});

describe('where on record views', () => {
    it('should keep only the table rows whose fields hold the where values', () => {
        // Arrange and Act
        const { store, members } = mount(table, 'ui-table', { component: 'table', items: ROOMS, where: { floor: '2' }, columns: { name: { field: 'name' } } });

        // Assert
        expect(orderOf(store)).toEqual(['r2', 'r3']);
        members.dispose?.();
    });

    it('should keep only the list records whose fields hold the where values', () => {
        // Arrange and Act
        const { store, members } = mount(list, 'ui-list', { component: 'list', items: ROOMS, where: { floor: '1' } });

        // Assert
        expect(orderOf(store)).toEqual(['r1']);
        members.dispose?.();
    });

    it('should show a record grid only the records the where filter keeps, in the given order', () => {
        // Arrange
        const { store, members } = mount(recordGrid, 'ui-record-grid', { component: 'recordGrid', records: ROOMS, order: ['r3', 'r1', 'r2'], where: { floor: '2' } });
        const filtered = orderOf(store);

        // Act
        store.set('$.app.where', {});

        // Assert
        expect(filtered).toEqual(['r3', 'r2']);
        expect(orderOf(store)).toEqual(['r3', 'r1', 'r2']);
        members.dispose?.();
    });
});

describe('default rows', () => {
    it('should give a board with no card node a runtime card titled by labelField, and leave the document alone', () => {
        // Arrange and Act
        const { store, members } = mount(board, 'ui-board', { component: 'board', records: [], columnField: 'status', labelField: 'name', columns: { todo: { _title: 'To do' } } });

        // Assert
        expect(store.get(`${runtimePath('$.app')}.card`)).toEqual({ component: 'card', padding: 'sm', '<-_title': '$row.name' });
        expect(store.get('$.app.card')).toBeUndefined();
        members.dispose?.();
    });

    it('should follow labelField after a remount, and draw an authored card as written', () => {
        // Arrange
        const first = mount(board, 'ui-board', { component: 'board', records: [], labelField: 'name', columns: { todo: {} } });
        first.members.dispose?.();
        const node = first.store.get('$.app') as Record<string, unknown>;
        const second = mount(board, 'ui-board', { ...JSON.parse(JSON.stringify(node)), labelField: 'title' });

        // Act
        second.store.set('$.app.labelField', 'code');
        const followed = second.store.get(`${runtimePath('$.app')}.card`);
        second.store.set('$.app.card', { component: 'card', '<-_title': '$row.subject' });

        // Assert
        expect(followed).toEqual({ component: 'card', padding: 'sm', '<-_title': '$row.code' });
        expect(second.store.get(`${runtimePath('$.app')}.card`)).toEqual({ component: 'card', '<-_title': '$row.subject' });
        second.members.dispose?.();
    });

    it('should point the tree default row at labelField in the runtime, and leave the document alone', () => {
        // Arrange and Act
        const { store, members } = mount(tree, 'ui-tree', {
            component: 'tree',
            records: [{ id: 'a', name: 'Root' }],
            labelField: 'name',
            row: { component: 'text', truncate: 1, '<-_text': '$row.label' }
        });

        // Assert
        expect(store.get(`${runtimePath('$.app')}.row`)).toEqual({ component: 'text', truncate: 1, '<-_text': '$row.name' });
        expect(store.get('$.app.row')).toEqual({ component: 'text', truncate: 1, '<-_text': '$row.label' });
        members.dispose?.();
    });

    it('should draw an authored tree row as written, whatever labelField is', () => {
        // Arrange and Act
        const { store, members } = mount(tree, 'ui-tree', {
            component: 'tree',
            records: [{ id: 'a', name: 'Root' }],
            labelField: 'name',
            row: { component: 'text', truncate: 1, '<-_text': '$row.code' }
        });

        // Assert
        expect(store.get(`${runtimePath('$.app')}.row`)).toEqual({ component: 'text', truncate: 1, '<-_text': '$row.code' });
        members.dispose?.();
    });
});

describe('descriptionList options', () => {
    it('should show the label of a code that has an option, and the code itself otherwise', () => {
        // Arrange and Act
        const { store, members } = mount(descriptionList, 'ui-description-list', {
            component: 'descriptionList',
            record: { status: 'inReview', licence: 'ccBy40' },
            items: { status: { _term: 'Status', field: 'status', options: { inReview: { _label: 'In review' } } }, licence: { _term: 'Licence', field: 'licence' } }
        });

        // Assert
        expect(store.get('$.app.rows.status.text')).toBe('In review');
        expect(store.get('$.app.rows.licence.text')).toBe('ccBy40');
        members.dispose?.();
    });
});
