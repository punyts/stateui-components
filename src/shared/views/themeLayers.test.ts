import { appThemes, appThemeWrite, fontName, pixels, shadowOf, themeDrill, themeFacetWrite, themeLayers } from './themeLayers.js';

const WORDS = { title_themes: 'Themes', title_palettes: 'Palettes', usedBy: 'Used by', names: 'Shares', namedBy: 'Named by', ownValues: 'Its own values' };

const READ = {
    appRevision: 3,
    appThemes: ['shop'],
    parts: [
        { name: 'shop', title: 'shop', summary: '', kind: 'theme', source: 'workspace', facets: { palette: 'universal.palette.nord' }, namedBy: [], usedBy: ['kestrel'], materials: [], values: { 'color.accent.base': '#3d5afe', 'font.family.sans': 'Inter, sans-serif', 'radius.md': '0.5rem' } },
        { name: 'paper', title: 'paper', summary: '', kind: 'theme', source: 'workspace', facets: {}, namedBy: [], usedBy: [], materials: [], values: {} },
        { name: 'universal.palette.nord', title: 'Nord', summary: 'Nord: cool arctic blues', kind: 'palette', source: 'library', facets: {}, namedBy: ['shop'], usedBy: [], materials: [], values: { 'color.accent.base': '#88c0d0' }, dark: { 'color.accent.base': '#5e81ac' } },
        { name: 'universal.elevation.deep', title: 'Deep', summary: '', kind: 'elevation', source: 'library', facets: {}, namedBy: [], usedBy: [], materials: [], values: { 'elevation.raised.shadow': '0 2px 6px rgba(20, 24, 40, 0.08)', 'color.backdrop': 'rgba(9, 9, 11, 0.5)' }, dark: { 'elevation.raised.shadow': '0 2px 6px rgba(0, 0, 0, 0.35)', 'color.surface.base': '#101010' } },
        { name: 'universal.palette.warm', title: 'Warm', summary: 'Warm: sun and clay', kind: 'palette', source: 'library', facets: {}, namedBy: [], usedBy: [], materials: [], values: {} }
    ]
};

describe('themeLayers', () => {
    it('should make each layer its cards with the values they draw and what they name or what names them', () => {
        // Arrange
        const read = READ;

        // Act
        const layers = themeLayers(read, WORDS) as Record<string, Record<string, Record<string, unknown>>>;

        // Assert
        expect(Object.keys(layers['themes'] ?? {})).toEqual(['p_paper', 'p_shop']);
        expect(layers['themes']?.['p_shop']).toMatchObject({ label: 'shop', note: 'Shares nord palette', inApp: true, lr1: '#3d5afe', lx1: '#3D5AFE', font: 'Inter', rm: 8 });
        expect(layers['themes']?.['p_paper']).toMatchObject({ note: 'Its own values', inApp: false, lr1: '#cccccc', font: 'System sans' });
        expect(layers['palettes']?.['p_universal_palette_nord']).toMatchObject({ label: 'Nord', note: 'Named by shop', library: true, lr1: '#88c0d0', dr1: '#5e81ac', dx1: '#5E81AC' });
        expect(layers['palettes']?.['p_universal_palette_warm']?.['note']).toBe('sun and clay');
        expect(layers['titles']).toMatchObject({ themes: 'Themes · 2', palettes: 'Palettes · 2', shapes: 'shapes · 0' });
    });

    it('should draw shadows in light and in dark, each in its own colour on its own surface', () => {
        // Arrange
        const read = READ;

        // Act
        const layers = themeLayers(read, WORDS) as Record<string, Record<string, Record<string, unknown>>>;

        // Assert
        const deep = layers['elevations']?.['p_universal_elevation_deep'] ?? layers['elevation']?.['p_universal_elevation_deep'];
        expect(deep).toMatchObject({ e1c: '#141828', n1c: '#000000', dbg: '#101010' });
        expect(Number(deep?.['n11o'])).toBeGreaterThan(Number(deep?.['e11o']));
        expect(deep?.['stext']).toContain('dark');
    });

    it('should make empty layers from nothing read', () => {
        // Arrange
        const read = null;

        // Act
        const layers = themeLayers(read, WORDS);

        // Assert
        expect(layers['themes']).toEqual({});
        expect(layers['diagrams']).toEqual({});
    });
});

describe('the card values', () => {
    it('should read lengths, font stacks and shadows', () => {
        // Arrange
        const shadow = '0 4px 12px 1px rgba(0, 0, 0, 0.25)';

        // Act
        const parsed = shadowOf(shadow);

        // Assert
        expect(pixels('1.5rem')).toBe(24);
        expect(pixels('6px')).toBe(6);
        expect(pixels('auto')).toBeUndefined();
        expect(fontName('system-ui, sans-serif')).toBe('System sans');
        expect(parsed).toEqual({ y: 4, blur: 12, spread: 1, alpha: 0.25 });
        expect(shadowOf('none')).toBeUndefined();
    });
});

describe('themeDrill', () => {
    const DRILL_WORDS = { ...WORDS, thisApp: 'this app', title_palettes: 'Palettes', unused: 'No app uses it', themeSets: 'Set in the theme itself' };
    const read = { ...READ, parts: READ.parts.map((part) => (part.name === 'shop' ? { ...part, revision: 7 } : part)) };

    it('should draw each part of the theme opened and offer the facets of the part open, its own values first', () => {
        // Arrange
        const part = 'palette';

        // Act
        const drill = themeDrill(read, 'shop', part, DRILL_WORDS) as Record<string, any>;

        // Assert
        expect(drill['title']).toBe('shop');
        expect(drill['note']).toBe('Used by this app, kestrel');
        expect(drill['parts']['palettes']['p_palette']).toMatchObject({ kind: 'palette', label: 'Nord', note: 'cool arctic blues', lr1: '#3d5afe' });
        expect(drill['parts']['shapes']['p_shape']).toMatchObject({ label: 'Its own values', note: 'Set in the theme itself', rm: 8 });
        expect(Object.keys(drill['options'])).toEqual(['o_palette_own', 'o_palette_universal_palette_nord', 'o_palette_universal_palette_warm']);
        expect(drill).toMatchObject({ partTitle: 'Palettes', choice: 'o_palette_universal_palette_nord', noPart: false });
    });

    it('should hide the panel and draw nothing for a name the read does not hold', () => {
        // Arrange
        const chosen = 'gone';

        // Act
        const drill = themeDrill(read, chosen, 'palette', DRILL_WORDS) as Record<string, any>;

        // Assert
        expect(drill['noPart']).toBe(true);
        expect(drill['parts']['palettes']).toEqual({});
    });
});

describe('themeFacetWrite', () => {
    const read = { ...READ, parts: READ.parts.map((part) => (part.name === 'shop' ? { ...part, revision: 7 } : part)) };

    it('should write another facet chosen at the theme revision and nothing for the one held or another kind', () => {
        // Arrange
        const warm = 'o_palette_universal_palette_warm';

        // Act
        const write = themeFacetWrite('app-1', read, 'shop', 'palette', warm);

        // Assert
        expect(write).toEqual({ app: 'app-1', action: 'facet', theme: 'shop', facet: 'palette', name: 'universal.palette.warm', revision: 7 });
        expect(themeFacetWrite('app-1', read, 'shop', 'palette', 'o_palette_own')).toMatchObject({ name: '' });
        expect(themeFacetWrite('app-1', read, 'shop', 'palette', 'o_palette_universal_palette_nord')).toBeNull();
        expect(themeFacetWrite('app-1', read, 'shop', 'shape', warm)).toBeNull();
    });
});

describe('appThemes', () => {
    it('should list every workspace theme with the app themes first and offer the app themes to show', () => {
        // Arrange
        const read = { appThemes: ['shop', 'night'], parts: [{ kind: 'theme', name: 'shop' }, { kind: 'theme', name: 'night' }, { kind: 'theme', name: 'calm' }, { kind: 'palette', name: 'nord' }] };
        const words = { isDefault: 'Default', include: 'Include', takeOut: 'Take out' };

        // Act
        const panel = appThemes(read, 's_night', words) as Record<string, any>;

        // Assert
        expect(panel['rows'].map((row: any) => [row.name, row.included, row.note, row.noDefault, row.includeTitle])).toEqual([
            ['shop', true, 'Default', true, 'Take out'],
            ['night', true, '', false, 'Take out'],
            ['calm', false, '', true, 'Include']
        ]);
        expect(panel['shownOptions']).toEqual({ s_shop: { _label: 'shop' }, s_night: { _label: 'night' } });
        expect(panel['shownName']).toBe('night');
        expect((appThemes(read, '', words) as Record<string, any>)['shownName']).toBe('shop');
    });
});

describe('appThemeWrite', () => {
    const read = { appThemes: ['shop', 'night'], parts: [{ kind: 'theme', name: 'shop' }, { kind: 'theme', name: 'night' }, { kind: 'theme', name: 'calm' }] };

    it('should write the change asked for that still applies and nothing otherwise', () => {
        // Arrange
        const app = 'app-1';

        // Act
        const made = appThemeWrite(app, read, 'night', '');

        // Assert
        expect(made).toEqual({ app, action: 'default', theme: 'night' });
        expect(appThemeWrite(app, read, 'shop', '')).toBeNull();
        expect(appThemeWrite(app, read, '', 'shop')).toEqual({ app, action: 'remove', theme: 'shop' });
        expect(appThemeWrite(app, read, '', 'calm')).toEqual({ app, action: 'add', theme: 'calm' });
        expect(appThemeWrite(app, { ...read, appThemes: ['shop'] }, '', 'shop')).toBeNull();
    });
});
