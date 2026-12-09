import alertTriangle from '@tabler/icons/outline/alert-triangle.svg?raw';
import calendar from '@tabler/icons/outline/calendar.svg?raw';
import chevronDown from '@tabler/icons/outline/chevron-down.svg?raw';
import circleCheckFilled from '@tabler/icons/filled/circle-check.svg?raw';
import circleCheck from '@tabler/icons/outline/circle-check.svg?raw';
import dots from '@tabler/icons/outline/dots.svg?raw';
import gripVertical from '@tabler/icons/outline/grip-vertical.svg?raw';
import infoCircleFilled from '@tabler/icons/filled/info-circle.svg?raw';
import menu2 from '@tabler/icons/outline/menu-2.svg?raw';
import search from '@tabler/icons/outline/search.svg?raw';
import trash from '@tabler/icons/outline/trash.svg?raw';
import x from '@tabler/icons/outline/x.svg?raw';
import { describe, expect, it } from 'vitest';
import { CORE_ICONS } from '../../.test-build/real/icons/core.js';
import type { CoreIconPath } from '../../.test-build/real/icons/core.js';

type IconVariant = 'outline' | 'filled';

const SIZE = 96;
/** A pixel differs when its alpha differs by more than this (of 255) */
const ALPHA_TOLERANCE = 32;
/** The share of pixels allowed to differ: anti-aliasing at the edges of arcs may differ by a rounding step */
const DIFFERING_SHARE = 0.002;

const OUTLINE_ROOT = 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';
const FILLED_ROOT = 'fill="currentColor"';

function pathMarkup(path: CoreIconPath): string {
    if (typeof path === 'string') return `<path d="${path}"/>`;
    const fill = path.fill === true ? ' fill="currentColor"' : '';
    const stroke = path.stroke === false ? ' stroke="none"' : '';
    const opacity = path.opacity === undefined ? '' : ` opacity="${path.opacity}"`;
    return `<path d="${path.d}"${fill}${stroke}${opacity}/>`;
}

/** Draws a core icon's path data (embedded from the icons org's seed) the way the icon component does: one root style and plain paths */
function coreSvg(name: string, variant: IconVariant): string {
    const icon = CORE_ICONS[name];
    const list = variant === 'outline' ? icon?.outline : icon?.filled;
    if (list === undefined) throw new Error(`The core pack has no ${variant} paths for ${name}`);
    const root = variant === 'outline' ? OUTLINE_ROOT : FILLED_ROOT;
    const paths = list.map(pathMarkup).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" ${root}>${paths}</svg>`;
}

async function rasterise(svg: string): Promise<Uint8ClampedArray> {
    const image = new Image();
    image.width = SIZE;
    image.height = SIZE;
    const loaded = new Promise<void>((resolve, reject) => {
        image.onload = () => resolve();
        image.onerror = () => reject(new Error('The SVG did not load'));
    });
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    await loaded;
    const canvas = document.createElement('canvas');
    canvas.width = SIZE;
    canvas.height = SIZE;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (context === null) throw new Error('No 2d canvas context');
    context.drawImage(image, 0, 0, SIZE, SIZE);
    return context.getImageData(0, 0, SIZE, SIZE).data;
}

function differingShare(a: Uint8ClampedArray, b: Uint8ClampedArray): number {
    let differing = 0;
    let inked = 0;
    for (let index = 3; index < a.length; index += 4) {
        const left = a[index] as number;
        const right = b[index] as number;
        if (left > 0 || right > 0) inked += 1;
        if (Math.abs(left - right) > ALPHA_TOLERANCE) differing += 1;
    }
    expect(inked).toBeGreaterThan(0);
    return differing / (a.length / 4);
}

const OUTLINE_SAMPLES: ReadonlyArray<readonly [string, string]> = [
    ['x', x],
    ['search', search],
    ['circle-check', circleCheck],
    ['alert-triangle', alertTriangle],
    ['chevron-down', chevronDown],
    ['menu-2', menu2],
    ['dots', dots],
    ['grip-vertical', gripVertical],
    ['calendar', calendar],
    ['trash', trash]
];

const FILLED_SAMPLES: ReadonlyArray<readonly [string, string]> = [
    ['circle-check', circleCheckFilled],
    ['info-circle', infoCircleFilled]
];

describe('core pack path data against the Tabler SVG', () => {
    it.each(OUTLINE_SAMPLES)('should draw the outline icon %s like its source SVG', async (name, source) => {
        // Arrange
        const expected = await rasterise(source);

        // Act
        const actual = await rasterise(coreSvg(name, 'outline'));

        // Assert
        expect(differingShare(expected, actual)).toBeLessThanOrEqual(DIFFERING_SHARE);
    });

    it.each(FILLED_SAMPLES)('should draw the filled icon %s like its source SVG', async (name, source) => {
        // Arrange
        const expected = await rasterise(source);

        // Act
        const actual = await rasterise(coreSvg(name, 'filled'));

        // Assert
        expect(differingShare(expected, actual)).toBeLessThanOrEqual(DIFFERING_SHARE);
    });

    it('should draw nothing differently when a path is changed (the comparison can fail)', async () => {
        // Arrange
        const expected = await rasterise(x);
        const wrong = coreSvg('search', 'outline');

        // Act
        const actual = await rasterise(wrong);

        // Assert
        expect(differingShare(expected, actual)).toBeGreaterThan(DIFFERING_SHARE);
    });
});
