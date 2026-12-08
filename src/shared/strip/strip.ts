/** The pixels one wheel line scrolls, for a wheel that reports lines rather than pixels */
const LINE_PIXELS = 16;

/**
 * The sideways distance a wheel turn scrolls a strip by, in pixels toward its inline end, or 0 when the page keeps the
 * turn: a sideways or pinch gesture, a strip that fits, or one already at the end the turn moves toward. `position` is
 * how far the strip has scrolled from its inline start (a positive number in either direction) and `room` how far it can
 */
export function stripWheelDistance(deltaX: number, deltaY: number, deltaMode: number, ctrlKey: boolean, position: number, room: number): number {
    if (ctrlKey || deltaY === 0 || Math.abs(deltaX) >= Math.abs(deltaY) || room <= 1) return 0;
    const distance = deltaMode === 1 ? deltaY * LINE_PIXELS : deltaY;
    if (distance > 0 && position >= room - 1) return 0;
    if (distance < 0 && position <= 1) return 0;
    return distance;
}

/**
 * The wheel handler of a strip that scrolls sideways (`overflow: scroll`, the class `scroll-strip`): a mouse wheel turned
 * over a strip with hidden items scrolls the strip instead of the page, until it reaches the end. Bind it on the strip
 * itself, whose `currentTarget` it scrolls
 */
export function stripWheel(event: WheelEvent): void {
    const strip = event.currentTarget as HTMLElement | null;
    if (strip === null) return;
    const rtl = getComputedStyle(strip).direction === 'rtl';
    const room = strip.scrollWidth - strip.clientWidth;
    const distance = stripWheelDistance(event.deltaX, event.deltaY, event.deltaMode, event.ctrlKey, Math.abs(strip.scrollLeft), room);
    if (distance === 0) return;
    event.preventDefault();
    strip.scrollBy({ left: rtl ? -distance : distance });
}
