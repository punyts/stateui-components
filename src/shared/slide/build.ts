/**
 * The build a slide's child waits for: its placement `build` when that is a whole number of at least 1, otherwise 0
 * (always shown)
 */
export function buildOf(child: unknown): number {
    if (typeof child !== 'object' || child === null) return 0;
    const placement = (child as { placement?: unknown }).placement;
    if (typeof placement !== 'object' || placement === null) return 0;
    const build = (placement as { build?: unknown }).build;
    return typeof build === 'number' && Number.isInteger(build) && build > 0 ? build : 0;
}

/** The highest build among a slide's children: how many steps the slide takes before the deck moves on */
export function buildsOf(children: unknown): number {
    if (typeof children !== 'object' || children === null) return 0;
    return Object.values(children).reduce<number>((most, child) => Math.max(most, buildOf(child)), 0);
}

/** Minutes and seconds, with hours in front from the first hour on */
export function clockText(milliseconds: number): string {
    const seconds = Math.max(0, Math.floor(milliseconds / 1000));
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const rest = String(seconds % 60).padStart(2, '0');
    return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`;
}
