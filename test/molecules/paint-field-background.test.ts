import { describe, expect, it } from 'vitest';
import { validateDocument } from '@punyts/stateui-app/core';
import type { JsonValue } from '@punyts/stateui-app/core';
import type { Catalog } from '@punyts/stateui-app/build';
import catalogJson from '../../.test-build/real/components/catalog.json';

const catalog = catalogJson as unknown as Catalog;

const SOURCE = `sha256:${'ab'.repeat(32)}`;

/** The errors of a document whose app is one paintField with this `background` */
function check(background: JsonValue): { code: string; statePath?: string }[] {
    const result = validateDocument({ locale: 'en', app: { component: 'paintField', background } }, catalog);
    return result.errors.map((error) => ({ code: error.code, statePath: error.statePath }));
}

describe('paintField background in the document check (G2.9b)', () => {
    it('should take a colour, a token, or the stream record of an image', () => {
        expect(check('#1976d2')).toEqual([]);
        expect(check('{color.surface.base}')).toEqual([]);
        for (const type of ['image/png', 'image/jpeg', 'image/gif', 'image/webp']) expect(check({ type, size: 2048, source: SOURCE, name: 'photo' })).toEqual([]);
    });

    it('should refuse a file the store does not hold as an image as SUI-STATE-INVALID', () => {
        expect(check({ type: 'text/plain', size: 12, source: SOURCE, name: 'notes.txt' })).toEqual([{ code: 'SUI-STATE-INVALID', statePath: '$.app.background' }]);
        expect(check({ type: 'application/pdf', size: 12, source: SOURCE, name: 'plan.pdf' })).toEqual([{ code: 'SUI-STATE-INVALID', statePath: '$.app.background' }]);
    });

    it('should refuse a value that is neither a colour nor a stream record', () => {
        expect(check('not a colour')).toEqual([{ code: 'SUI-STATE-INVALID', statePath: '$.app.background' }]);
        expect(check({ type: 'image/png', size: 1, source: 'sha256:short', name: 'a.png' })).toEqual([{ code: 'SUI-STATE-INVALID', statePath: '$.app.background' }]);
        expect(check('data:image/png;base64,iVBORw0KGgo=')).toEqual([{ code: 'SUI-STATE-INVALID', statePath: '$.app.background' }]);
    });
});
