import { layoutPieces, markedOf } from './marks.js';
import type { MeasuredNode } from './marks.js';

const ROW: MeasuredNode = {
    path: '$.screens.home.root',
    component: 'panel',
    rect: { x: 0, y: 0, width: 300, height: 100 },
    area: { rect: { x: 10, y: 10, width: 280, height: 80 }, flow: 'row', gap: { row: 0, column: 20 } },
    children: [
        { path: '$.screens.home.root.children.b', rect: { x: 140, y: 10, width: 100, height: 80 } },
        { path: '$.screens.home.root.children.a', rect: { x: 10, y: 10, width: 110, height: 80 } }
    ]
};
const TEXT: MeasuredNode = { path: '$.screens.home.root.children.a', component: 'text', rect: { x: 10, y: 10, width: 110, height: 80 } };

describe('markedOf', () => {
    it('should give each mark on screen its fields and its node box, leaving out marks not measured', () => {
        // Arrange
        const marks = [{ path: TEXT.path, tag: 'text · a', tone: 'selected' }, { path: '$.screens.home.root.children.gone', tag: 'gone' }];

        // Act
        const { marked, markedLayout } = markedOf([ROW, TEXT], marks);

        // Assert
        expect(marked).toEqual([{ path: TEXT.path, tag: 'text · a', tone: 'selected', component: 'text', x: 10, y: 10, width: 110, height: 80, innerX: 10, innerY: 10, innerWidth: 110, innerHeight: 80, flow: 'none' }]);
        expect(markedLayout).toEqual([]);
    });

    it('should read the gaps of a mark that asks for its layout', () => {
        // Arrange
        const marks = [{ path: ROW.path, layout: true }];

        // Act
        const { markedLayout } = markedOf([ROW], marks);

        // Assert
        expect(markedLayout).toEqual([{ path: ROW.path, piece: 'gap', x: 120, y: 10, width: 20, height: 80 }]);
    });

    it('should take no marks from a value that is not a list', () => {
        // Act
        const result = markedOf([ROW], { path: ROW.path });

        // Assert
        expect(result).toEqual({ marked: [], markedLayout: [] });
    });
});

describe('layoutPieces', () => {
    it('should give every cell of a grid and the gaps between its tracks', () => {
        // Arrange
        const grid: MeasuredNode = {
            path: '$.g',
            component: 'panel',
            rect: { x: 0, y: 0, width: 210, height: 110 },
            area: { rect: { x: 0, y: 0, width: 210, height: 110 }, flow: 'grid', gap: { row: 10, column: 10 }, columns: [100, 100], rows: [50, 50] },
            children: []
        };

        // Act
        const pieces = layoutPieces(grid);

        // Assert
        expect(pieces.filter((piece) => piece['piece'] === 'cell')).toHaveLength(4);
        expect(pieces.filter((piece) => piece['piece'] === 'gap')).toEqual([
            { path: '$.g', piece: 'gap', x: 100, y: 0, width: 10, height: 110 },
            { path: '$.g', piece: 'gap', x: 0, y: 50, width: 210, height: 10 }
        ]);
    });

    it('should leave out a gap between items on different lines of a wrapped row', () => {
        // Arrange
        const wrapped: MeasuredNode = { ...ROW, children: [{ path: 'a', rect: { x: 10, y: 10, width: 280, height: 30 } }, { path: 'b', rect: { x: 10, y: 50, width: 100, height: 30 } }] };

        // Act
        const pieces = layoutPieces(wrapped);

        // Assert
        expect(pieces).toEqual([]);
    });
});
