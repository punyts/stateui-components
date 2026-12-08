import { BREAKPOINTS as LAYOUT_BREAKPOINTS } from '@punyts/stateui-app/core';
import { BREAKPOINTS } from './stack.js';

describe('stack breakpoints', () => {
    it('should equal the breakpoints at which layouts stack', () => {
        // Assert
        expect(BREAKPOINTS).toEqual(LAYOUT_BREAKPOINTS);
    });
});
