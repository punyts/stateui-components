import { describe, expect, it } from 'vitest';
import { mountComponent } from '../harness/mountComponent.js';

const part = (element: Element, selector: string): HTMLElement => (element.shadowRoot as ShadowRoot).querySelector(selector) as HTMLElement;
const message = (props: Record<string, unknown>) =>
    mountComponent('message', {
        avatar: { component: 'avatar', size: 'sm', _name: 'Ada' },
        children: { body: { component: 'text', _text: 'See you at noon' } },
        ...props
    });

describe('message', () => {
    it('should draw the avatar before the content, and after it for the reader\'s own', () => {
        // Arrange
        const theirs = message({});
        const mine = message({ own: true });
        const order = (mounted: { element: Element }): boolean =>
            part(mounted.element, '.avatar').getBoundingClientRect().left < part(mounted.element, '.content').getBoundingClientRect().left;

        // Assert
        expect(order(theirs)).toBe(true);
        expect(order(mine)).toBe(false);
    });

    it('should draw the content on a rounded fill with appearance bubbles, the reader\'s own in another fill', () => {
        // Arrange
        const plain = message({});
        const theirs = message({ appearance: 'bubbles' });
        const mine = message({ appearance: 'bubbles', own: true });
        const fill = (mounted: { element: Element }): string => getComputedStyle(part(mounted.element, '.content')).backgroundColor;

        // Assert
        expect(fill(plain)).toBe('rgba(0, 0, 0, 0)');
        expect(fill(theirs)).not.toBe('rgba(0, 0, 0, 0)');
        expect(fill(mine)).not.toBe(fill(theirs));
        expect(getComputedStyle(part(theirs.element, '.content')).borderTopRightRadius).not.toBe('0px');
    });
});
