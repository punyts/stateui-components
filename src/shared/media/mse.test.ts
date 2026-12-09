import { canPlayThroughMse, mediaSourceClass, planWindow, segmentAt, sourceBufferType } from './mse.js';

describe('MSE planning', () => {
    const times = [0, 4, 8, 12, 16, 20, 24, 28];

    it('should find the segment that holds a time', () => {
        // Act and Assert
        expect(segmentAt(times, 0)).toBe(0);
        expect(segmentAt(times, 9.5)).toBe(2);
        expect(segmentAt(times, 100)).toBe(7);
        expect(segmentAt([], 3)).toBe(0);
    });

    it('should hold four segments from the one before the playhead, inside the segments there are', () => {
        // Act and Assert
        expect(planWindow(times, 0, false)).toEqual({ start: 0, count: 4 });
        expect(planWindow(times, 13, false)).toEqual({ start: 2, count: 4 });
        expect(planWindow(times, 29, false)).toEqual({ start: 4, count: 4 });
        expect(planWindow([0, 4], 1, false)).toEqual({ start: 0, count: 2 });
    });

    it('should reach past the last segment of a live record for the ones appended next', () => {
        // Act and Assert
        expect(planWindow(times, 29, true)).toEqual({ start: 4, count: 8 });
        expect(planWindow([], 0, true)).toEqual({ start: 0, count: 4 });
    });

    it('should take ManagedMediaSource before MediaSource, and a type with its codec', () => {
        // Arrange
        class Managed {
            static isTypeSupported(type: string): boolean {
                return type === 'video/webm; codecs="vp9"';
            }
        }
        class Plain {}

        // Act and Assert
        expect(mediaSourceClass({ ManagedMediaSource: Managed, MediaSource: Plain })).toBe(Managed);
        expect(mediaSourceClass({ MediaSource: Plain })).toBe(Plain);
        expect(mediaSourceClass({})).toBeUndefined();
        expect(sourceBufferType({ type: 'video/mp4', codec: 'avc1.64001f,mp4a.40.2' })).toBe('video/mp4; codecs="avc1.64001f,mp4a.40.2"');
        expect(canPlayThroughMse({ type: 'video/webm', codec: 'vp9' }, { ManagedMediaSource: Managed })).toBe(true);
        expect(canPlayThroughMse({ type: 'video/webm', codec: 'vp8' }, { ManagedMediaSource: Managed })).toBe(false);
        expect(canPlayThroughMse({ type: 'video/webm', codec: '' }, { ManagedMediaSource: Managed })).toBe(false);
        expect(canPlayThroughMse({ type: 'video/webm', codec: 'vp9' }, {})).toBe(false);
    });
});
