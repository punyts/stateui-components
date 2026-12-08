import type { ControllerContext } from '@punyts/stateui';
import { createCollapse } from '../shared/collapse/collapse.js';
import { createStrip } from '../shared/strip/strip.js';

/** The components a menu entry can stand in for: pressing the entry presses them */
const PRESSABLE = new Set(['button', 'toggleButton', 'link', 'menuItem']);

/**
 * With `overflow: collapse` the toolbar keeps one line and moves the buttons that do not fit into a more menu
 * (`createCollapse`). Only buttons, toggle buttons, links and menu items move; any other control (a field, a select)
 * always stays on the line, since a menu entry cannot stand in for it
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
            return Array.from(element.shadowRoot?.querySelectorAll<HTMLElement>('.row > sui-node') ?? []).map((node) => {
                const key = (node.getAttribute('state') ?? '').slice(prefix.length);
                const component = store.get<unknown>(`${childrenPath}.${key}.component`);
                return {
                    key,
                    // sui-node is display: contents, so the control that takes room on the line is its child
                    element: (node.firstElementChild as HTMLElement | null) ?? node,
                    fixed: typeof component !== 'string' || !PRESSABLE.has(component)
                };
            });
        },
        watched: [childrenPath, `${childrenPath}.$all`, `${basePath}.overflow`]
    });
    const strip = createStrip(context);
    return {
        ...strip.handlers,
        ...collapse.handlers,
        dispose: () => {
            collapse.dispose();
            strip.dispose();
        }
    };
}
