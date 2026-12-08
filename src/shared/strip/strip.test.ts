import { stripSides, stripWheelDistance } from './strip.js';

describe('stripWheelDistance', () => {
    it('should scroll a strip with hidden items by a downward wheel turn', () => {
        // Arrange
        const position = 0;
        const room = 200;

        // Act
        const distance = stripWheelDistance(0, 100, 0, false, position, room);

        // Assert
        expect(distance).toBe(100);
    });

    it('should scale a wheel that reports lines to pixels', () => {
        // Arrange
        const lines = 3;

        // Act
        const distance = stripWheelDistance(0, lines, 1, false, 0, 200);

        // Assert
        expect(distance).toBe(48);
    });

    it('should leave the turn to the page when the strip fits', () => {
        // Arrange
        const room = 0;

        // Act
        const distance = stripWheelDistance(0, 100, 0, false, 0, room);

        // Assert
        expect(distance).toBe(0);
    });

    it('should leave the turn to the page at the end it moves toward', () => {
        // Arrange
        const room = 200;

        // Act
        const forward = stripWheelDistance(0, 100, 0, false, room, room);
        const backward = stripWheelDistance(0, -100, 0, false, 0, room);
        const backFromEnd = stripWheelDistance(0, -100, 0, false, room, room);

        // Assert
        expect(forward).toBe(0);
        expect(backward).toBe(0);
        expect(backFromEnd).toBe(-100);
    });

    it('should leave sideways and pinch gestures alone', () => {
        // Arrange
        const room = 200;

        // Act
        const sideways = stripWheelDistance(80, 20, 0, false, 50, room);
        const pinch = stripWheelDistance(0, 100, 0, true, 50, room);

        // Assert
        expect(sideways).toBe(0);
        expect(pinch).toBe(0);
    });
});

describe('stripSides', () => {
    it('should mark no side of a strip that fits', () => {
        // Arrange
        const room = 0;

        // Act
        const sides = stripSides(0, room);

        // Assert
        expect(sides).toEqual({ scrolls: false, start: false, end: false });
    });

    it('should mark the sides past which items are hidden', () => {
        // Arrange
        const room = 200;

        // Act
        const atStart = stripSides(0, room);
        const between = stripSides(100, room);
        const atEnd = stripSides(room, room);

        // Assert
        expect(atStart).toEqual({ scrolls: true, start: false, end: true });
        expect(between).toEqual({ scrolls: true, start: true, end: true });
        expect(atEnd).toEqual({ scrolls: true, start: true, end: false });
    });
});
