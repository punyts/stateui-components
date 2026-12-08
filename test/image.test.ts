import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseShape, validateNode } from '@punyts/stateui-app/core';

const file = resolve(import.meta.dirname, '../components/atoms/image/image.state.json');
// The build passes library-relative paths with forward slashes; an absolute Windows path would not name the component
const parsed = parseShape(readFileSync(file, 'utf8'), 'components/atoms/image/image.state.json');
const shape = parsed.shape;
if (!shape) throw new Error(`image shape did not parse: ${JSON.stringify(parsed.errors)}`);

const PIXEL = 'data:image/svg+xml,%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20width=%271%27%20height=%271%27/%3E';
const codes = (node: Record<string, unknown>): string[] =>
    validateNode(shape, node as never, '$.app').map((error) => error.code);

describe('image shape', () => {
    it('should accept an SVG data image with an alt text', () => {
        // Act
        const result = codes({ component: 'image', src: PIXEL, _alt: 'A logo' });

        // Assert
        expect(result).toEqual([]);
    });

    it('should report SUI-STATE-CONDITION for an image with no _alt and no decorative', () => {
        // Act
        const result = codes({ component: 'image', src: PIXEL });

        // Assert
        expect(result).toEqual(['SUI-STATE-CONDITION']);
    });

    it('should accept an image with no _alt when it is decorative', () => {
        // Act
        const result = codes({ component: 'image', src: PIXEL, decorative: true });

        // Assert
        expect(result).toEqual([]);
    });

    it('should report SUI-STATE-CONDITION when decorative is false and _alt is missing', () => {
        // Act
        const result = codes({ component: 'image', decorative: false });

        // Assert
        expect(result).toEqual(['SUI-STATE-CONDITION']);
    });

    it('should accept an https picture', () => {
        // Act
        const result = codes({ component: 'image', src: 'https://example.com/a.png', _alt: 'A lamp' });

        // Assert
        expect(result).toEqual([]);
    });

    it.each(['data:image/png;base64,iVBORw0KGgo=', 'data:image/jpeg;base64,/9j/4AAQ', 'http://example.com/a.png', '//example.com/a.png', 'javascript:alert(1)', '#top', 'images/a.png'])(
        'should report SUI-STATE-INVALID for the src %s',
        (src) => {
            // Act
            const result = codes({ component: 'image', src, _alt: 'x' });

            // Assert
            expect(result).toEqual(['SUI-STATE-INVALID']);
        }
    );

    it('should accept a raster image as an object beside no src', () => {
        // Act
        const result = codes({ component: 'image', raster: { width: 16, height: 16, block: 16, pixel: 'rgba8', pixels: { r0: { c0: '#00000000' } } }, _alt: 'A sketch' });

        // Assert
        expect(result).toEqual([]);
    });

    it('should report SUI-STATE-INVALID for a value outside fit, ratio or corners', () => {
        // Act
        const result = codes({ component: 'image', _alt: 'x', fit: 'fill', ratio: '2:1', corners: 'xl' });

        // Assert
        expect(result).toEqual(['SUI-STATE-INVALID', 'SUI-STATE-INVALID', 'SUI-STATE-INVALID']);
    });
});
