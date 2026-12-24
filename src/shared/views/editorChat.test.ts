import { budgetShown, chatFocusOut, chatFocusShown, chatFold, chatSend, chatShown } from './editorChat.js';

/** An ISO time at the hour and minute of this browser's time */
const at = (hour: number, minute: number): string => new Date(2026, 11, 24, hour, minute).toISOString();

const WORDS = {
    editor_you: 'You',
    editor_agent: 'Agent',
    chat_oneStep: '1 step',
    chat_steps: '{count} steps',
    chat_done: '(done)',
    chat_working: 'Working…',
    chat_limit: 'Reached a limit',
    chat_stopped: 'Stopped',
    chat_budgetLine: 'Agent use: {used} of {total} used, {left} left',
    chat_spentByHand: 'You have used your {total}.'
};

describe('chatFold', () => {
    it("should fold a turn's events into the person's message, the agent's words, its calls and its end", () => {
        // Arrange
        const inbox = [
            { seq: 1, at: at(10, 0), type: 'person', text: 'Add a list' },
            { seq: 2, at: at(10, 0), type: 'say', delta: 'Adding ' },
            { seq: 3, at: at(10, 0), type: 'tool', id: 't1', name: 'ui_nodes_write', summary: 'home' },
            { seq: 4, at: at(10, 0), type: 'toolDone', id: 't1', ok: true, result: 'written' },
            { seq: 5, at: at(10, 1), type: 'say', delta: 'it.' },
            { seq: 6, at: at(10, 1), type: 'done', outcome: 'limit' }
        ];

        // Act
        const { next } = chatFold(undefined, inbox);

        // Assert
        expect(next.messages).toEqual([
            { id: 'm1', who: 'you', text: 'Add a list', time: '10:00' },
            { id: 'm2', who: 'agent', text: 'Adding it.', time: '10:00', done: { steps: 0, outcome: 'limit', message: '' } }
        ]);
        expect(next.calls).toEqual([{ id: 't1', line: '✓ ui_nodes_write — home → written' }]);
        expect(next).toMatchObject({ seq: 6, running: false, outcome: 'limit', done: 1, streaming: '' });
    });

    it('should change nothing for events already folded, so the page may hand them again', () => {
        // Arrange
        const { next: held } = chatFold(undefined, [{ seq: 1, type: 'person', text: 'Hi' }, { seq: 2, type: 'say', delta: 'Hello' }]);

        // Act
        const { next } = chatFold(held, [{ seq: 2, type: 'say', delta: 'Hello' }]);

        // Assert
        expect(next).toEqual(held);
    });

    it('should start the conversation again from the history the stream opens with', () => {
        // Arrange
        const { next: held } = chatFold(undefined, [{ seq: 1, type: 'person', text: 'Old' }]);
        const history = [{ role: 'person', text: 'Make a form' }, { role: 'agent', text: 'Made it.', tools: ['a', 'b'], outcome: 'finished' }];

        // Act
        const { next } = chatFold(held, [{ seq: 2, at: at(9, 0), type: 'state', history, running: false }]);

        // Assert
        expect(next.messages.map((message) => message.text)).toEqual(['Make a form', 'Made it.']);
        expect(next.messages[1]?.done).toEqual({ steps: 2, outcome: 'finished', message: '' });
        expect(next.running).toBe(false);
    });
});

describe('chatShown', () => {
    it("should show a finished turn's steps and how it ended, Continue after a limit, and the line while it works", () => {
        // Arrange
        const { next: ended } = chatFold(undefined, [{ seq: 1, type: 'person', text: 'Go' }, { seq: 2, type: 'done', outcome: 'limit' }]);
        const { next: working } = chatFold(ended, [{ seq: 3, type: 'person', text: 'More' }]);

        // Act
        const after = chatShown(ended, 'Refused', WORDS);
        const during = chatShown(working, 'Refused', WORDS);

        // Assert
        expect(after.messages['m2']).toEqual({ id: 'm2', author: 'Agent', text: '**Reached a limit**', time: '' });
        expect(after).toMatchObject({ noContinue: false, working: false, status: 'Refused', noStatus: false, hasMessages: true });
        expect(during).toMatchObject({ noContinue: true, working: true, status: 'Working…' });
    });

    it('should say done for a finished turn that said nothing', () => {
        // Arrange
        const { next } = chatFold(undefined, [{ seq: 1, type: 'done', outcome: 'finished' }]);

        // Act
        const shown = chatShown(next, '', WORDS);

        // Assert
        expect(shown.messages['m1']?.text).toBe('(done)');
    });
});

describe('chatSend', () => {
    it('should ask the agent with the context of the view, the model chosen among several, the focus and the language translated into', () => {
        // Arrange
        const ask = { app: 'a1', text: ' Translate it ', view: 'locale', layers: {}, translating: 'de', model: 'big', models: { big: {}, small: {} }, focus: [{ path: '$.screens.home', label: '' }], at: 7 };

        // Act
        const { request } = chatSend(ask);

        // Assert
        expect(request).toEqual({ app: 'a1', text: 'Translate it', context: ['locale'], model: 'big', focus: ['$.screens.home'], translating: 'de', at: 7 });
    });

    it('should tell the Screens view and each layer on, and send nothing while a turn runs', () => {
        // Arrange
        const ask = { app: 'a1', text: 'Go', view: 'screens', layers: { layout: false, data: true, boxes: true }, model: 'big', models: { big: {} }, at: 1 };

        // Act
        const sent = chatSend(ask);
        const running = chatSend({ ...ask, running: true });

        // Assert
        expect(sent.request).toEqual({ app: 'a1', text: 'Go', context: ['screens', 'data', 'layout'], at: 1 });
        expect(running.request).toBeUndefined();
    });
});

describe('chatFocusShown and chatFocusOut', () => {
    it('should show a chip per thing by its place, and drop the one removed', () => {
        // Arrange
        const focus = [{ path: '$.screens.home', label: 'home' }, { path: '$.data.books', label: '' }];

        // Act
        const shown = chatFocusShown(focus);
        const kept = chatFocusOut(focus, 'f1');

        // Assert
        expect(shown).toEqual({ items: { f1: { text: 'home' }, f2: { text: '$.data.books' } }, noFocus: false });
        expect(kept.next).toEqual([{ path: '$.data.books', label: '' }]);
        expect(chatFocusOut(focus, '').next).toEqual(focus);
    });
});

describe('budgetShown', () => {
    it("should say the use and warn from four fifths of the budget, and turn the chat off once it is refused", () => {
        // Arrange
        const near = { used: 4.2, total: 5 };
        const spent = { used: 5, total: 5, refusal: 'No more' };

        // Act
        const warned = budgetShown(near, WORDS);
        const refused = budgetShown(spent, WORDS);

        // Assert
        expect(warned).toEqual({ line: 'Agent use: $4.20 of $5.00 used, $0.80 left', noBudget: false, chatOff: false, used: 420, total: 500, tone: 'warning' });
        expect(refused).toMatchObject({ line: 'You have used your $5.00.', chatOff: true, tone: 'danger' });
    });
});
