/** The child component of a nav that is an item: the others (section headings, dividers) are not selectable */
export const NAV_ITEM = 'menuItem';

/**
 * The keys of a nav's items, in order: the children whose component is `menuItem`. A heading or divider among them is
 * left out, so it is never selected, current, collapsed into the more menu or taken for an item's press
 */
export function navItemKeys(children: unknown): string[] {
    if (children === null || typeof children !== 'object') return [];
    return Object.entries(children)
        .filter(([, child]) => child !== null && typeof child === 'object' && (child as { component?: unknown }).component === NAV_ITEM)
        .map(([key]) => key);
}
