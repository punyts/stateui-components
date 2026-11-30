import { createStore } from '@punyts/state';
import type { ControllerContext } from '@punyts/stateui';
// The built controller, whose imports resolve beside the built shared modules
import controller from '../../.test-build/real/components/treeDiagram.controller.js';

const NODES = {
    app: { label: 'Shop' },
    data: { label: 'Data', parent: 'app' },
    screens: { label: 'Screens', parent: 'app' }
};

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** The controller over a store, without its view: no card is drawn, so every card is laid out at size 0 */
const start = (node: Record<string, unknown> = {}) => {
    const store = createStore({ runtime: {}, app: { component: 'treeDiagram', nodes: NODES, ...node } });
    const element = document.createElement('ui-tree-diagram');
    element.attachShadow({ mode: 'open' });
    const members = controller({ element, store, basePath: '$.app' } as unknown as ControllerContext);
    return { store, members, element };
};

describe('treeDiagram controller', () => {
    it('should lay out the records and draw at full size before the host is measured', async () => {
        // Arrange
        const { store, members } = start();

        // Act
        await flush();

        // Assert
        expect(store.get('$.app.width')).toBeGreaterThan(0);
        expect(store.get('$.app.height')).toBeGreaterThan(0);
        expect(Object.keys(store.get('$.app.edges') as object)).toHaveLength(2);
        expect(store.get('$.app.scale')).toBe(1);
        members.dispose();
    });

    it('should place the cards again when a write drops the size it laid out', async () => {
        // Arrange
        const { store, members } = start();
        await flush();
        const width = store.get('$.app.width');
        const height = store.get('$.app.height');

        // Act
        store.set('$.app.width', 0);
        store.set('$.app.height', 0);
        await flush();

        // Assert
        expect(store.get('$.app.width')).toBe(width);
        expect(store.get('$.app.height')).toBe(height);
        expect(Object.keys(store.get('$.app.edges') as object)).toHaveLength(2);
        expect(store.get('$.app.scale')).toBe(1);
        members.dispose();
    });

    it('should keep full size with fit none', async () => {
        // Arrange
        const { store, members } = start({ fit: 'none' });
        await flush();

        // Act
        store.set('$.app.scale', 0.5);

        // Assert
        expect(store.get('$.app.scale')).toBe(1);
        members.dispose();
    });

    it('should keep a stable scrollbar gutter on the host only while the diagram fits its width', async () => {
        // Arrange
        const { store, members, element } = start();
        await flush();
        const fitting = element.style.getPropertyValue('scrollbar-gutter');

        // Act
        store.set('$.app.fit', 'none');

        // Assert
        expect(fitting).toBe('stable');
        expect(element.style.getPropertyValue('scrollbar-gutter')).toBe('');
        members.dispose();
    });
});
