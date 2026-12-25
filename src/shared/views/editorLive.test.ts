import { liveFollow, liveNodeShown, livePartData, liveShown, liveUnitAsk } from './editorLive.js';

const document = {
    locale: 'en',
    screens: {
        home: { title: 'Home', root: { component: 'panel', children: { name: { component: 'textField', '<-value': '$.data.form.name' } } } },
        about: { root: { component: 'panel' } }
    }
};
const live = (more: Record<string, unknown> = {}) => ({ document, revision: 9, part: 4, base: 'en', screen: 'home', drawn: false, ...more });
const words = { shownIn: 'Shown in {language}', backToDefault: 'Back to {language}', value: 'Value: {value}', readBy: 'Read by: {names}', writtenBy: 'Written by: {names}', nothing: 'nothing', andMore: '{list} and {count} more' };

describe('liveShown', () => {
    it('should list the screens at the part revision and say nothing of the language while it is the app\'s own', () => {
        // Arrange
        const sources = { live: live(), words, language: 'en' };

        // Act
        const shown = liveShown(sources);

        // Assert
        expect(shown.revision).toBe(4);
        expect(shown.list).toEqual({ revision: 4, start: null, screens: [{ name: 'home', title: 'Home' }, { name: 'about', title: 'About' }] });
        expect(shown.noShownIn).toBe(true);
        expect(shown.boardLocale).toBe('');
        expect(shown.languages).toEqual({ held: [], shown: null });
    });

    it('should say the language the board shows the app in, and the way back to its own', () => {
        // Arrange
        const sources = { live: live({ locale: 'de' }), words, language: 'en', held: ['fr'] };

        // Act
        const shown = liveShown(sources);

        // Assert
        expect(shown.noShownIn).toBe(false);
        expect(shown.boardLocale).toBe('de');
        expect(shown.shownIn).toBe('Shown in German');
        expect(shown.backToDefault).toBe('Back to English');
        expect(shown.languages).toEqual({ held: ['fr'], shown: 'de' });
    });

    it('should let go of a part on a screen the live app no longer shows', () => {
        // Arrange
        const selected = '$.screens.home.root.children.name';

        // Act
        const kept = liveShown({ live: live(), selected });
        const left = liveShown({ live: live({ screen: 'about' }), selected });

        // Assert
        expect(kept.letGo).toBe(false);
        expect(left.letGo).toBe(true);
    });
});

describe('liveFollow and liveNodeShown', () => {
    it('should follow the values the part\'s events write, and the data while the Data tab shows', () => {
        // Arrange
        const path = '$.screens.home.root.children.name';
        const info = { path, component: { properties: { value: { writtenOn: ['change'] }, label: {} } } };

        // Act
        const events = liveFollow({ selected: path, info, tab: 'events' });
        const data = liveFollow({ selected: path, info, tab: 'data' });
        const none = liveFollow({ selected: '', info, tab: 'data' });

        // Assert
        expect(events.ask).toEqual({ follow: { path, names: ['value'] } });
        expect(data.ask).toEqual({ follow: { path, names: ['value'], data: true } });
        expect(none.ask).toEqual({ follow: null });
    });

    it('should show the values of the selected part only', () => {
        // Arrange
        const node = { path: '$.screens.home', values: { value: 'Ada' } };

        // Act
        const shown = liveNodeShown({ node, selected: '$.screens.home' });
        const other = liveNodeShown({ node, selected: '$.screens.about' });

        // Assert
        expect(shown.state).toEqual({ value: 'Ada' });
        expect(other.state).toEqual({});
    });
});

describe('livePartData and liveUnitAsk', () => {
    it('should give no lines without the library or the data followed', () => {
        // Act
        const rows = livePartData({ live: live(), data: { data: {} }, selected: '$.screens.home.root.children.name', words });

        // Assert
        expect(rows.rows).toEqual({});
    });

    it('should wait for the source and the library, then ask with an empty scope when they failed', () => {
        // Arrange
        const asking = { go: 'open', unit: 'rules.save', at: 5 };

        // Act
        const waiting = liveUnitAsk({ asking, live: live(), sourceStatus: { state: 'loading' }, libraryStatus: { state: 'ready' } });
        const asked = liveUnitAsk({ asking, live: live(), sourceStatus: { state: 'error' }, libraryStatus: { state: 'error' } });

        // Assert
        expect(waiting.asked).toBeNull();
        expect(asked.asked).toEqual({ go: 'open', unit: 'rules.save', group: '', name: '', scope: {}, at: 5 });
    });
});
