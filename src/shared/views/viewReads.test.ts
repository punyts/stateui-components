import { codeAnswers, localeRead, logicRead } from './viewReads.js';

const SOURCE = {
    revision: 3,
    body: {
        screens: { home: { title: 'Home', root: { component: 'panel', children: {} }, locales: { de: {} } } },
        logic: { rules: { mine: { when: { path: '$.data.a' }, do: [] } } }
    },
    parts: { uses: {}, datasets: {}, models: {} }
};
const LIVE = {
    document: { screens: { home: { title: 'Home', root: { component: 'panel', children: {} } } }, logic: { rules: { mine: { when: { path: '$.data.a' }, do: [] } } } },
    revision: 3,
    base: 'en',
    screen: 'home'
};

describe('codeAnswers', () => {
    it("should list the app's parts and read a screen without its translations, with the request's stamp", () => {
        // Act
        const answers = codeAnswers(LIVE, SOURCE, { app: 'a1', at: 1 }, { app: 'a1', kind: 'screen', name: 'home', at: 2, min: 0 });

        // Assert
        expect(answers.listed).toEqual({ at: 1, parts: [{ kind: 'screen', name: 'home' }, { kind: 'appLogic', name: 'logic' }] });
        expect(answers.part).toMatchObject({ at: 2, answer: { kind: 'screen', name: 'home', revision: 3, body: { title: 'Home', root: { component: 'panel' } } } });
        expect((answers.part?.['answer'] as Record<string, Record<string, unknown>>)['body']['locales']).toBeUndefined();
    });

    it('should wait for a source at the revision a write answered, and say a part the app lacks is not there', () => {
        // Act
        const waiting = codeAnswers(LIVE, SOURCE, null, { app: 'a1', kind: 'screen', name: 'home', at: 4, min: 5 });
        const missing = codeAnswers(LIVE, SOURCE, null, { app: 'a1', kind: 'screen', name: 'nope', at: 5, min: 0 });
        const early = codeAnswers(undefined, undefined, { app: 'a1', at: 1 }, null);

        // Assert
        expect(waiting).toEqual({ listed: null, part: null });
        expect(missing.part).toEqual({ at: 5, failed: '' });
        expect(early).toEqual({ listed: null, part: null });
    });
});

describe('localeRead and logicRead', () => {
    it('should answer nothing until the live document, the source and the library have come', () => {
        // Act
        const locale = localeRead(LIVE, SOURCE, undefined);
        const logic = logicRead(undefined, SOURCE, {}, {});

        // Assert
        expect(locale).toEqual({ read: null });
        expect(logic).toEqual({ read: null });
    });
});
