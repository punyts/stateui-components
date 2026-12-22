import { afterEach, describe, expect, it } from 'vitest';
import { mountComponent } from '../harness/mountComponent.js';

const flush = (ms = 0): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Every element below `root`, through the shadow roots, whose tag is `tag` */
function deep(root: Element | ShadowRoot, tag: string): Element[] {
    const found: Element[] = [];
    const walk = (node: Element | ShadowRoot): void => {
        for (const child of Array.from(node.children)) {
            if (child.localName === tag) found.push(child);
            if (child.shadowRoot) walk(child.shadowRoot);
            walk(child);
        }
    };
    walk(root);
    return found;
}

const shapes = {
    _text: { type: 'string', kind: 'content', default: '' },
    size: { type: 'string', values: ['sm', 'md'], default: 'md' },
    wrap: { type: 'boolean', default: false },
    tone: { type: 'string', default: 'plain' }
};

/**
 * The events of `name` the inspector itself raised. Its fields' events cross its shadow root retargeted to it, so they
 * are told apart by their detail: the inspector's name a property or a group
 */
function heard(element: Element, name: string): unknown[] {
    const details: unknown[] = [];
    element.addEventListener(name, (event) => {
        const detail = (event as CustomEvent).detail as Record<string, unknown> | null;
        if (detail !== null && typeof detail === 'object' && ('name' in detail || 'group' in detail)) details.push(detail);
    });
    return details;
}

describe('propertyInspector in Chromium', () => {
    afterEach(() => {
        mountComponent.unmountAll();
    });

    it('should draw the properties in groups, each field by its shape', async () => {
        // Arrange
        const mounted = mountComponent('propertyInspector', { shapes, groups: { tone: 'look' }, values: { _text: 'Hi' } });

        // Act
        await flush();

        // Assert
        const root = mounted.element.shadowRoot as ShadowRoot;
        expect(deep(root, 'ui-disclosure')).toHaveLength(4);
        expect(deep(root, 'ui-text-field')).toHaveLength(2);
        expect(deep(root, 'ui-select-field')).toHaveLength(1);
        expect(deep(root, 'ui-switch-field')).toHaveLength(1);
    });

    it('should draw once for inputs written together, with what the last of them says', async () => {
        // Arrange
        const mounted = mountComponent('propertyInspector', { shapes, values: {} });
        await flush();
        const drawn: unknown[] = [];
        mounted.store.on(['$.runtime.nodes.app.nodes'], (_path: string, value: unknown) => drawn.push(value));

        // Act
        mounted.store.set('$.app.shapes', { wrap: { type: 'boolean', default: false } } as never);
        mounted.store.set('$.app.groups', { wrap: 'look' } as never);
        await flush();

        // Assert
        expect(drawn).toHaveLength(1);
        expect(deep(mounted.element.shadowRoot as ShadowRoot, 'ui-switch-field')).toHaveLength(1);
        expect(deep(mounted.element.shadowRoot as ShadowRoot, 'ui-text-field')).toHaveLength(0);
    });

    it('should raise change and write the value when a switch is turned on', async () => {
        // Arrange
        const mounted = mountComponent('propertyInspector', { shapes, values: {} });
        const changes = heard(mounted.element, 'change');
        await flush();
        const control = deep(mounted.element.shadowRoot as ShadowRoot, 'ui-switch-field')[0]?.shadowRoot?.querySelector('input') as HTMLInputElement;

        // Act
        control.click();
        await flush();

        // Assert
        expect(changes).toEqual([{ name: 'wrap', value: true }]);
        expect(mounted.store.get('$.app.values')).toEqual({ wrap: true });
    });

    it('should raise a typed change once typing pauses, and keep the field when values change', async () => {
        // Arrange
        const mounted = mountComponent('propertyInspector', { shapes, values: { _text: 'Hi' } });
        const changes = heard(mounted.element, 'change');
        await flush();
        const field = deep(mounted.element.shadowRoot as ShadowRoot, 'ui-text-field')[0] as Element;
        const input = field.shadowRoot?.querySelector('input') as HTMLInputElement;

        // Act
        input.value = 'Hello';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        await flush();
        const early = changes.length;
        await flush(700);

        // Assert
        expect(early).toBe(0);
        expect(changes).toEqual([{ name: '_text', value: 'Hello' }]);
        expect(deep(mounted.element.shadowRoot as ShadowRoot, 'ui-text-field')[0]).toBe(field);
    });

    it('should keep a typed text over a later values until the field is left, and let go of it on drop', async () => {
        // Arrange: Hello typed into the text and raised
        const mounted = mountComponent('propertyInspector', { shapes, values: { _text: 'Hi' } });
        await flush();
        const input = (deep(mounted.element.shadowRoot as ShadowRoot, 'ui-text-field')[0] as Element).shadowRoot?.querySelector('input') as HTMLInputElement;
        input.focus();
        input.value = 'Hello';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        await flush(700);

        // Act: another revision of the node, with a size set
        mounted.store.set('$.app.values', { _text: 'Hola', size: 'sm' });
        await flush();

        // Assert: the field keeps what was typed
        const typed = (deep(mounted.element.shadowRoot as ShadowRoot, 'ui-text-field')[0] as Element).shadowRoot?.querySelector('input') as HTMLInputElement;
        expect(typed.value).toBe('Hello');

        // Act and Assert: drop shows what values holds
        (mounted.element as Element & { commands: Record<string, () => void> }).commands['drop']?.();
        await flush();
        expect(typed.value).toBe('Hola');

        // Act and Assert: typed again, then left, the field shows values
        typed.focus();
        typed.value = 'Hey';
        typed.dispatchEvent(new Event('input', { bubbles: true }));
        await flush(700);
        mounted.store.set('$.app.values', { _text: 'Hallo', size: 'sm' });
        await flush();
        expect(typed.value).toBe('Hey');
        typed.blur();
        await flush();
        expect(typed.value).toBe('Hallo');
    });

    it('should show a value written from outside in its field', async () => {
        // Arrange
        const mounted = mountComponent('propertyInspector', { shapes, values: {} });
        await flush();

        // Act
        mounted.store.set('$.app.values', { size: 'sm' });
        await flush();

        // Assert
        const select = deep(mounted.element.shadowRoot as ShadowRoot, 'ui-select-field')[0] as Element & { scope?: { basePath: string } };
        expect(mounted.store.get(`${select.scope?.basePath}.value`)).toBe('sm');
    });

    it('should raise link with the property name when its link button is pressed', async () => {
        // Arrange
        const mounted = mountComponent('propertyInspector', { shapes, linkable: true });
        const links = heard(mounted.element, 'link');
        await flush();
        const buttons = deep(mounted.element.shadowRoot as ShadowRoot, 'ui-button');

        // Act
        (buttons[1]?.shadowRoot?.querySelector('button') as HTMLButtonElement).click();
        await flush();

        // Assert
        expect(buttons).toHaveLength(4);
        expect(links).toEqual([{ name: 'size' }]);
    });

    it('should write open and raise toggle when a group is opened', async () => {
        // Arrange
        const mounted = mountComponent('propertyInspector', { shapes });
        const toggles = heard(mounted.element, 'toggle');
        await flush();
        const options = deep(mounted.element.shadowRoot as ShadowRoot, 'ui-disclosure')[2] as Element & { scope?: { basePath: string } };

        // Act
        mounted.store.set(`${options.scope?.basePath}.open`, true);
        await flush();

        // Assert
        expect(toggles).toEqual([{ group: 'options', open: true }]);
        expect(mounted.store.get('$.app.open')).toEqual(['values', 'text', 'style', 'options']);
    });

    it('should keep drawing its groups when the host writes the node again', async () => {
        // Arrange
        const panel = mountComponent('panel', { children: { inspector: { component: 'propertyInspector', shapes } } });
        await flush();

        // Act
        const errors = panel.writeNode('$.app.children.inspector', { component: 'propertyInspector', shapes, replace: { size: { component: 'text', _text: 'Linked' } } });
        await flush();

        // Assert
        expect(errors).toEqual([]);
        const root = deep(panel.host, 'ui-property-inspector')[0]?.shadowRoot as ShadowRoot;
        expect(deep(root, 'ui-disclosure')).toHaveLength(3);
        expect(deep(root, 'ui-select-field')).toHaveLength(0);
    });
});
