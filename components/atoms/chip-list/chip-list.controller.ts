import type { ControllerContext } from '@punyts/stateui';
import { recordCategories } from '../shared/category/categoryOf.js';
import { createStrip } from '../shared/strip/strip.js';

/**
 * A row of chips, one per entry of `items` (`{ text, icon? }`), in the map's order. With `removable` each chip has a `×`
 * button named by `_remove` (`{text}` is the chip's text): a press, or Delete or Backspace on it, raises `remove` with the
 * entry's key as `detail`, and moves the focus to the next chip's button (or the previous one at the end) so a keyboard
 * user can go on. The list does not remove the entry itself; the app drops it from its data on `remove`. Nothing is
 * raised while `disabled`. With `categoryField` each chip draws in the category its value in that field picks (`categories`
 * fixes some), written with its text and icon into the runtime `chips` the view repeats
 */
export default function controller({ element, store, basePath }: ControllerContext) {
    const blocked = (): boolean => store.get<unknown>(`${basePath}.disabled`) === true || store.get<unknown>(`${basePath}.removable`) !== true;
    const remove = (button: HTMLElement | null): void => {
        const key = button?.dataset['key'];
        if (blocked() || key === undefined) return;
        // The focus goes to a neighbour before the app takes this chip away with its button
        const buttons = Array.from(element.shadowRoot?.querySelectorAll<HTMLButtonElement>('.remove') ?? []);
        const index = buttons.indexOf(button as HTMLButtonElement);
        const next = buttons[index + 1] ?? buttons[index - 1];
        if (button === element.shadowRoot?.activeElement) next?.focus();
        element.dispatchEvent(new CustomEvent('remove', { detail: key, bubbles: true, composed: true }));
    };
    const read = (name: string): unknown => store.get<unknown>(`${basePath}.${name}`);
    const text = (value: unknown): string => (typeof value === 'string' ? value : '');
    const refresh = (): void => {
        const items = read('items');
        const entries = typeof items === 'object' && items !== null && !Array.isArray(items) ? Object.entries(items as Record<string, unknown>) : [];
        const categories = recordCategories(items, read('categoryField'), read('categories'));
        const chips: Record<string, unknown> = {};
        for (const [key, item] of entries) {
            const entry = typeof item === 'object' && item !== null ? (item as Record<string, unknown>) : {};
            chips[key] = { text: text(entry['text']), icon: text(entry['icon']), category: categories.get(key) ?? '' };
        }
        store.set(`${basePath}.chips`, chips);
    };
    const watched = [`${basePath}.items`, `${basePath}.items.$all`, `${basePath}.categoryField`, `${basePath}.categories`, `${basePath}.categories.$all`];
    store.on(watched, refresh);
    refresh();
    const strip = createStrip({ element });
    return {
        ...strip.handlers,
        dispose: () => {
            store.off(watched, refresh);
            strip.dispose();
        },
        removeLabel: (template: unknown, text: unknown): string => (typeof template === 'string' ? template : '').replaceAll('{text}', typeof text === 'string' ? text : ''),
        onRemove: (event: Event) => remove(event.currentTarget as HTMLElement | null),
        onKeyDown: (event: KeyboardEvent) => {
            if (event.key !== 'Delete' && event.key !== 'Backspace') return;
            event.preventDefault();
            remove(event.currentTarget as HTMLElement | null);
        }
    };
}
