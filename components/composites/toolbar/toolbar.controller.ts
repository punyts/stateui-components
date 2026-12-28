import type { ControllerContext } from '@punyts/stateui';
import { createCollapse } from '../shared/collapse/collapse.js';
import { createStrip } from '../shared/strip/strip.js';

/** The components a menu entry can stand in for: pressing the entry presses them */
const PRESSABLE = new Set(['button', 'toggleButton', 'link', 'menuItem']);

/**
 * Whether a child is left out at the width the toolbar sits in (its placement `hideBelow` or `showBelow`): it takes no
 * room on the line and never moves into the more menu
 */
function hiddenAtWidth(child: HTMLElement): boolean {
    if (!child.matches('[hide-below], [show-below]') || child.parentElement?.hasAttribute('data-collapsed') === true) return false;
    return getComputedStyle(child).display === 'none';
}

/**
 * With `overflow: collapse` the toolbar keeps one line and moves the children that do not fit into a more menu
 * (`createCollapse`), in order from the end. Buttons, toggle buttons, links and menu items become menu entries; any
 * other control (a field, a select) is drawn itself at the top of the menu, listed in the runtime `collapsedFields`
 */
export default function controller(context: ControllerContext) {
    const { element, store, basePath } = context;
    const childrenPath = `${basePath}.children`;
    const collapse = createCollapse({
        context,
        active: () => store.get<unknown>(`${basePath}.overflow`) === 'collapse',
        strip: () => element.shadowRoot?.querySelector<HTMLElement>('.row') ?? null,
        items: () => {
            const prefix = `${childrenPath}.`;
            return Array.from(element.shadowRoot?.querySelectorAll<HTMLElement>('.row > sui-node') ?? [])
                .map((node) => {
                    const key = (node.getAttribute('state') ?? '').slice(prefix.length);
                    return {
                        key,
                        // sui-node is display: contents, so the control that takes room on the line is its child
                        element: (node.firstElementChild as HTMLElement | null) ?? node
                    };
                })
                .filter((item) => !hiddenAtWidth(item.element));
        },
        watched: [childrenPath, `${childrenPath}.$all`, `${basePath}.overflow`]
    });
    const collapsedPath = `${basePath}.collapsedKeys`;
    const fieldsPath = `${basePath}.collapsedFields`;
    const syncFields = (): void => {
        const keys = store.get<unknown>(collapsedPath);
        const fields = (Array.isArray(keys) ? keys : []).filter((key): key is string => {
            const component = typeof key === 'string' ? store.get<unknown>(`${childrenPath}.${key}.component`) : undefined;
            return typeof key === 'string' && !(typeof component === 'string' && PRESSABLE.has(component));
        });
        const now = store.get<unknown>(fieldsPath);
        if (Array.isArray(now) && now.length === fields.length && now.every((key, index) => key === fields[index])) return;
        store.set(fieldsPath, fields);
    };
    store.on(collapsedPath, syncFields);
    const strip = createStrip(context);
    return {
        ...strip.handlers,
        ...collapse.handlers,
        dispose: () => {
            store.off(collapsedPath, syncFields);
            collapse.dispose();
            strip.dispose();
        }
    };
}
