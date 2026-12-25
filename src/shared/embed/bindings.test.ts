import { bindingsOf, outputPath, sameJson } from './bindings.js';

describe('bindingsOf', () => {
    it('should read each entry as a path of the app inside bound to a path of the app around it', () => {
        // Arrange
        const value = { '$.data.theme.app': '$.data.app.id', '$.data.theme.appRevision': '$.data.writes.heldRevision' };

        // Act
        const bindings = bindingsOf(value);

        // Assert
        expect(bindings).toEqual([
            { inside: '$.data.theme.app', here: '$.data.app.id' },
            { inside: '$.data.theme.appRevision', here: '$.data.writes.heldRevision' }
        ]);
    });

    it('should leave out an entry with a path outside $.data and $.work or with a wildcard on either side', () => {
        // Arrange
        const value = { '$.screens.home.root': '$.data.a', '$.data.b': '$.runtime.sync', '$.data.*.c': '$.data.c', '$.data.': '$.data.d', '$.data.e': 3, '$.data.f': '$.data.f' };

        // Act
        const bindings = bindingsOf(value);

        // Assert
        expect(bindings).toEqual([{ inside: '$.data.f', here: '$.data.f' }]);
    });

    it('should bind a working value of either app', () => {
        // Arrange
        const value = { '$.data.screens.list': '$.work.screensPanel.boardList', '$.work.inside': '$.data.a', '$.data.b': '$.work.' };

        // Act
        const bindings = bindingsOf(value);

        // Assert
        expect(bindings).toEqual([
            { inside: '$.data.screens.list', here: '$.work.screensPanel.boardList' },
            { inside: '$.work.inside', here: '$.data.a' }
        ]);
    });

    it('should take no bindings from a value that is not an object', () => {
        // Arrange
        const values = [null, 'x', ['$.data.a'], 4];

        // Act
        const bindings = values.map(bindingsOf);

        // Assert
        expect(bindings).toEqual([[], [], [], []]);
    });
});

describe('outputPath', () => {
    it('should place a change at or below a bound path under the path it is bound to', () => {
        // Arrange
        const bindings = bindingsOf({ '$.data.theme.chosen': '$.data.canvas.theme', '$.data.theme.read': '$.data.canvas.read' });

        // Act
        const places = ['$.data.theme.chosen', '$.data.theme.read.value.themes', '$.data.theme.chosenOther', '$.data.other'].map((path) => outputPath(bindings, path));

        // Assert
        expect(places).toEqual(['$.data.canvas.theme', '$.data.canvas.read.value.themes', undefined, undefined]);
    });
});

describe('sameJson', () => {
    it('should tell equal JSON values from different ones', () => {
        // Arrange
        const pairs: [unknown, unknown][] = [[3, 3], [{ a: [1] }, { a: [1] }], [3, '3'], [undefined, null]];

        // Act
        const same = pairs.map(([a, b]) => sameJson(a, b));

        // Assert
        expect(same).toEqual([true, true, false, false]);
    });
});
