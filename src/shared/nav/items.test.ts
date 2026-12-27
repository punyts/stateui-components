import { describe, expect, it } from 'vitest';
import { navItemKeys } from './items.js';

describe('navItemKeys', () => {
    it('should list the menu items in order and leave out headings and dividers', () => {
        // Arrange
        const children = {
            main: { component: 'text', _text: 'Main' },
            home: { component: 'menuItem', _label: 'Home' },
            rule: { component: 'divider' },
            reports: { component: 'menuItem', _label: 'Reports' }
        };

        // Act
        const keys = navItemKeys(children);

        // Assert
        expect(keys).toEqual(['home', 'reports']);
    });

    it('should give no keys for missing or malformed children', () => {
        // Arrange
        const inputs: unknown[] = [undefined, null, 'home', { home: null, away: 'menuItem' }];

        // Act
        const results = inputs.map((input) => navItemKeys(input));

        // Assert
        expect(results).toEqual([[], [], [], []]);
    });
});
