import { createStore } from '@punyts/state';
import type { ControllerContext } from '@punyts/stateui';
import { describe, expect, it } from 'vitest';
import controller from '../../components/atoms/text/text.controller.ts';

const PATH = '$.app';

function start(app: Record<string, unknown>, locale = 'en') {
    const store = createStore({ locale, app: { filled: '', values: {}, ...app } });
    const running = controller({ store, basePath: PATH } as unknown as ControllerContext);
    return { store, running };
}

describe('text controller', () => {
    it('should fill the placeholders of the text from values in the language', () => {
        // Arrange
        const { store } = start({ _text: '{used} of {limit:integer} parts', values: { used: 1200, limit: 5000 } }, 'de');

        // Act
        const filled = store.get(`${PATH}.filled`);

        // Assert
        expect(filled).toBe('1.200 of 5.000 parts');
    });

    it('should fill again when a value or the text changes, and stay empty without values', () => {
        // Arrange
        const { store, running } = start({ _text: 'Plain text' });
        const empty = store.get(`${PATH}.filled`);

        // Act
        store.set(`${PATH}._text`, 'Saved {when:date}');
        store.set(`${PATH}.values`, { when: '2026-12-01' });
        const filled = store.get(`${PATH}.filled`);
        running.dispose();

        // Assert
        expect(empty).toBe('');
        expect(filled).toBe('Saved Dec 1, 2026');
    });

    it('should choose the plural form by values.count in the language, with or without placeholders', () => {
        // Arrange
        const { store } = start({ _text: { one: '{count} Teil', other: '{count} Teile' }, values: { count: 1 } }, 'de');
        const one = store.get(`${PATH}.filled`);

        // Act
        store.set(`${PATH}.values.count`, 1200);
        const many = store.get(`${PATH}.filled`);
        store.set(`${PATH}._text`, { one: 'Ein Teil', other: 'Viele Teile' });
        const plain = store.get(`${PATH}.filled`);

        // Assert
        expect([one, many, plain]).toEqual(['1 Teil', '1.200 Teile', 'Viele Teile']);
    });
});
