import { afterEach, describe, expect, it } from 'vitest';
import { mountComponent } from '../harness/mountComponent.js';

const root = (element: Element): ShadowRoot => element.shadowRoot as ShadowRoot;

/** Whether an element is drawn: present and not hidden by the look the host shows */
const shown = (element: Element | null | undefined): boolean => element != null && getComputedStyle(element).display !== 'none';

describe('sparkline in Chromium', () => {
    afterEach(() => {
        mountComponent.unmountAll();
    });

    it('should draw a line through the values and name it with a summary', () => {
        // Arrange and Act
        const mounted = mountComponent('sparkline', { _label: 'Visits', values: [3, 9, 4, 12] });
        const line = root(mounted.element).querySelector('path.line');

        // Assert
        expect(line?.getAttribute('d')).toMatch(/^M0 \S+ L33\.33 \S+ L66\.67 \S+ L100 \S+$/);
        expect(root(mounted.element).querySelector('.sparkline')?.getAttribute('aria-label')).toBe('Visits: 4 values from 3 to 12, lowest 3, highest 12');
        expect(shown(root(mounted.element).querySelector('path.area'))).toBe(false);
    });

    it('should follow linked values and draw bars from zero for the bar type', () => {
        // Arrange
        const mounted = mountComponent('sparkline', { type: 'bar', '<-values': '$.data.trend' }, { data: { trend: [2, -1] } });

        // Act
        mounted.store.set('$.data.trend', [2, -1, 4]);

        // Assert
        const bars = Array.from(root(mounted.element).querySelectorAll('rect.bar'));
        expect(bars).toHaveLength(3);
        expect(bars[1]?.hasAttribute('data-negative')).toBe(true);
        expect(shown(root(mounted.element).querySelector('path.line'))).toBe(false);
        expect(bars.every((bar) => shown(bar))).toBe(true);
    });

    it('should fill the area under the line for the area type', () => {
        // Arrange and Act
        const mounted = mountComponent('sparkline', { type: 'area', values: [1, 2, 3] });

        // Assert
        expect(root(mounted.element).querySelector('path.area')?.getAttribute('d')).toMatch(/Z$/);
        expect(root(mounted.element).querySelector('path.line')).not.toBeNull();
    });

    it('should curve the line with curve smooth and mark the last value with marker last', () => {
        // Arrange and Act
        const mounted = mountComponent('sparkline', { values: [3, 9, 4, 12], curve: 'smooth', marker: 'last' });
        const markers = Array.from(root(mounted.element).querySelectorAll('path.marker'));

        // Assert
        expect(root(mounted.element).querySelector('path.line')?.getAttribute('d')).toMatch(/ C/);
        expect(markers).toHaveLength(1);
        expect(markers[0]?.getAttribute('d')).toMatch(/^M100 \S+ L100 \S+$/);
        expect(getComputedStyle(markers[0] as Element).strokeLinecap).toBe('round');
    });

    it('should draw no markers for the bar type', () => {
        // Arrange and Act
        const mounted = mountComponent('sparkline', { type: 'bar', values: [3, 9], marker: 'ends' });

        // Assert
        expect(root(mounted.element).querySelectorAll('path.marker')).toHaveLength(0);
    });

    it('should draw the curve and type a theme chooses on the host, with none in the node', async () => {
        // Arrange
        const mounted = mountComponent('sparkline', { values: [3, 9, 4, 12] });
        const straight = root(mounted.element).querySelector('path.line')?.getAttribute('d');

        // Act
        mounted.element.setAttribute('curve', 'smooth');
        mounted.element.setAttribute('type', 'area');
        await new Promise((resolve) => setTimeout(resolve, 0));

        // Assert
        expect(root(mounted.element).querySelector('path.line')?.getAttribute('d')).not.toBe(straight);
        expect(shown(root(mounted.element).querySelector('path.area'))).toBe(true);
    });
});
