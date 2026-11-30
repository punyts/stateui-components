import { createStore } from '@punyts/state';
import type { ControllerContext } from '@punyts/stateui';
// The built controller, whose imports resolve beside the built shared modules
import controller from '../../.test-build/real/components/calendar.controller.js';

const RECORDS = {
    a: { title: 'Build', start: '2026-03-02', end: '2026-03-20', resource: 'crew' },
    b: { title: 'Fit-out', start: '2026-05-04', end: '2026-06-12', resource: 'crew' }
};

const start = (scale: string) => {
    const store = createStore({ locale: 'en-US', app: { component: 'calendar', view: 'timeline', scale, resourceField: 'resource', endField: 'end', date: '2026-03-10', records: RECORDS } });
    const element = document.createElement('ui-calendar');
    element.attachShadow({ mode: 'open' });
    const members = controller({ element, store, basePath: '$.app' } as unknown as ControllerContext);
    return { store, members: members as Record<string, (...args: unknown[]) => void> };
};

describe('calendar timeline scale', () => {
    it('should draw the year a month a tick at the month scale, with every record of the year on its row', () => {
        // Arrange and Act
        const { store, members } = start('month');

        // Assert
        expect(store.get('$.app.heading')).toBe('2026');
        expect(Object.keys(store.get('$.app.ticks') as object)).toHaveLength(12);
        expect(store.get('$.app.track')).toEqual({ total: 365 * 1440, min: (365 * 1440) / 96, count: 12 });
        const rows = store.get('$.app.rows') as Record<string, { records: Record<string, { key: string }> }>;
        expect(Object.values(rows.r0?.records ?? {}).map((record) => record.key)).toEqual(['a', 'b']);
        expect(store.get('$.app.visible')).toEqual({ start: '2026-01-01', end: '2026-12-31' });
        members.dispose?.();
    });

    it('should page a month at the day scale', () => {
        // Arrange
        const { store, members } = start('day');

        // Act
        members.onNext?.();

        // Assert
        expect(store.get('$.app.date')).toBe('2026-04-10');
        members.dispose?.();
    });
});

describe('calendar track default', () => {
    it('should start the track with a whole day and a minimum span, so the timeline variables are never empty before the first draw', async () => {
        // Arrange
        const { readFile } = await import('node:fs/promises');
        const { join } = await import('node:path');
        const state = JSON.parse(await readFile(join(process.cwd(), 'components/composites/calendar/calendar.state.json'), 'utf8')) as { properties: Record<string, { default?: unknown }> };

        // Act
        const track = state.properties['track']?.default;

        // Assert
        expect(track).toEqual({ total: 1440, min: 15, count: 0 });
    });
});
