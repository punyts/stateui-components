import type { ControllerContext } from '@punyts/stateui';
import { fieldWidth } from '../shared/field/field.js';

interface CommandHost {
    commands?: Record<string, () => void>;
}

export default function controller({ element, store, basePath }: ControllerContext) {
    const control = (): HTMLInputElement | null => element.shadowRoot?.querySelector('input') ?? null;
    const raise = (name: 'input' | 'change' | 'search'): void => {
        element.dispatchEvent(new CustomEvent(name, { detail: control()?.value ?? '', bubbles: true, composed: true }));
    };
    // A disabled or read-only box keeps its words: the clear command does nothing, as its button is not shown
    const clear = (): void => {
        if (store.get<boolean>(`${basePath}.disabled`) || store.get<boolean>(`${basePath}.readonly`)) return;
        store.set(`${basePath}.value`, '');
        control()?.focus();
    };
    const host = element as Element & CommandHost;
    host.commands = {
        focus: () => control()?.focus(),
        clear
    };
    return {
        widthOf: fieldWidth,
        // The native input and search events are not the component's: it raises its own `input` with each letter (to
        // filter as the person types), `change` when the box is left and `search` on Enter
        onInput: (event: Event) => {
            event.stopPropagation();
            raise('input');
        },
        onSearch: (event: Event) => event.stopPropagation(),
        onChange: () => raise('change'),
        onKeydown: (event: KeyboardEvent) => {
            if (event.key === 'Enter' && !event.isComposing) raise('search');
        },
        onClear: clear,
        dispose: () => {
            delete host.commands;
        }
    };
}
