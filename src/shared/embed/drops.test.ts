import { dropsOf } from './drops.js';
import type { MeasuredNode } from './marks.js';

const rect = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

const NODES: MeasuredNode[] = [
    { path: '$.app', component: 'app', rect: rect(0, 0, 400, 300), area: { rect: rect(0, 0, 400, 300), flow: 'column' }, children: [] },
    {
        path: '$.app.screens.home',
        component: 'panel',
        rect: rect(0, 0, 400, 300),
        area: { rect: rect(0, 0, 400, 300), flow: 'column' },
        children: [
            { path: '$.app.screens.home.children.title', rect: rect(0, 0, 400, 40) },
            { path: '$.app.screens.home.children.bar', rect: rect(0, 50, 400, 40) }
        ]
    },
    {
        path: '$.app.screens.home.children.bar',
        component: 'toolbar',
        rect: rect(0, 50, 400, 40),
        area: { rect: rect(0, 50, 400, 40), flow: 'row' },
        children: [{ path: '$.app.screens.home.children.bar.children.save', rect: rect(0, 50, 100, 40) }]
    },
    { path: '$.app.screens.home.children.title', component: 'text', rect: rect(0, 0, 400, 40) }
];

describe('dropsOf', () => {
    it('should tile each container with bands between its children, inner containers last', () => {
        // Arrange
        const drop = { kind: 'part' };

        // Act
        const drops = dropsOf(NODES, drop, [], '');

        // Assert
        expect(drops.dropZones.map((zone) => [zone['target'], zone['before'] ?? null, zone['after'] ?? null, zone['y'], zone['height']])).toEqual([
            ['$.app.screens.home', 'title', null, 0, 20],
            ['$.app.screens.home', 'bar', null, 20, 50],
            ['$.app.screens.home', null, 'bar', 70, 230],
            ['$.app.screens.home.children.bar', 'save', null, 50, 40],
            ['$.app.screens.home.children.bar', null, 'save', 50, 40]
        ]);
        expect(drops.dropSections.map((section) => section['label'])).toEqual(['home · column', 'bar · row']);
        expect(drops.dropTarget).toEqual([]);
    });

    it('should show the container and the line of the zone pointed at', () => {
        // Arrange
        const drop = { kind: 'part' };

        // Act
        const drops = dropsOf(NODES, drop, [], 'z2');

        // Assert
        expect(drops.dropTarget).toEqual([{ x: 0, y: 0, width: 400, height: 300, label: 'home', path: '$.app.screens.home', strokeWidth: 2, dash: [], tagSize: 12 }]);
        expect(drops.dropLine).toEqual([{ x: 0, y: 90, width: 400, height: 3 }]);
    });

    it('should leave out a part moved and what it holds', () => {
        // Arrange
        const drop = { kind: 'part', move: '$.app.screens.home.children.bar' };

        // Act
        const drops = dropsOf(NODES, drop, [], '');

        // Assert
        expect(drops.dropZones.map((zone) => zone['target'])).toEqual(['$.app.screens.home', '$.app.screens.home']);
    });

    it('should give records one zone per part that shows them, and nothing for no drop', () => {
        // Arrange
        const records = [{ node: '$.app.screens.home.children.title', key: 'title', component: 'text' }];

        // Act
        const drops = dropsOf(NODES, { kind: 'records' }, records, 'z0');
        const none = dropsOf(NODES, {}, records, 'z0');

        // Assert
        expect(drops.dropZones).toEqual([{ key: 'z0', x: 0, y: 0, width: 400, height: 40, target: '$.app.screens.home.children.title', flow: 'records', label: 'title', part: records[0] }]);
        expect(drops.dropTarget.map((target) => target['label'])).toEqual(['title']);
        expect(none.dropZones).toEqual([]);
    });
});
