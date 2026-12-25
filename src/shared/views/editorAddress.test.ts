import { addressOf, addressShown, addressStep, placeOf } from './editorAddress.js';
import type { AddressHeld } from './editorAddress.js';

/** The logic started on an app and its address read */
function started(read: Record<string, unknown>): AddressHeld {
    const asked = addressStep(undefined, { app: 'a1' });
    return addressStep(asked, { app: 'a1', read });
}

describe('placeOf and addressOf', () => {
    it('should read the screen, the view, what is open and the other parameters, and write them back', () => {
        // Arrange
        const address = { path: '/edit/a1/screens/home', query: { open: 'prefs,screens,nope', editor: 'code' }, hash: '10,20,0.5', entry: null };

        // Act
        const place = placeOf(address);

        // Assert
        expect(place).toEqual({ screen: 'home', view: { x: 10, y: 20, zoom: 0.5 }, open: ['screens', 'prefs'], query: { editor: 'code' } });
        expect(addressOf('a1', place)).toBe('/edit/a1/screens/home?editor=code&open=screens,prefs#10,20,0.5');
    });
});

describe('addressStep', () => {
    it('should read the address once the app is known, then open what it names and tell the screen and the board', () => {
        // Arrange
        const asked = addressStep(undefined, { app: 'a1' });

        // Act
        const held = addressStep(asked, { app: 'a1', read: { path: '/edit/a1/screens/list', query: { open: 'connections,share' }, hash: '', entry: null } });

        // Assert
        expect(addressShown(asked).request).toEqual({ at: 1 });
        expect(addressShown(held)).toMatchObject({
            asked: { side: 'connections', share: true, prefs: false, mounts: false, feedback: false },
            screen: 'list',
            board: { screen: 'list', view: null, move: false }
        });
    });

    it('should push an entry when something opens, and go back when it closes right after', () => {
        // Arrange
        const held = started({ path: '/edit/a1', query: {}, hash: '', entry: null });

        // Act
        const opened = addressStep(held, { app: 'a1', read: { path: '/edit/a1', query: {}, hash: '', entry: null }, open: 'prefs' });
        const closed = addressStep(opened, { app: 'a1', read: { path: '/edit/a1', query: {}, hash: '', entry: null }, open: '' });

        // Assert
        expect(opened.request).toMatchObject({ go: '/edit/a1?open=prefs', push: true, entry: { opened: 'prefs', before: '/edit/a1' } });
        expect(closed.request).toMatchObject({ back: true });
    });

    it('should hear what the address asked to open as the address already, and move nothing', () => {
        // Arrange
        const held = started({ path: '/edit/a1', query: { open: 'screens' }, hash: '', entry: null });
        const request = held.request;

        // Act
        const next = addressStep(held, { app: 'a1', read: { path: '/edit/a1', query: { open: 'screens' }, hash: '', entry: null }, open: 'screens' });

        // Assert
        expect(next.request).toEqual(request);
    });

    it('should move to the screen and view the board asks for, pushing a screen chosen, and hear Back as the board moving', () => {
        // Arrange
        const read = { path: '/edit/a1', query: {}, hash: '', entry: null };
        const held = started(read);

        // Act
        const chosen = addressStep(held, { app: 'a1', read, go: { screen: 'list', push: true, at: 5 } });
        const panned = addressStep(chosen, { app: 'a1', read, go: { view: { x: 1, y: 2, zoom: 1 }, push: false, at: 6 } });
        const back = addressStep(panned, { app: 'a1', read, go: { view: { x: 1, y: 2, zoom: 1 }, push: false, at: 6 }, moved: { address: read, at: 9 } });

        // Assert
        expect(chosen.request).toMatchObject({ go: '/edit/a1/screens/list', push: true });
        expect(chosen.screen).toBe('list');
        expect(panned.request).toMatchObject({ go: '/edit/a1/screens/list#1,2,1' });
        expect(panned.request).not.toHaveProperty('push');
        expect(addressShown(back)).toMatchObject({ screen: '', board: { screen: null, view: null, move: true } });
    });

    it('should drop the Appearance sheet from the address when a language is chosen, and keep the query for the running app', () => {
        // Arrange
        const read = { path: '/edit/a1', query: { open: 'prefs', editor: 'code' }, hash: '', entry: null };
        const held = addressStep(started(read), { app: 'a1', read, open: 'prefs', language: 'en' });

        // Act
        const next = addressStep(held, { app: 'a1', read, open: 'prefs', language: 'de' });

        // Assert
        expect(next.request).toMatchObject({ go: '/edit/a1?editor=code' });
        expect(addressShown(next).appQuery).toBe('?editor=code');
    });

    it('should drop the language from the address once the board goes back to the app\'s own, and not before it showed another', () => {
        // Arrange: opened with ?locale=de, the board not yet showing the app
        const read = { path: '/edit/a1', query: { locale: 'de' }, hash: '', entry: null };
        const opened = addressStep(started(read), { app: 'a1', read, board: '' });
        const german = addressStep(opened, { app: 'a1', read, board: 'de' });

        // Act
        const back = addressStep(german, { app: 'a1', read, board: '' });

        // Assert
        expect(german.request).toEqual(opened.request);
        expect(back.request).toMatchObject({ go: '/edit/a1' });
        expect(back.request).not.toHaveProperty('push');
    });
});
