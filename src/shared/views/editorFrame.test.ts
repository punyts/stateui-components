import { frameShown, hintShown } from './editorFrame.js';

describe('frameShown', () => {
    it("should offer the device's sizes and keep a frame it has", () => {
        // Arrange
        const size = 'phone';

        // Act
        const shown = frameShown(size, '375x667');

        // Assert
        expect(shown.next).toBe('375x667');
        expect(shown.frames['390x844']).toEqual({ _label: '390 × 844' });
        expect(Object.keys(shown.frames)).toHaveLength(6);
    });

    it("should give the device's default for another device's frame, and Desktop for a device not known", () => {
        // Arrange
        const desktopFrame = '1280x800';

        // Act
        const tablet = frameShown('tablet', desktopFrame);
        const unknown = frameShown('watch', '');

        // Assert
        expect(tablet.next).toBe('834x1112');
        expect(unknown.next).toBe('1280x800');
    });
});

describe('hintShown', () => {
    it('should show the hint over a blank app with screens while the chat is closed', () => {
        // Arrange
        const ask = { closed: false, chatHidden: true, blank: true, noScreens: false, appView: false, tool: 'use' };

        // Act
        const shown = hintShown(ask);

        // Assert
        expect(shown.hidden).toBe(false);
    });

    it('should hide the hint once closed, with the chat open, while placing or when the app is not blank', () => {
        // Arrange
        const open = { closed: false, chatHidden: true, blank: true, noScreens: false, appView: false, tool: 'use' };

        // Act
        const cases = [{ ...open, closed: true }, { ...open, chatHidden: false }, { ...open, tool: 'place' }, { ...open, blank: false }, { ...open, appView: true }];

        // Assert
        for (const each of cases) expect(hintShown(each).hidden).toBe(true);
    });
});
