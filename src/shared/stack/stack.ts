import type { ControllerContext } from '@punyts/stateui';

/**
 * The container widths, in px, of the breakpoint names: stateui-app's `BREAKPOINTS`, at which layouts stack (`stack.test.ts`
 * keeps them equal). They are copied, not imported: importing stateui-app's core barrel here moves it ahead in the runtime
 * `core` script, which then gzips about 5 KB larger
 */
export const BREAKPOINTS: Readonly<Record<'sm' | 'md' | 'lg' | 'xl', number>> = { sm: 480, md: 768, lg: 1024, xl: 1280 };

/** The nearest element above `element` that hosts a layout, crossing shadow roots; the root element without one */
export function layoutContainer(element: Element): Element {
    let current: Node | null = element.parentNode;
    while (current !== null) {
        if (current instanceof Element && current.hasAttribute('layout-host')) return current;
        current = current instanceof ShadowRoot ? current.host : current.parentNode;
    }
    return element.ownerDocument.documentElement;
}

export interface Stack {
    dispose(): void;
}

/**
 * Writes the runtime property `stacked` of a component: true while the layout the component is placed in (the nearest
 * `[layout-host]` above it, across shadow roots; the page without one) is narrower than its `stackBelow` breakpoint
 * (`BREAKPOINTS`, the widths at which layouts stack; `none` never stacks). The width measured is not the component's,
 * so stacking cannot flip it back. The component's CSS lays itself out by `:host([stacked])`; `onChange` runs after
 * each change, for a component that hands the state on (a form to its fields)
 */
export function createStack(context: ControllerContext, onChange?: (stacked: boolean) => void): Stack {
    const { element, store, basePath } = context;
    const belowPath = `${basePath}.stackBelow`;
    const stackedPath = `${basePath}.stacked`;
    let width = 0;
    const evaluate = (): void => {
        const below = store.get<unknown>(belowPath);
        const limit = typeof below === 'string' && below in BREAKPOINTS ? BREAKPOINTS[below as keyof typeof BREAKPOINTS] : 0;
        const stacked = width > 0 && width < limit;
        const current: unknown = store.get(stackedPath);
        if ((current === true) === stacked) return;
        store.set(stackedPath, stacked);
        onChange?.(stacked);
    };
    store.on(belowPath, evaluate);
    let frame = 0;
    const observer = new ResizeObserver((entries) => {
        const box = entries[entries.length - 1]?.contentRect;
        // a container with no box (a hidden screen) leaves stacked as it was
        if (box === undefined || box.width <= 0) return;
        width = box.width;
        if (frame !== 0) return;
        // the layout change of stacked must not land inside the observer callback (a resize loop)
        frame = requestAnimationFrame(() => {
            frame = 0;
            evaluate();
        });
    });
    observer.observe(layoutContainer(element));
    return {
        dispose: () => {
            store.off(belowPath, evaluate);
            observer.disconnect();
            if (frame !== 0) cancelAnimationFrame(frame);
        }
    };
}
