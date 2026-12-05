import { describe, expect, it } from 'vitest';
import { fieldDescribedBy, fieldMessage, fieldWidth } from './field.js';

describe('fieldWidth', () => {
    it('should fill the row for fill and for anything that is not a valid width', () => {
        // Act
        const widths = ['fill', 'wide', 20, '20', '1e3px', 'calc(1px)', null, undefined].map(fieldWidth);

        // Assert
        expect(new Set(widths)).toEqual(new Set(['100%']));
    });

    it('should fit the content for auto', () => {
        // Assert
        expect(fieldWidth('auto')).toBe('fit-content');
    });

    it('should keep a length with a ch, rem, px or % unit', () => {
        // Assert
        expect(['20ch', '12.5rem', '240px', '50%'].map(fieldWidth)).toEqual(['20ch', '12.5rem', '240px', '50%']);
    });
});

describe('fieldDescribedBy', () => {
    it('should name only the text that is shown', () => {
        // Assert
        expect(fieldDescribedBy('Help', 'Oops')).toBe('help error');
        expect(fieldDescribedBy('Help', '')).toBe('help');
        expect(fieldDescribedBy('', 'Oops')).toBe('error');
        expect(fieldDescribedBy('', undefined)).toBeNull();
    });
});

describe('fieldMessage', () => {
    it('should give the message of the failing rule and nothing otherwise', () => {
        // Arrange
        const errors = { required: 'Needed', pattern: '' };

        // Assert
        expect(fieldMessage(errors, 'required')).toBe('Needed');
        expect(fieldMessage(errors, 'min')).toBe('');
        expect(fieldMessage(errors, '')).toBe('');
        expect(fieldMessage(errors, 'toString')).toBe('');
        expect(fieldMessage(undefined, 'required')).toBe('');
    });
});
