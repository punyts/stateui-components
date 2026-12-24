import { canvasShown, freeArea } from './editorCanvas.js';

const page = { width: 1400, height: 900 };
const children = {
    rail: { x: 12, y: 300, width: 56, height: 300 },
    nameCorner: { x: 12, y: 12, width: 300, height: 44 },
    chatBar: { x: 400, y: 820, width: 600, height: 60 },
    zoom: { x: 1200, y: 840, width: 160, height: 40 },
    screens: { x: 80, y: 80, width: 300, height: 700 },
    side: { x: 1000, y: 0, width: 400, height: 900 }
};

describe('freeArea', () => {
    it('should leave out the rail, the corner and the chat bar, and a panel down the side only when asked', () => {
        // Act
        const stage = freeArea(children, page, 'screens', false);
        const free = freeArea(children, page, 'screens', true);

        // Assert
        expect(stage).toEqual({ left: 92, top: 88, width: 1284, height: 708 });
        expect(free).toEqual({ left: 404, top: 88, width: 972, height: 708 });
    });
});

describe('canvasShown', () => {
    it('should give the board its areas and Statenet its inset with the side panel open at the right', () => {
        // Act
        const shown = canvasShown({ boxes: { ...page, children }, sidePanel: '', sideHidden: false, view: 'statenet', statenetLook: { zoom: 0.5 }, models: { a: {}, b: {} } });

        // Assert
        expect(shown.area).toEqual({ free: { left: 92, top: 88, width: 1284, height: 708 }, stage: { left: 92, top: 88, width: 1284, height: 708 }, page });
        expect(shown.inset).toEqual({ top: 88, left: 92, right: 24, bottom: 104 });
        expect(shown.statenetInset).toEqual({ top: 88, left: 92, right: 400, bottom: 104 });
        expect(shown.zoom).toBe('50%');
        expect(shown).toMatchObject({ isNarrow: false, isShort: false, notShort: true, narrowHidden: true, wideHidden: true, noModels: false });
    });

    it("should show the view's page alone, with its chip, the layers on in Screens and the way back when Statenet led there", () => {
        // Arrange
        const words = { view_screens: 'Screens', view_theme: 'Theme', layer_data: 'Data' };

        // Act
        const screens = canvasShown({ view: 'screens', words, layers: { data: true, logic: false }, boardZoom: 1.25 });
        const theme = canvasShown({ view: 'theme', words, layers: { data: true }, led: 'theme', boardZoom: 1 });

        // Assert
        expect(screens).toMatchObject({ boardHidden: false, themeHidden: true, notScreensView: false, noBoard: false, appView: false, noBack: true, zoom: '125%' });
        expect(screens.contextItems).toEqual({ view: { text: 'Screens' }, data: { text: 'Data' } });
        expect(theme).toMatchObject({ boardHidden: true, themeHidden: false, notScreensView: true, noBoard: true, appView: true, noBack: false });
        expect(theme.contextItems).toEqual({ view: { text: 'Theme' } });
        expect(theme.area).toBeUndefined();
    });

    it("should swap the frame's sides when it is turned, and say a narrow short window", () => {
        // Act
        const shown = canvasShown({ boxes: { width: 400, height: 700, children: {} }, frame: '390x844', turned: true, models: { a: {}, b: {} } });

        // Assert
        expect(shown.boardFrame).toEqual({ frame: '844x390', turned: false });
        expect(shown).toMatchObject({ isNarrow: true, isShort: true, notShort: false, narrowHidden: false, wideHidden: true, noModels: true });
    });
});
