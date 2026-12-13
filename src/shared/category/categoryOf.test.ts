import { categoryOf, recordCategories, valueOf } from './categoryOf.js';

describe('categoryOf', () => {
    it('should number values in order of first appearance and leave the empty value and the ninth neutral', () => {
        // Arrange
        const values = ['b', 'a', 'b', '', 'c', 'd', 'e', 'f', 'g', 'h', 'i'];

        // Act
        const pick = categoryOf(values);

        // Assert
        expect(['b', 'a', 'c', 'h', 'i', ''].map(pick)).toEqual(['1', '2', '3', '8', '', '']);
    });

    it('should give a mapped value its category and the others the categories the map leaves free', () => {
        // Act
        const pick = categoryOf(['open', 'done', 'late'], { done: 1, late: '3', wrong: 9 });

        // Assert
        expect(['done', 'late', 'open', 'wrong'].map(pick)).toEqual(['1', '3', '2', '']);
    });

    it('should keep a closed list value at its place whatever the records hold', () => {
        // Act
        const pick = categoryOf(['other', 'high'], ['low', 'medium', 'high']);

        // Assert
        expect(['low', 'medium', 'high', 'other'].map(pick)).toEqual(['1', '2', '3', '4']);
    });
});

describe('recordCategories', () => {
    it('should key the categories of a list by index and of a map by key, and give none without a field', () => {
        // Arrange
        const list = [{ kind: 'a' }, { kind: 'b' }, { kind: 'a' }];
        const map = { r1: { kind: 2 }, r2: { kind: true }, r3: {} };

        // Act
        const ofList = recordCategories(list, 'kind');
        const ofMap = recordCategories(map, 'kind', { true: 5 });

        // Assert
        expect([...ofList]).toEqual([['0', '1'], ['1', '2'], ['2', '1']]);
        expect([...ofMap]).toEqual([['r1', '1'], ['r2', '5'], ['r3', '']]);
        expect(recordCategories(list, '').size).toBe(0);
        expect(valueOf({ kind: { nested: 1 } }, 'kind')).toBe('');
    });

    it('should find a record of a map of pages by its own key as well as its position', () => {
        // Arrange
        const pages = { '0': { id: 'a7', kind: 'x' }, '1': { id: 'b2', kind: 'y' } };

        // Act
        const categories = recordCategories(pages, 'kind', undefined, 'id');

        // Assert
        expect(categories.get('a7')).toBe('1');
        expect(categories.get('b2')).toBe('2');
        expect(categories.get('0')).toBe('1');
    });
});
