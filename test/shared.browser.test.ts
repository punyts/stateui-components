import { afterEach, describe, expect, it } from 'vitest';
import { mountComponent } from './harness/mountComponent.js';

/** The shared settings (size, tone, corners, elevation, variant, density) on the components that gained them */

const root = (element: Element): ShadowRoot => element.shadowRoot as ShadowRoot;
const part = (element: Element, selector: string): HTMLElement => root(element).querySelector(selector) as HTMLElement;
const style = (element: Element): CSSStyleDeclaration => getComputedStyle(element);
const frame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));
const tabs = {
    one: { component: 'text', _text: 'One', placement: { _tab: 'One' } },
    two: { component: 'text', _text: 'Two', placement: { _tab: 'Two' } }
};
const item = (label: string): Record<string, unknown> => ({ component: 'menuItem', _label: label });
/** The native button of a nav's menuItem child */
const navButton = (nav: Element, key: string): HTMLElement =>
    ((root(nav).querySelector(`sui-node[state$=".children.${key}"]`) as Element).firstElementChild as Element).shadowRoot?.querySelector('button') as HTMLElement;

describe('shared settings in Chromium', () => {
    afterEach(() => {
        mountComponent.unmountAll();
    });

    it('should size tabs by size and colour the selected tab by tone', async () => {
        // Arrange
        const small = mountComponent('tabs', { size: 'sm', children: tabs });
        const large = mountComponent('tabs', { size: 'lg', tone: 'danger', children: tabs });
        await frame();

        // Act
        const smallTab = part(small.element, '[role=tab]');
        const largeTab = part(large.element, '[role=tab][aria-selected=true]');

        // Assert
        expect(smallTab.getBoundingClientRect().height).toBeLessThan(largeTab.getBoundingClientRect().height);
        expect(style(largeTab).color).not.toBe(style(part(small.element, '[role=tab][aria-selected=true]')).color);
    });

    it('should hand a nav size and tone to its items', async () => {
        // Arrange
        const plain = mountComponent('nav', { active: 'home', children: { home: item('Home'), orders: item('Orders') } });
        const toned = mountComponent('nav', { size: 'lg', tone: 'success', active: 'home', children: { home: item('Home'), orders: item('Orders') } });
        await frame();

        // Act
        const before = navButton(plain.element, 'home');
        const after = navButton(toned.element, 'home');

        // Assert
        expect(after.getBoundingClientRect().height).toBeGreaterThan(before.getBoundingClientRect().height);
        expect(style(after).color).not.toBe(style(before).color);
        expect(style(after).backgroundColor).not.toBe(style(before).backgroundColor);
    });

    it('should keep the selected colour of pagination, stepper, checkbox and segmented until a tone is set', async () => {
        // Arrange
        const pages = [mountComponent('pagination', { total: 50, page: 1 }), mountComponent('pagination', { total: 50, page: 1, tone: 'danger' })];
        const steps = [{ one: { _label: 'One' }, two: { _label: 'Two' } }].flatMap((s) => [mountComponent('stepper', { steps: s, completed: ['one'] }), mountComponent('stepper', { steps: s, completed: ['one'], tone: 'danger' })]);
        const boxes = [mountComponent('checkbox', { checked: true }), mountComponent('checkbox', { checked: true, tone: 'danger' })];
        const options = { list: { _label: 'List' }, grid: { _label: 'Grid' } };
        const groups = [mountComponent('segmented', { options, value: 'list' }), mountComponent('segmented', { options, value: 'list', tone: 'accent' })];
        await frame();

        // Act
        const fill = (element: Element, selector: string): string => style(part(element, selector)).backgroundColor;

        // Assert
        expect(fill(pages[1]!.element, '[aria-current]')).not.toBe(fill(pages[0]!.element, '[aria-current]'));
        expect(fill(steps[1]!.element, '.step[data-done] .marker')).not.toBe(fill(steps[0]!.element, '.step[data-done] .marker'));
        expect(fill(boxes[1]!.element, '.box')).not.toBe(fill(boxes[0]!.element, '.box'));
        expect(fill(groups[1]!.element, '[aria-checked=true]')).not.toBe(fill(groups[0]!.element, '[aria-checked=true]'));
    });

    it('should grow the stepper markers with size', async () => {
        // Arrange
        const steps = { one: { _label: 'One' }, two: { _label: 'Two' } };
        const small = mountComponent('stepper', { steps, size: 'sm' });
        const large = mountComponent('stepper', { steps, size: 'lg' });
        await frame();

        // Assert
        expect(part(large.element, '.marker').getBoundingClientRect().width).toBeGreaterThan(part(small.element, '.marker').getBoundingClientRect().width);
    });

    it('should square a chip and a badge with corners square', async () => {
        // Arrange
        const chip = mountComponent('chip', { _text: 'Design', corners: 'square' });
        const badge = mountComponent('badge', { _text: 'New', corners: 'square' });
        const pill = mountComponent('chip', { _text: 'Design' });
        await frame();

        // Assert
        expect(style(part(chip.element, '.chip')).borderTopLeftRadius).toBe('0px');
        expect(style(part(badge.element, '.badge')).borderTopLeftRadius).toBe('0px');
        expect(Number.parseFloat(style(part(pill.element, '.chip')).borderTopLeftRadius)).toBeGreaterThan(8);
    });

    it('should fill a toast by variant solid, lift it and an alert by elevation, and leave them flat without one', async () => {
        // Arrange
        const plain = mountComponent('toast', { _text: 'Saved', tone: 'success' });
        const solid = mountComponent('toast', { _text: 'Saved', tone: 'success', variant: 'solid', elevation: 'overlay' });
        const alert = mountComponent('alert', { _text: 'Heads up', elevation: 'raised' });
        await frame();

        // Assert
        expect(style(part(solid.element, '.toast')).backgroundColor).not.toBe(style(part(plain.element, '.toast')).backgroundColor);
        expect(style(part(plain.element, '.toast')).boxShadow).toBe('none');
        expect(style(part(solid.element, '.toast')).boxShadow).not.toBe('none');
        expect(style(part(alert.element, '.alert')).boxShadow).not.toBe('none');
    });

    it('should stand a toolbar on a surface with elevation and draw a card soft or ghost by variant', async () => {
        // Arrange
        const bare = mountComponent('toolbar', { children: { a: { component: 'button', _title: 'A' } } });
        const raised = mountComponent('toolbar', { elevation: 'raised', children: { a: { component: 'button', _title: 'A' } } });
        const outline = mountComponent('card', { _title: 'Card' });
        const ghost = mountComponent('card', { _title: 'Card', variant: 'ghost' });
        await frame();

        // Assert
        expect(style(part(bare.element, '.row')).boxShadow).toBe('none');
        expect(style(part(raised.element, '.row')).boxShadow).not.toBe('none');
        expect(style(part(outline.element, '.surface')).borderTopColor).not.toBe('rgba(0, 0, 0, 0)');
        expect(style(part(ghost.element, '.surface')).borderTopColor).toBe('rgba(0, 0, 0, 0)');
        expect(style(part(ghost.element, '.surface')).backgroundColor).toBe('rgba(0, 0, 0, 0)');
    });

    it('should tighten breadcrumb and pagination by density compact', async () => {
        // Arrange
        const items = { home: { _label: 'Home' }, shop: { _label: 'Shop' } };
        const roomy = mountComponent('breadcrumb', { items, density: 'spacious' });
        const tight = mountComponent('breadcrumb', { items, density: 'compact' });
        await frame();

        // Assert
        expect(Number.parseFloat(style(part(tight.element, 'ol')).columnGap)).toBeLessThan(Number.parseFloat(style(part(roomy.element, 'ol')).columnGap));
    });
});
