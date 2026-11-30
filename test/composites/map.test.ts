import { createStore } from '@punyts/state';
import type { ControllerContext } from '@punyts/stateui';
// The built controller, whose imports resolve beside the built shared modules
import controller from '../../.test-build/real/components/map.controller.js';

const start = (tiles: string) => {
    const store = createStore({ app: { component: 'map', tiles } });
    const element = document.createElement('ui-map');
    element.attachShadow({ mode: 'open' });
    const members = controller({ element, store, basePath: '$.app' } as unknown as ControllerContext);
    return { store, members };
};

describe('map controller', () => {
    it('should mark a map with no tile source, so it shows its notice instead of a bare fill', () => {
        // Arrange and Act
        const { store, members } = start('');

        // Assert
        expect(store.get('$.app.noTiles')).toBe(true);
        members.dispose();
    });

    it('should mark a refused tile source as none, and clear the mark for a source it loads', () => {
        // Arrange
        const { store, members } = start('http://tiles.example.com/{z}/{x}/{y}.png');
        const refused = store.get('$.app.noTiles');

        // Act
        store.set('$.app.tiles', 'https://tiles.example.com/{z}/{x}/{y}.png');

        // Assert
        expect(refused).toBe(true);
        expect(store.get('$.app.noTiles')).toBe(false);
        members.dispose();
    });
});
