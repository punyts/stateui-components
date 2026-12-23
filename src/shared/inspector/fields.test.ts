import { UNSET, inspectorView, labelFor, tokenLabel, valueFrom } from './fields.js';
import type { InspectorInput } from './fields.js';

const WORDS: InspectorInput['words'] = { groups: { values: 'Values', text: 'Text', settings: 'Settings', options: 'Options', look: 'Look', motion: 'Motion', wording: 'Wording', style: 'Style' }, link: 'Link {label}', pluralForms: 'Plural' };

const SHAPES = {
    _text: { type: 'string', kind: 'content', default: '' },
    size: { type: 'string', values: ['sm', 'md'], default: 'md' },
    max: { type: 'number' },
    wrap: { type: 'boolean', default: false },
    tone: { type: 'string', default: 'plain' },
    value: { type: ['string', 'number'] },
    items: { type: 'array' },
    row: { type: 'node' },
    touched: { type: 'boolean', runtime: true }
};

function input(given: Partial<InspectorInput> = {}): InspectorInput {
    return { shapes: SHAPES, groups: { tone: 'look' }, values: {}, hide: [], choices: {}, notes: {}, replace: {}, linkable: false, open: undefined, words: WORDS, ...given };
}

describe('inspectorView', () => {
    it('should group the properties and draw each by its shape, leaving out nodes and what runs', () => {
        // Act
        const view = inspectorView(input({ values: { _text: 'Hi', max: 3 } }));

        // Assert
        expect(Object.keys(view.nodes)).toEqual(['text', 'settings', 'options', 'look']);
        expect(view.nodes['text']).toMatchObject({ component: 'disclosure', open: true, _title: 'Text', children: { f__text: { component: 'textField', value: 'Hi' } } });
        expect(view.nodes['settings']['children']).toMatchObject({
            f_size: { component: 'selectField', value: 'md' },
            f_max: { component: 'numberField', value: 3 },
            f_value: { component: 'textField', value: '' },
            f_items: { component: 'panel', children: { field: { component: 'text', _text: 'Items' }, link: { component: 'button', _title: 'Link Items' } } }
        });
        expect(view.nodes['options']).toMatchObject({ open: false, children: { f_wrap: { component: 'switchField', checked: false } } });
        expect(view.nodes['look']['children']).toHaveProperty('f_tone');
        expect(view.fields.map((field) => field.name)).toEqual(['_text', 'size', 'max', 'wrap', 'tone', 'value', 'items']);
        expect(view.fields.find((field) => field.name === 'wrap')).toEqual({ name: 'wrap', group: 'options', field: 'options.children.f_wrap', holds: 'checked', as: 'same', typed: false });
        expect(view.fields.find((field) => field.name === 'items')).toMatchObject({ field: '', link: 'settings.children.f_items.children.link' });
    });

    it('should show a choice, a note and link buttons where asked, and leave out what is hidden', () => {
        // Arrange
        const choices = { tone: { _unset: { _label: 'Not set' }, plain: { _label: 'Plain' } } };

        // Act
        const view = inspectorView(input({ hide: ['items', 'max'], choices, notes: { size: 'linked to $.data.size' }, linkable: true, values: { tone: 'gone' } }));

        // Assert
        const settings = view.nodes['settings']['children'] as Record<string, unknown>;
        expect(Object.keys(settings)).toEqual(['f_size', 'f_value']);
        expect(settings['f_size']).toMatchObject({ children: { field: { component: 'text', _text: 'Size: linked to $.data.size' } } });
        expect(view.nodes['look']['children']).toMatchObject({ f_tone: { children: { field: { component: 'selectField', value: 'gone', options: { _unset: {}, plain: {}, gone: { _label: 'gone' } } } } } });
        expect(view.fields.find((field) => field.name === 'tone')).toMatchObject({ field: 'look.children.f_tone.children.field', as: 'choice', link: 'look.children.f_tone.children.link' });
    });

    it('should open the groups open names and show plural forms read only', () => {
        // Act
        const view = inspectorView(input({ open: ['options'], values: { _text: { one: 'item', other: 'items' } } }));

        // Assert
        expect(view.nodes['text']).toMatchObject({ open: false, children: { f__text: { children: { field: { value: 'one: item · other: items', disabled: true }, note: { _text: 'Plural' } } } } });
        expect(view.nodes['options']['open']).toBe(true);
        expect(view.fields.find((field) => field.name === '_text')?.field).toBe('');
    });

    it('should show a node given for a property in place of its field, in its group', () => {
        // Act
        const view = inspectorView(input({ linkable: true, replace: { tone: { component: 'text', _text: 'Linked' } } }));

        // Assert
        expect((view.nodes['look']['children'] as Record<string, unknown>)['f_tone']).toEqual({ component: 'text', _text: 'Linked' });
        expect(view.fields.find((field) => field.name === 'tone')).toEqual({ name: 'tone', group: 'look', field: '', holds: 'value', as: 'same', typed: false });
    });

    it('should draw a node given for a value events write where it was given, without the line of its events', () => {
        // Arrange
        const shapes = { value: { type: 'string', default: '', writtenOn: ['change'] } };
        const chooser = { component: 'panel', children: { from: { component: 'selectField' } } };

        // Act
        const view = inspectorView(input({ shapes, groups: {}, replace: { value: chooser }, words: { ...WORDS, writtenOn: 'Written on {events}' }, show: 'events' }));

        // Assert
        expect((view.nodes['values']['children'] as Record<string, unknown>)['f_value']).toEqual(chooser);
    });

    it('should leave out what does not apply and the values events write, and offer empty parts to add', () => {
        // Arrange
        const shapes = {
            open: { type: 'boolean', default: false, writtenOn: ['open', 'close'] },
            _title: { type: 'string', kind: 'content', default: '', part: true },
            collapsible: { type: 'boolean', default: false },
            _toggleLabel: { type: 'string', kind: 'content', default: 'Toggle', appliesWhen: { property: 'collapsible', equals: true }, wording: true },
            dashed: { type: 'boolean', default: false, appliesWhen: { property: 'collapsible', equals: true } }
        };
        const words = { ...WORDS, add: 'Add', appliesWhen: 'Not used with the current {names}', startLike: 'Start like this', writtenOn: 'Written on {events}' };

        // Act
        const view = inspectorView(input({ shapes, groups: {}, values: { dashed: true }, live: { open: true }, words }));
        const events = inspectorView(input({ shapes, groups: {}, values: { dashed: true }, live: { open: true }, words, show: 'events' }));

        // Assert
        expect(view.fields.map((field) => field.name)).toEqual(['collapsible', 'dashed']);
        expect(events.fields.map((field) => field.name)).toEqual(['open']);
        expect(events.nodes['values']).toMatchObject({ open: true, children: { f_open: { children: { field: { component: 'switchField', checked: true }, on: { _text: 'Written on open, close' }, start: { _title: 'Start like this' } } } } });
        expect(events.fields[0]).toMatchObject({ live: true, start: 'values.children.f_open.children.start' });
        expect(view.nodes['options']['children']).toMatchObject({ f_dashed: { children: { waits: { _text: 'Not used with the current Collapsible' } } } });
        expect(view.nodes['text']['children']).toMatchObject({ addPart: { component: 'selectField', options: { _title: { _label: 'Title' } } } });
        expect(view.add).toBe('text.children.addPart');
    });

    it('should draw the style as a column of choices, one per token, set to the node theme or left to the theme', () => {
        // Arrange
        const tokens = [{ path: 'button.radius', type: 'dimension', default: '{radius.md}' }, { path: 'button.font.size', type: 'dimension', default: '{text.label.size}' }];

        // Act
        const view = inspectorView(input({ show: 'style', tokens, theme: { button: { radius: '{radius.lg}' } }, words: { ...WORDS, styleDefault: 'Theme ({value})' } }));

        // Assert
        expect(view.fields.map((field) => field.name)).toEqual(['button.radius', 'button.font.size']);
        expect(view.fields[0]).toMatchObject({ group: 'style', as: 'choice', token: true, field: 'style.children.f_button_radius' });
        expect(view.nodes['style']).toMatchObject({ component: 'panel', padding: 'none' });
        expect(view.nodes['style']['children']).toMatchObject({
            f_button_radius: { component: 'selectField', _label: 'Radius', value: '{radius.lg}' },
            f_button_font_size: { _label: 'Font size', value: UNSET }
        });
        expect((view.nodes['style']['children'] as Record<string, { options: unknown[] }>)['f_button_font_size']?.options[0]).toEqual({ value: UNSET, label: 'Theme ({text.label.size})' });
        expect(tokenLabel('table.row.height')).toBe('Row height');
    });

    it('should draw an added part while it is empty', () => {
        // Arrange
        const shapes = { _title: { type: 'string', kind: 'content', default: '', part: true } };

        // Act
        const view = inspectorView(input({ shapes, groups: {}, added: ['_title'] }));

        // Assert
        expect(view.fields.map((field) => field.name)).toEqual(['_title']);
        expect(view.add).toBeUndefined();
    });
});

describe('valueFrom', () => {
    it('should turn a field value into the property value its shape takes', () => {
        // Assert
        expect(valueFrom('_unset', 'choice')).toBe('');
        expect(valueFrom('12', 'textOrNumber')).toBe(12);
        expect(valueFrom('12 px', 'textOrNumber')).toBe('12 px');
        expect(valueFrom('', 'number')).toBeUndefined();
        expect(valueFrom(4, 'number')).toBe(4);
    });
});

describe('labelFor', () => {
    it('should say a property name in words', () => {
        // Assert
        expect(labelFor('_text')).toBe('Text');
        expect(labelFor('fontSize')).toBe('Font size');
    });
});
