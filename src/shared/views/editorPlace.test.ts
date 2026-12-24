import { keptModel, keptReads, openShown } from './editorPlace.js';

describe('openShown', () => {
    it('should name the side panel and the sheets shown in the address order', () => {
        // Arrange
        const hidden = { share: true, prefs: false, mounts: true, feedback: true };

        // Act
        const shown = openShown('connections', hidden);

        // Assert
        expect(shown.open).toBe('connections,prefs');
    });

    it('should leave out a side panel the address cannot name and sheets not known to be shown', () => {
        // Arrange
        const hidden = { share: undefined, prefs: true };

        // Act
        const shown = openShown('inspector', hidden);

        // Assert
        expect(shown.open).toBe('');
    });

    it('should keep the model kept while it is offered, else give the first', () => {
        // Arrange
        const models = { sonnet: { _label: 'Sonnet' }, opus: { _label: 'Opus' } };

        // Act
        const picks = [keptModel('opus', models), keptModel('gone', models), keptModel(null, models), keptModel('opus', {})];

        // Assert
        expect(picks).toEqual([{ model: 'opus' }, { model: 'sonnet' }, { model: 'sonnet' }, { model: '' }]);
    });

    it('should read the frame per app and narrowness, the layers, the model, the mode, the board and the view per app, and nothing without an app', () => {
        // Act
        const reads = keptReads('a1', true);
        const none = keptReads('', false);

        // Assert
        expect(reads).toEqual({
            frame: { key: 'magnetic.frame.a1', read: true, narrow: true },
            layers: { key: 'magnetic.layers', read: true },
            model: { key: 'magnetic.model', read: true },
            mode: { key: 'magnetic.screensMode.a1', read: true },
            board: { key: 'magnetic.board', read: true },
            view: { key: 'magnetic.editorView.a1', read: true }
        });
        expect(none).toEqual({ frame: null, layers: null, model: null, mode: null, board: null, view: null });
    });
});
