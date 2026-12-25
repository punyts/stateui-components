import { boardFold, boardShown, boardStep, frameSize } from './boardView.js';
import type { BoardHeld } from './boardView.js';

const WORDS = {
    screens_addFirst: 'Add a screen',
    screens_more: 'More for {name}',
    screens_namesOnly: 'Names only',
    screens_menu: '{name}',
    screens_workOn: 'Work on {name}',
    screens_deleteConfirm: 'Delete {name}?',
    screens_titleRule: 'A title',
    screens_nameRule: 'A name',
    screens_isHome: 'home',
    views_changedElsewhere: 'Changed elsewhere',
    inspect_changeRefused: 'Refused',
    inspect_requestFailed: 'Failed'
};
const SCREENS = [{ name: 'home', title: 'Home' }, { name: 'cart', title: 'Cart' }, { name: 'pay', title: 'Pay' }];
const AREA = { left: 0, top: 0, width: 1400, height: 900 };

/** Folds the events in turn */
function fold(events: Record<string, unknown>[], from?: BoardHeld): BoardHeld {
    let held: unknown = from;
    for (const event of events) held = boardFold(held, event, WORDS);
    return held as BoardHeld;
}

/** A board of three screens, placed on the fit */
function placed(): BoardHeld {
    return fold([
        { kind: 'area', free: AREA, stage: AREA },
        { kind: 'kept', value: null },
        { kind: 'list', screens: SCREENS, start: 'home' }
    ]);
}

describe('boardView', () => {
    it('should read the frame chosen and turn it', () => {
        // Act
        const plain = frameSize('390x844', false);
        const turned = frameSize('390x844', true);
        const none = frameSize(undefined, false);

        // Assert
        expect(plain).toEqual([390, 844]);
        expect(turned).toEqual([844, 390]);
        expect(none).toEqual([1280, 800]);
    });

    it('should take the drop zones away once what is placed is let go of', () => {
        // Arrange
        const sources = { area: { free: AREA, stage: AREA }, kept: { value: null }, list: { screens: SCREENS, start: 'home' } };
        const placing = boardStep(undefined, { ...sources, dropping: { kind: 'part' } }, WORDS).next;

        // Act
        const placed = boardStep(placing, { ...sources, dropping: null }, WORDS).next;

        // Assert
        expect(placing.dropping).toEqual({ kind: 'part' });
        expect(placed.dropping).toBeNull();
    });

    it('should fold every source that changed since it last looked, in order, and none again', () => {
        // Arrange
        const sources = { area: { free: AREA, stage: AREA }, kept: { value: null }, list: { screens: SCREENS, start: 'home' }, got: { press: { value: 'cart', at: 1 } } };

        // Act
        const first = boardStep(undefined, sources, WORDS).next;
        const again = boardStep(first, sources, WORDS).next;
        const pressed = boardStep(again, { ...sources, got: { press: { value: 'pay', at: 2 } } }, WORDS).next;

        // Assert
        expect(first.placed).toBe(true);
        expect(first.current).toBe('cart');
        expect(again.go).toEqual(first.go);
        expect(pressed.current).toBe('pay');
    });

    it('should work on the screen the app opens on and fit its card once placed', () => {
        // Act
        const held = placed();

        // Assert
        expect(held.current).toBe('home');
        expect(held.placed).toBe(true);
        expect(held.fitted).toBe(true);
        expect(held.view.zoom).toBe(1);
        expect(held.view.x).toBeCloseTo((1400 - 1280) / 2);
    });

    it('should open on the view the address names before the one kept', () => {
        // Act
        const held = fold([
            { kind: 'address', screen: 'cart', view: { x: 5, y: 6, zoom: 0.5 } },
            { kind: 'area', free: AREA, stage: AREA },
            { kind: 'kept', value: { x: 1, y: 2, zoom: 0.7 } },
            { kind: 'list', screens: SCREENS, start: 'home' }
        ]);

        // Assert
        expect(held.current).toBe('cart');
        expect(held.view).toEqual({ x: 5, y: 6, zoom: 0.5 });
        expect(held.fitted).toBe(false);
    });

    it('should push the screen pressed to the address and draw its card live', () => {
        // Act
        const held = fold([{ kind: 'press', value: { app: 'a1', screen: 'cart' } }], placed());
        const shown = boardShown(held, { app: 'a1' }, WORDS);

        // Assert
        expect(held.current).toBe('cart');
        expect(held.go).toMatchObject({ screen: 'cart', push: true });
        const tiles = shown['tiles'] as Record<string, unknown>[];
        expect(tiles.map((tile) => tile['live'])).toEqual([false, true, false]);
        expect(tiles[1]).toMatchObject({ column: 'c1', row: 0, note: '1280 × 800' });
    });

    it('should show only names zoomed out and follow the card most in view zoomed in', () => {
        // Arrange
        const held = placed();

        // Act
        const out = fold([{ kind: 'view', value: { x: 0, y: 0, zoom: 0.2 } }], held);
        const over = fold([{ kind: 'view', value: { x: -(1282 + 160) * 0.8, y: 0, zoom: 0.8 } }], out);

        // Assert
        expect(out.names).toBe(true);
        expect(out.keep?.place.zoom).toBe(0.2);
        expect(over.names).toBe(false);
        expect(over.current).toBe('cart');
        expect(over.go).toMatchObject({ screen: 'cart', push: false });
    });

    it('should not take the view it drew, heard back, as a move', () => {
        // Arrange
        const held = placed();

        // Act
        const after = fold([{ kind: 'view', value: { ...held.view } }], held);

        // Assert
        expect(after.fitted).toBe(true);
        expect(after.keep).toBeNull();
    });

    it('should work on the screen an address heard after the list names', () => {
        // Act
        const held = fold([{ kind: 'address', screen: 'cart', view: null, move: false }], placed());

        // Assert
        expect(held.current).toBe('cart');
        expect(held.fitted).toBe(true);
    });

    it('should stay on the screen the address names when the live app first shows its own first screen', () => {
        // Arrange
        const held = fold([{ kind: 'address', screen: 'cart', view: null, move: false }], placed());

        // Act: the live app opens on home before it is moved to cart
        const after = fold([{ kind: 'navigated', value: 'home' }], held);

        // Assert
        expect(after.current).toBe('cart');
    });

    it('should work on the screen the address names once a later list holds it, an earlier one lacking it', () => {
        // Arrange: the address names about, and the first list has only home
        const first = fold([{ kind: 'address', screen: 'about', view: null, move: false }, { kind: 'list', screens: [{ name: 'home', title: 'Home' }], start: 'home' }]);
        const before = first.current;

        // Act
        const held = fold([{ kind: 'list', screens: [{ name: 'home', title: 'Home' }, { name: 'about', title: 'About' }], start: 'home' }], first);

        // Assert
        expect(before).toBe('home');
        expect(held.current).toBe('about');
        expect(held.address.screen).toBe('about');
    });

    it('should fit the card again when asked, after a zoom', () => {
        // Arrange
        const zoomed = fold([{ kind: 'view', value: { x: 10, y: 20, zoom: 0.5 } }], placed());

        // Act
        const held = fold([{ kind: 'ask', ask: 'fit', at: 1 }], zoomed);

        // Assert
        expect(zoomed.fitted).toBe(false);
        expect(held.fitted).toBe(true);
        expect(held.view.zoom).toBe(1);
    });

    it('should send a rename and work on the new name once it lands', () => {
        // Arrange
        const held = fold([{ kind: 'press', value: 'cart' }, { kind: 'ask', ask: 'rename', value: 'basket' }], placed());

        // Act
        const shown = boardShown(held, { app: 'a1' }, WORDS);
        const landed = fold([{ kind: 'written', state: 'ready', value: { screens: [{ name: 'home', title: 'Home' }, { name: 'basket', title: 'Cart' }], start: 'home' } }], held);

        // Assert
        expect(shown['write']).toMatchObject({ app: 'a1', action: 'rename', name: 'cart', to: 'basket' });
        expect(landed.current).toBe('basket');
        expect(landed.write).toBeNull();
    });

    it('should refuse a bad name and move the cards back when the order is refused', () => {
        // Arrange
        const held = fold([{ kind: 'press', value: 'cart' }], placed());

        // Act
        const bad = fold([{ kind: 'ask', ask: 'add', value: 'Bad Name' }], held);
        const moved = fold([{ kind: 'move', value: { key: 'pay', to: 'c0', index: 0 } }], held);
        const refused = fold([{ kind: 'written', state: 'error', error: { status: 409 } }], moved);

        // Assert
        expect(bad.status).toBe('A name');
        expect(moved.screens.map((screen) => screen.name)).toEqual(['pay', 'home', 'cart']);
        expect(boardShown(moved, { app: 'a1' }, WORDS)['write']).toMatchObject({ app: 'a1', action: 'order', order: ['pay', 'home', 'cart'] });
        expect(refused.screens.map((screen) => screen.name)).toEqual(['home', 'cart', 'pay']);
        expect(refused.status).toBe('Changed elsewhere');
    });

    it('should open the menu, confirm a delete and go to the start screen', () => {
        // Arrange
        const held = fold([{ kind: 'press', value: 'cart' }, { kind: 'menu', value: 'cart' }, { kind: 'menuDelete' }], placed());

        // Act
        const shown = boardShown(held, { app: 'a1' }, WORDS);
        const sent = fold([{ kind: 'menuConfirm' }], held);
        const done = fold([{ kind: 'written', state: 'ready', value: { screens: [{ name: 'home', title: 'Home' }, { name: 'pay', title: 'Pay' }], start: 'home' } }], sent);

        // Assert
        expect(shown['menu']).toMatchObject({ open: true, confirming: true, question: 'Delete Cart?', noEarlier: false, noLater: false, noHome: false });
        expect(sent.write?.body).toEqual({ action: 'delete', name: 'cart' });
        expect(done.menu).toBeNull();
        expect(done.current).toBe('home');
    });

    it('should draw the Add a screen card for an app with none and add home from it', () => {
        // Arrange
        const held = fold([{ kind: 'list', screens: [], start: null }], placed());

        // Act
        const shown = boardShown(held, { app: 'a1' }, WORDS);
        const added = fold([{ kind: 'add' }], held);

        // Assert
        expect(shown['noScreens']).toBe(true);
        expect(shown['tiles']).toEqual([expect.objectContaining({ id: '-add', title: 'Add a screen', add: true })]);
        expect(added.write?.body).toEqual({ action: 'add', name: 'home' });
    });

    it('should mark the selection and the part under the pointer on the live card with the Select tool', () => {
        // Arrange
        const held = fold([{ kind: 'hover', path: '$.screens.home.root.children.title', component: 'text' }], placed());

        // Act
        const shown = boardShown(held, { app: 'a1', tool: 'select', mark: { path: '$.screens.home.root', tag: 'panel' } }, WORDS);

        // Assert
        const tile = (shown['tiles'] as Record<string, unknown>[])[0] as Record<string, unknown>;
        expect(tile['noInspect']).toBe(false);
        expect(tile['marks']).toEqual([
            expect.objectContaining({ path: '$.screens.home.root', strokeWidth: 2 }),
            expect.objectContaining({ path: '$.screens.home.root.children.title', tag: 'text · title', layout: true })
        ]);
    });

    it('should place the cards by column and row and size the board from the frame', () => {
        // Arrange
        const held = fold([{ kind: 'settings', columns: 2, namesBelow: 0.3 }, { kind: 'size', frame: '390x844', turned: false }], placed());

        // Act
        const shown = boardShown(held, { app: 'a1' }, WORDS);

        // Assert
        expect(shown['places']).toEqual({
            home: { x: 0, y: 0, width: 390, height: 884 },
            cart: { x: 552, y: 0, width: 390, height: 884 },
            pay: { x: 0, y: 1044, width: 390, height: 884 }
        });
        expect(shown['theme']).toMatchObject({ board: { column: '392px', card: '1044px', height: '2088px' } });
        expect(Object.keys(shown['lanes'] as object)).toEqual(['c0', 'c1']);
    });

    it('should draw a block\'s zones on the board: the free area, or the gaps before and after the cards', () => {
        // Arrange
        const held = placed();
        const words = { ...WORDS, zone_app: 'This app', zone_first: 'First', zone_after: 'After {screen}' };

        // Act
        const board = boardShown(held, { app: 'a1', blockZones: 'board' }, words);
        const gaps = boardShown(held, { app: 'a1', blockZones: 'gaps' }, words);
        const none = boardShown(held, { app: 'a1' }, words);

        // Assert
        expect(board['zoneRects']).toEqual([{ id: 'whole', x: 12, y: 12, width: 1376, height: 876, labelX: 24, labelY: 24, label: 'This app', at: {}, tagSize: 13 }]);
        expect((gaps['zoneRects'] as Record<string, unknown>[]).map((zone) => [zone['label'], zone['at']])).toEqual([['First', { first: true }], ['After Home', { after: 'home' }], ['After Cart', { after: 'cart' }], ['After Pay', { after: 'pay' }]]);
        expect(none).toMatchObject({ zoneRects: [], noZones: true });
    });
});
