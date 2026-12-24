import { openShown } from './editorPlace.js';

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
});
