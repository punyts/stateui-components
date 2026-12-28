import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { COMPONENT_CATEGORIES, DEFAULT_LEAVES, KIND_GROUPS, OVERLAY_KINDS, SHIPPED_OVERLAYS, validateDocument } from '@punyts/stateui-app/core';
import type { JsonValue, PropertyShape } from '@punyts/stateui-app/core';
import { formatError } from '@punyts/stateui-app/build';
import type { Catalog, ComposedCatalogEntry, RootCatalogEntry } from '@punyts/stateui-app/build';
import { buildComponents } from '../scripts/buildComponents.mjs';
import catalogJson from '../.test-build/real/components/catalog.json';
import { CORE_ICON_NAMES } from '../src/icons/coreNames.js';
import { findIconSeed } from '../scripts/core-icons.ts';

const root = resolve(import.meta.dirname, '..');
const catalog = catalogJson as unknown as Catalog;
const roots = catalog.components.filter((entry): entry is RootCatalogEntry => entry.tier === 'root');

/** The 16 atoms of the first library, as the component spec names them */
const SPEC_ATOMS = [
    'text', 'icon', 'image', 'button', 'link', 'badge', 'divider', 'spinner', 'progress',
    'input', 'textarea', 'select', 'checkbox', 'switch', 'tooltip', 'skeleton'
] as const;

/** The 14 molecules of the first library, as the component spec names them, less emptyState and toast, which became compositions */
const SPEC_MOLECULES = [
    'textField', 'textareaField', 'selectField', 'checkField', 'switchField', 'radioField', 'dateField', 'card',
    'alert', 'stat', 'avatar', 'searchBox', 'menuItem', 'descriptionList'
] as const;

/** The 12 composites of Epic 5, less drawer, which became modal's side (the Epic 8 composites, such as recordGrid, accordion and wizard, are not in this set) */
const SPEC_COMPOSITES = [
    'panel', 'toolbar', 'app', 'nav', 'form', 'recordList', 'list', 'modal', 'tabs', 'table', 'menu', 'toastRegion'
] as const;

/** Root components that are parts of another component, not placed by a minion: the row `table` builds per record */
const PART_COMPONENTS = ['tableRow'] as const;

/** The 2D shape components of the graphics epic 1 (G1.3) and the 3D nodes of epic 3 (G3.4): shape tier, in atoms and molecules, with no element */
const SHAPE_NAMES = ['rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'path', 'drawText', 'drawImage', 'drawGroup', 'drawRepeat', 'connector', 'camera', 'light', 'mesh', 'model', 'group3d', 'repeat3d', 'label3d'] as const;
const elements = catalog.components.filter((entry) => entry.tier !== 'shape');
/** The shapes in `atoms` and in `molecules`: they need search keys like the other atoms and molecules */
const SHAPE_MOLECULES = ['drawGroup', 'drawRepeat', 'group3d', 'repeat3d'] as const;
const SHAPE_ATOMS = SHAPE_NAMES.filter((name) => !(SHAPE_MOLECULES as readonly string[]).includes(name));

const composedEntries = catalog.components.filter((entry): entry is ComposedCatalogEntry => entry.tier === 'composed');

/** Lists what the catalog has that the spec does not, and what it lacks */
const difference = (found: readonly string[], spec: readonly string[]): { missing: string[]; extra: string[] } => ({
    missing: spec.filter((name) => !found.includes(name)),
    extra: found.filter((name) => !spec.includes(name))
});

/** Components that joined the library after the first set (Epic 8, plus popover, numberField, segmented, chip, timeField, rating, colorField, avatarGroup, codeBlock, toggleButton, timeline, pinField, carousel, commandPalette, richText, richTextField, actionBar, sources, steps, actionConfirm, composer, codeEditor, slide, slideDeck, slideView, deckClock, deckNotes, document, page, figure, heading and sheet); the Epic 4 and 5 counts below stay as the spec fixed them */
const LATER_ATOMS: readonly string[] = ['segmented', 'markdown', 'chip', 'chipList', 'codeBlock', 'toggleButton', 'richText', 'meter', 'sparkline', 'infoTip', 'qrCode', 'codeEditor', 'heading'];
const LATER_MOLECULES: readonly string[] = ['buttonGroup', 'repeat', 'treeSelectField', 'editableText', 'mediaPlayer', 'numberField', 'comboboxField', 'multiSelectField', 'breadcrumb', 'pagination', 'sliderField', 'disclosure', 'stepper', 'dateRangeField', 'fileField', 'paintField', 'timeField', 'rating', 'colorField', 'avatarGroup', 'timeline', 'pinField', 'richTextField', 'actionBar', 'sources', 'steps', 'actionConfirm', 'composer', 'dateTimeField', 'nodePreview', 'message'];
const LATER_COMPOSITES: readonly string[] = ['popover', 'tour', 'lightbox', 'map', 'accordion', 'splitPane', 'tree', 'chart', 'board', 'calendar', 'recordGrid', 'messageList', 'drawing', 'scene3d', 'window', 'carousel', 'commandPalette', 'treeDiagram', 'viewport', 'embeddedApp', 'appFrame', 'slide', 'slideDeck', 'slideView', 'deckClock', 'deckNotes', 'document', 'page', 'figure', 'sheet', 'propertyInspector'];

/** Every component Epic 8 adds; all are built, so none is skipped */
const EPIC_8_COMPONENTS = [
    'comboboxField', 'multiSelectField', 'sliderField', 'dateRangeField', 'fileField',
    'breadcrumb', 'pagination', 'disclosure', 'stepper', 'accordion', 'splitPane',
    'tree', 'chart', 'board', 'calendar', 'recordGrid', 'messageList',
    'markdown'
] as const;

const FIELDS = ['textField', 'textareaField', 'selectField', 'treeSelectField', 'checkField', 'switchField', 'radioField', 'dateField', 'numberField', 'comboboxField', 'multiSelectField', 'sliderField', 'dateRangeField', 'fileField', 'paintField', 'timeField', 'rating', 'colorField', 'pinField'] as const;

/** The icons org's icon names, from its seed (`statenet/seed/7/asset/<name>.json`, every asset of it an icon) */
let iconNames: ReadonlySet<string>;
const isIconName = (name: string): boolean => iconNames.has(name);

beforeAll(async () => {
    iconNames = new Set((await readdir(join(findIconSeed(), 'asset'))).map((file) => file.replace(/\.json$/, '')));
});

const documentOf = (node: Record<string, unknown>): Record<string, unknown> => ({ locale: 'en', app: node });
const codes = (node: Record<string, unknown>): string[] =>
    validateDocument(documentOf(node), catalog, { isIconName }).errors.map((error) => error.code);

const typesOf = (property: PropertyShape): string[] => (Array.isArray(property.type) ? property.type : [property.type]);

/** Every property of a shape and of the map items inside it, with its path (`options.icon`) */
function walk(properties: Record<string, PropertyShape>, prefix = ''): [string, PropertyShape][] {
    const found: [string, PropertyShape][] = [];
    for (const [name, property] of Object.entries(properties)) {
        found.push([`${prefix}${name}`, property]);
        if (typeof property.items === 'object') found.push(...walk(property.items, `${prefix}${name}.`));
    }
    return found;
}

/** Every icon name in a node value, wherever it sits in the example */
function iconNamesOf(entry: RootCatalogEntry): string[] {
    const names: string[] = [];
    for (const [path, property] of walk(entry.shape.properties)) {
        if (!typesOf(property).includes('icon') || path.includes('.')) continue;
        const value = entry.example[path];
        if (typeof value === 'string') names.push(value);
    }
    return names;
}

const sizeOfName = (name: string): string | undefined => catalog.components.find((entry) => entry.name === name)?.size;

describe('the component catalog holds the first library', () => {
    it('should hold exactly the atoms the component spec names (16 and the later ones), each of size atom', () => {
        // Arrange
        const found = elements.filter((entry) => entry.size === 'atom').map((entry) => entry.name);

        // Assert
        expect({ missing: [...SPEC_ATOMS, ...LATER_ATOMS].filter((name) => !found.includes(name)), extra: found.filter((name) => ![...SPEC_ATOMS, ...LATER_ATOMS].includes(name)) }).toEqual({
            missing: [],
            extra: []
        });
        expect(found).toHaveLength(16 + LATER_ATOMS.length);
    });

    it('should hold exactly the molecules the component spec names (14 and the later ones), each of size molecule', () => {
        // Arrange
        const found = elements.filter((entry) => entry.size === 'molecule').map((entry) => entry.name);

        // Assert
        expect({ missing: [...SPEC_MOLECULES, ...LATER_MOLECULES].filter((name) => !found.includes(name)), extra: found.filter((name) => ![...SPEC_MOLECULES, ...LATER_MOLECULES].includes(name)) }).toEqual({
            missing: [],
            extra: []
        });
        expect(found).toHaveLength(14 + LATER_MOLECULES.length);
    });

    it('should hold exactly the 2D shapes as shape components, with no tag and no German overlay', () => {
        // Arrange
        const shapes = catalog.components.filter((entry) => entry.tier === 'shape');

        // Assert
        expect(difference(shapes.map((entry) => entry.name), SHAPE_NAMES)).toEqual({ missing: [], extra: [] });
        expect(shapes.filter((entry) => 'tag' in entry || entry.locales.length > 0)).toEqual([]);
        expect(shapes.every((entry) => entry.category === 'graphics')).toBe(true);
    });

    it('should give every spec component its size and no other component the size atom or molecule', () => {
        // Arrange
        const specNames: readonly string[] = [...SPEC_ATOMS, ...SPEC_MOLECULES, ...LATER_ATOMS, ...LATER_MOLECULES];
        const others = elements.filter((entry) => !specNames.includes(entry.name));

        // Assert
        expect([...SPEC_ATOMS, ...LATER_ATOMS].map(sizeOfName).every((size) => size === 'atom')).toBe(true);
        expect([...SPEC_MOLECULES, ...LATER_MOLECULES].map(sizeOfName).every((size) => size === 'molecule')).toBe(true);
        expect(others.filter((entry) => entry.size === 'atom' || entry.size === 'molecule')).toEqual([]);
    });

    it('should give every component a tag, a summary, a shape, tokens or none, locales and an example', () => {
        // Assert
        for (const entry of roots) {
            expect(entry.tag, entry.name).toBe(`ui-${entry.name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`);
            expect(entry.summary.length, entry.name).toBeGreaterThan(0);
            expect(entry.shape.properties, entry.name).toBeTypeOf('object');
            expect(entry.shared, entry.name).toContain('hidden');
            expect(entry.example.component, entry.name).toBe(entry.name);
        }
    });

    it('should describe every property and placement field that is not content in one sentence of at most 200 characters', () => {
        // Arrange
        const undescribed: string[] = [];
        const malformed: string[] = [];
        for (const entry of catalog.components) {
            if (entry.tier === 'composed') continue;
            const shape = entry.shape as unknown as Record<string, Record<string, PropertyShape> | undefined>;
            for (const group of ['properties', 'placement'] as const) {
                for (const [name, property] of Object.entries(shape[group] ?? {})) {
                    if (property.kind === 'content') continue;
                    const description = property.description;

                    // Act
                    if (description === undefined) undescribed.push(`${entry.name}.${group}.${name}`);
                    else if (description.length > 200 || description.endsWith('.') || description.includes('\n')) malformed.push(`${entry.name}.${name}`);
                }
            }
        }

        // Assert
        expect(undescribed).toEqual([]);
        expect(malformed).toEqual([]);
    });
});

describe('the component catalog holds the whole Epic 5 set', () => {
    it('should hold exactly the 12 composites of Epic 5 and the later ones as root composites, besides the parts of other components', () => {
        // Arrange
        const found = roots.filter((entry) => entry.size === 'composite').map((entry) => entry.name);
        const placeable = found.filter((name) => !(PART_COMPONENTS as readonly string[]).includes(name));

        // Assert
        expect(difference(placeable, [...SPEC_COMPOSITES, ...LATER_COMPOSITES])).toEqual({ missing: [], extra: [] });
        expect(placeable).toHaveLength(12 + LATER_COMPOSITES.length);
        expect(found.filter((name) => (PART_COMPONENTS as readonly string[]).includes(name))).toEqual([...PART_COMPONENTS]);
    });

    it('should hold 42 root components of the first library besides the parts, and the later ones', () => {
        // Arrange
        const placeable = roots.filter((entry) => !(PART_COMPONENTS as readonly string[]).includes(entry.name));

        // Assert
        expect(difference(placeable.map((entry) => entry.name), [...SPEC_ATOMS, ...SPEC_MOLECULES, ...SPEC_COMPOSITES, ...LATER_ATOMS, ...LATER_MOLECULES, ...LATER_COMPOSITES])).toEqual({ missing: [], extra: [] });
        expect(placeable).toHaveLength(42 + LATER_ATOMS.length + LATER_MOLECULES.length + LATER_COMPOSITES.length);
    });

    it('should hold no composed component: they are parts of the library owner', () => {
        // Arrange
        const found = composedEntries.map((entry) => entry.name);

        // Assert
        expect(found).toEqual([]);
    });

    it('should give every root and composed component a German overlay', () => {
        // Arrange
        const without = elements.filter((entry) => !entry.locales.includes('de')).map((entry) => entry.name);

        // Assert
        expect(without).toEqual([]);
    });
});

describe('the components of Epic 8', () => {
    it.each(EPIC_8_COMPONENTS.map((name) => [name] as const))('should be in the catalog with a German overlay and an example that validates: %s', (name) => {
        // Arrange
        const entry = catalog.components.find((candidate) => candidate.name === name);

        // Act
        const result = entry === undefined ? undefined : validateDocument(documentOf(entry.example), catalog, { isIconName });

        // Assert
        expect(entry, name).toBeDefined();
        expect(entry?.locales).toContain('de');
        expect(result?.errors.map(formatError)).toEqual([]);
        expect(result?.valid).toBe(true);
    });

    it('should all be in the later sets', () => {
        // Arrange
        const later: readonly string[] = [...LATER_ATOMS, ...LATER_MOLECULES, ...LATER_COMPOSITES];

        // Assert
        expect(EPIC_8_COMPONENTS.filter((name) => !later.includes(name))).toEqual([]);
    });
});

describe('every catalog example', () => {
    it.each(roots.map((entry) => [entry.name, entry] as const))('should pass validateDocument in a minimal document: %s', (_name, entry) => {
        // Act
        const result = validateDocument(documentOf(entry.example), catalog, { isIconName });

        // Assert
        expect(result.errors.map(formatError)).toEqual([]);
        expect(result.valid).toBe(true);
    });

    it('should name only icons that pass isIconName', () => {
        // Arrange
        const used = roots.flatMap(iconNamesOf);

        // Assert
        expect(used.filter((name) => !isIconName(name))).toEqual([]);
    });
});

describe('the recordGrid catalog entry', () => {
    const entry = roots.find((candidate) => candidate.name === 'recordGrid') as RootCatalogEntry;

    it('should have a shape with the slot row, the records and the recordgrid tokens, and a German overlay', () => {
        // Assert
        expect(entry).toBeDefined();
        expect(entry.tag).toBe('ui-record-grid');
        expect(entry.size).toBe('composite');
        expect(entry.slots).toEqual([{ name: 'row', row: true }]);
        expect(Object.keys(entry.shape.properties)).toEqual(expect.arrayContaining(['records', 'order', 'key', 'overscan', 'row']));
        const tokens = (entry.shape.tokens ?? []).map((token) => [token.path, token.group, token.default]);
        expect(tokens).toEqual([
            ['recordgrid.itemmin', 'recordgrid', 'calc({size.control.md} * 6)'],
            ['recordgrid.itemheight', 'recordgrid', 'calc({size.control.md} * 4)'],
            ['recordgrid.gap', 'recordgrid', '{space.gap.md}']
        ]);
        expect(entry.locales).toContain('de');
    });

    it('should have an example node that validates and a document with records and a row template that validates', () => {
        // Arrange
        const filled = { component: 'recordGrid', '<-records': '$.data.cards', row: { component: 'text', '<-_text': '$row.name' } };

        // Act
        const minimal = validateDocument(documentOf(entry.example), catalog, { isIconName });
        const full = validateDocument({ locale: 'en', data: { cards: [{ id: 'a', name: 'A' }] }, app: filled }, catalog, { isIconName });

        // Assert
        expect(entry.example.component).toBe('recordGrid');
        expect(minimal.errors.map(formatError)).toEqual([]);
        expect(full.errors.map(formatError)).toEqual([]);
    });

    it('should not use a shared articulation name for any own property', () => {
        // Assert
        for (const name of ['tone', 'variant', 'size', 'density', 'elevation', 'textRole']) {
            expect(entry.own).not.toContain(name);
        }
    });
});

describe('the component looks a theme may choose (component-looks.md)', () => {
    const propertyOf = (component: string, name: string): PropertyShape | undefined =>
        roots.find((candidate) => candidate.name === component)?.shape.properties[name];

    it.each([
        ['button', 'caps', [false, true]],
        ['button', 'hover', ['darken', 'lift', 'tint']],
        ['toggleButton', 'caps', [false, true]],
        ['toggleButton', 'hover', ['darken', 'lift', 'tint']],
        ['card', 'hover', ['none', 'lift', 'outline', 'fill']],
        ['card', 'accent', ['none', 'top', 'start']],
        ['card', 'titleStyle', ['heading', 'title', 'label']],
        ['stat', 'appearance', ['plain', 'boxed', 'accentBar']],
        ['stat', 'iconPosition', ['chipStart', 'chipTop']],
        ['stat', 'deltaStyle', ['text', 'badge']],
        ['alert', 'accent', ['none', 'start', 'top']],
        ['alert', 'titleLayout', ['stacked', 'inline']]
    ] as const)('should give %s a themed, reflected %s whose first value is the default', (component, name, values) => {
        // Act
        const property = propertyOf(component, name);

        // Assert
        expect(property).toMatchObject({ reflect: true, themed: true, default: values[0] });
        if (typeof values[0] === 'string') expect(property?.values).toEqual(values);
    });

    it('should keep the shared and node-only looks to the values the components draw', () => {
        // Assert
        expect(propertyOf('button', 'elevation')).toMatchObject({ values: ['flat', 'raised'], default: 'flat' });
        expect(propertyOf('toggleButton', 'elevation')).toMatchObject({ values: ['flat', 'raised'], default: 'flat' });
        expect(propertyOf('stat', 'elevation')).toMatchObject({ values: ['flat', 'raised'], default: 'flat' });
        expect(propertyOf('stat', 'corners')).toBeDefined();
        expect(propertyOf('card', 'tone')).toBeDefined();
        expect(propertyOf('card', 'tone')?.default).toBeUndefined();
        expect(propertyOf('card', 'orientation')).toMatchObject({ values: ['vertical', 'horizontal', 'overlay'], default: 'vertical' });
        expect(propertyOf('card', 'orientation')?.themed).not.toBe(true);
        expect(propertyOf('stat', 'icon')?.themed).not.toBe(true);
        expect(propertyOf('alert', 'variant')?.values).toEqual(['solid', 'soft', 'outline', 'ghost']);
    });
});

describe('the second and third tiers of component looks (component-looks.md)', () => {
    const propertyOf = (component: string, name: string): PropertyShape | undefined =>
        roots.find((candidate) => candidate.name === component)?.shape.properties[name];

    it.each([
        ['badge', 'iconPosition', ['start', 'end']],
        ['badge', 'caps', [false, true]],
        ['chip', 'selectedMark', ['fill', 'check', 'outline']],
        ['divider', 'lineStyle', ['solid', 'dashed', 'dotted']],
        ['divider', 'weight', ['thin', 'thick']],
        ['link', 'iconPosition', ['start', 'end']],
        ['markdown', 'tableStyle', ['grid', 'rows', 'striped', 'plain']],
        ['markdown', 'linkUnderline', ['always', 'hover', 'none']],
        ['progress', 'thickness', ['regular', 'thin', 'thick']],
        ['progress', 'striped', [false, true]],
        ['progress', 'shape', ['bar', 'ring']],
        ['segmented', 'selectedMark', ['raised', 'fill', 'underline']],
        ['select', 'selectedMark', ['native', 'fill', 'check', 'bar']],
        ['sparkline', 'type', ['line', 'area', 'bar']],
        ['sparkline', 'curve', ['straight', 'smooth', 'step']],
        ['sparkline', 'marker', ['none', 'last', 'ends', 'extremes']],
        ['spinner', 'shape', ['ring', 'dots']],
        ['switch', 'track', ['filled', 'outline', 'soft']],
        ['switch', 'thumbMark', ['none', 'dot', 'check']],
        ['tooltip', 'appearance', ['inverse', 'surface']],
        ['tooltip', 'arrow', [false, true]],
        ['accordion', 'itemStyle', ['plain', 'divided', 'separated']],
        ['calendar', 'gridLines', ['all', 'rows', 'none']],
        ['calendar', 'headerStyle', ['sunken', 'plain', 'accent']],
        ['calendar', 'outsideDays', ['dimmed', 'shown', 'hidden']],
        ['carousel', 'indicator', ['dots', 'bars', 'numbers', 'none']],
        ['chart', 'grid', ['auto', 'both', 'horizontal', 'none']],
        ['chart', 'barCorners', ['square', 'rounded', 'pill']],
        ['chart', 'curve', ['straight', 'smooth', 'step']],
        ['chart', 'points', ['shown', 'hidden']],
        ['popover', 'appearance', ['surface', 'inverse']],
        ['popover', 'arrow', [false, true]],
        ['avatar', 'ring', ['none', 'surface', 'tone']],
        ['message', 'appearance', ['plain', 'bubbles']],
        ['avatar', 'fallback', ['initials', 'silhouette']],
        ['checkField', 'appearance', ['plain', 'card']],
        ['checkField', 'labelSide', ['end', 'start']],
        ['disclosure', 'toggleIcon', ['chevron', 'plusMinus', 'caret']],
        ['pagination', 'currentStyle', ['fill', 'soft', 'outline', 'underline']],
        ['radioField', 'appearance', ['plain', 'card', 'buttons']],
        ['radioField', 'labelSide', ['end', 'start']],
        ['selectField', 'selectedMark', ['native', 'fill', 'check', 'bar']],
        ['sliderField', 'thumbStyle', ['ring', 'filled', 'bar']],
        ['sliderField', 'track', ['medium', 'thick', 'thin']],
        ['stepper', 'markers', ['numbers', 'dots', 'bars']],
        ['stepper', 'connector', ['line', 'dashed', 'thick', 'none']],
        ['timeline', 'line', ['solid', 'dashed', 'dotted', 'none']],
        ['timeline', 'markerStyle', ['filled', 'outline', 'ring']],
        ['timeline', 'align', ['start', 'end', 'alternate']],
        ['colorField', 'focusStyle', ['ring', 'glow', 'underline']],
        ['comboboxField', 'focusStyle', ['ring', 'glow', 'underline']],
        ['dateField', 'focusStyle', ['ring', 'glow', 'underline']],
        ['dateRangeField', 'focusStyle', ['ring', 'glow', 'underline']],
        ['dateTimeField', 'focusStyle', ['ring', 'glow', 'underline']],
        ['multiSelectField', 'focusStyle', ['ring', 'glow', 'underline']],
        ['numberField', 'focusStyle', ['ring', 'glow', 'underline']],
        ['pinField', 'focusStyle', ['ring', 'glow', 'underline']],
        ['richTextField', 'focusStyle', ['ring', 'glow', 'underline']],
        ['selectField', 'focusStyle', ['ring', 'glow', 'underline']],
        ['textField', 'focusStyle', ['ring', 'glow', 'underline']],
        ['textareaField', 'focusStyle', ['ring', 'glow', 'underline']],
        ['timeField', 'focusStyle', ['ring', 'glow', 'underline']],
        ['treeSelectField', 'focusStyle', ['ring', 'glow', 'underline']]
    ] as const)('should give %s a themed, reflected %s whose first value is the default', (component, name, values) => {
        // Act
        const property = propertyOf(component, name);

        // Assert
        expect(property).toMatchObject({ reflect: true, themed: true, default: values[0] });
        if (typeof values[0] === 'string') expect(property?.values).toEqual(values);
    });

    it.each([
        ['checkbox', 'variant', ['outline', 'soft'], 'outline'],
        ['segmented', 'variant', ['soft', 'outline', 'ghost'], 'soft'],
        ['switch', 'corners', ['pill', 'rounded', 'square'], 'pill'],
        ['menu', 'variant', ['ghost', 'outline'], 'ghost'],
        ['popover', 'variant', ['ghost', 'outline'], 'ghost'],
        ['toolbar', 'variant', ['ghost', 'soft', 'outline'], 'ghost'],
        ['avatar', 'variant', ['soft', 'solid', 'outline'], 'soft'],
        ['breadcrumb', 'variant', ['ghost', 'soft', 'outline'], 'ghost'],
        ['disclosure', 'variant', ['ghost', 'outline', 'soft'], 'ghost'],
        ['pagination', 'variant', ['outline', 'ghost', 'soft'], 'outline'],
        ['pinField', 'variant', ['outline', 'soft', 'underline'], 'outline']
    ] as const)('should keep %s\'s shared %s to the values it draws, today\'s look the default', (component, name, values, fallback) => {
        // Act
        const property = propertyOf(component, name);

        // Assert
        expect(property).toMatchObject({ values, default: fallback });
    });
});

describe('content in en and de', () => {
    const overlays = new Map<string, Record<string, JsonValue>>();

    it('should give every component with a content property a German overlay and a German value for each default text', async () => {
        // Arrange
        const folder = join(root, '.test-build/real/components');
        for (const entry of roots) {
            if (entry.content.length === 0) continue;
            const file = join(folder, `${entry.name}.locale.de.json`);
            overlays.set(entry.name, JSON.parse(await readFile(file, 'utf8')) as Record<string, JsonValue>);
        }
        const missing: string[] = [];

        // Act
        for (const entry of roots) {
            if (entry.content.length === 0) continue;
            const overlay = overlays.get(entry.name) ?? {};
            for (const name of entry.content) {
                if (name.includes('.')) continue;
                const property = entry.shape.properties[name] as PropertyShape;
                const text = property.default;
                if (typeof text === 'string' && text !== '' && !(typeof overlay[name] === 'string' && overlay[name] !== '')) {
                    missing.push(`${entry.name}.${name}`);
                }
                if (text !== null && typeof text === 'object' && !Array.isArray(text)) {
                    const german = overlay[name];
                    for (const key of Object.keys(text)) {
                        const value = german !== null && typeof german === 'object' && !Array.isArray(german) ? german[key] : undefined;
                        if (typeof value !== 'string' || value === '') missing.push(`${entry.name}.${name}.${key}`);
                    }
                }
            }
        }

        // Assert
        expect(missing).toEqual([]);
        expect(catalog.locales).toEqual(['de', 'es', 'fr']);
    });

    it('should give every content property an English text: a default, or a condition or requirement that asks the node for one', () => {
        // Arrange
        const without: string[] = [];

        // Act
        for (const entry of roots) {
            for (const name of entry.content) {
                if (name.includes('.')) continue;
                const property = entry.shape.properties[name] as PropertyShape;
                if (property.default === undefined && !property.required && property.requiredWhen === undefined) without.push(`${entry.name}.${name}`);
            }
        }

        // Assert
        expect(without).toEqual([]);
    });
});

describe('the library build and its styles', () => {
    const folders: string[] = [];
    afterAll(async () => {
        for (const folder of folders) await rm(folder, { recursive: true, force: true });
    });

    it('should pass the build lint for the whole library with no error or warning', async () => {
        // Arrange
        const folder = await mkdtemp(join(tmpdir(), 'stateui-components-catalog-'));
        folders.push(folder);

        // Act
        const result = await buildComponents(resolve(root, 'components'), join(folder, 'components'));

        // Assert
        expect(result.errors.map(formatError)).toEqual([]);
        expect(result.built).toHaveLength(roots.length);
        //it builds every component, which takes longer than the default 5 s while the whole suite runs in parallel
    }, 30_000);

    it('should reference no tone colour token in any component or shared stylesheet', async () => {
        // Arrange
        const tone = /--ui-color-(?:neutral|accent|danger|warning|success|info)-(?:base|soft|on)/;
        const sheets: string[] = [];
        for (const base of [resolve(root, 'components'), resolve(root, 'src/shared/css')]) {
            for (const entry of await readdir(base, { recursive: true, withFileTypes: true })) {
                if (entry.isFile() && entry.name.endsWith('.css')) sheets.push(join(entry.parentPath, entry.name));
            }
        }

        // Act
        const offenders: string[] = [];
        for (const sheet of sheets) {
            const lines = (await readFile(sheet, 'utf8')).split('\n');
            lines.forEach((line, index) => {
                if (tone.test(line)) offenders.push(`${sheet}:${index + 1} ${line.trim()}`);
            });
        }

        // Assert
        expect(sheets.length).toBeGreaterThan(30);
        expect(offenders).toEqual([]);
    });
});

describe('component tokens and icon defaults', () => {
    it('should default every component token to references, a calc() of references or an inset of references, never a literal', () => {
        // Arrange
        const offenders: string[] = [];

        // Act
        for (const entry of roots) {
            for (const token of entry.tokens ?? []) {
                const value = token.default;
                const references = value.match(/\{[a-z0-9.]+\}/g) ?? [];
                const rest = value.replace(/\{[a-z0-9.]+\}/g, '');
                const reference = /^\{[a-z0-9.]+\}$/.test(value);
                const calc = /^calc\(.*\)$/.test(value) && references.length > 0 && /^[\s()+\-*/\d.]*$/.test(rest.replace(/^calc/, ''));
                // An inset token: two to four space-separated references (`{space.inset.md} {space.inset.lg}`)
                const inset = /^\{[a-z0-9.]+\}( \{[a-z0-9.]+\}){1,3}$/.test(value);
                if (!reference && !calc && !inset) offenders.push(`${entry.name} ${token.path} = ${value}`);
            }
        }

        // Assert
        expect(offenders).toEqual([]);
        expect(roots.some((entry) => (entry.tokens ?? []).length > 0)).toBe(true);
    });

    it('should name every token group as one lower-case word, digits allowed after the first letter (scene3d)', () => {
        // Arrange
        const groups = new Set(roots.flatMap((entry) => (entry.tokens ?? []).map((token) => token.group)));

        // Assert
        expect([...groups].filter((group) => !/^[a-z][a-z0-9]*$/.test(group))).toEqual([]);
        expect(groups.size).toBeGreaterThan(5);
    });

    it('should give every component an icon of the icon set that stands for it', () => {
        // Arrange
        const offenders: string[] = [];

        // Act
        for (const entry of catalog.components) if (entry.icon === undefined || !iconNames.has(entry.icon)) offenders.push(`${entry.name} = ${String(entry.icon)}`);

        // Assert
        expect(offenders).toEqual([]);
    });

    it('should default every icon property to a core icon or to empty', () => {
        // Arrange
        const core = new Set(CORE_ICON_NAMES);
        const offenders: string[] = [];

        // Act
        for (const entry of roots) {
            for (const [path, property] of walk(entry.shape.properties)) {
                if (!typesOf(property).includes('icon')) continue;
                const value = property.default;
                if (value !== undefined && value !== '' && !(typeof value === 'string' && core.has(value))) offenders.push(`${entry.name}.${path} = ${String(value)}`);
            }
        }

        // Assert
        expect(offenders).toEqual([]);
    });
});

describe('the accessible-name and runtime rules', () => {
    it('should report SUI-STATE-CONDITION for an icon that is not decorative and has no _label', () => {
        // Assert
        expect(codes({ component: 'icon', name: 'plus', decorative: false })).toEqual(['SUI-STATE-CONDITION']);
        expect(codes({ component: 'icon', name: 'plus', decorative: false, _label: 'Add' })).toEqual([]);
        expect(codes({ component: 'icon', name: 'plus' })).toEqual([]);
    });

    it('should report SUI-STATE-CONDITION for an image with no _alt unless it is decorative', () => {
        // Assert
        expect(codes({ component: 'image' })).toEqual(['SUI-STATE-CONDITION']);
        expect(codes({ component: 'image', _alt: 'A logo' })).toEqual([]);
        expect(codes({ component: 'image', decorative: true })).toEqual([]);
    });

    it('should name an icon-only button by its _title, which the shape declares as content with an English default', () => {
        // Arrange
        const button = roots.find((entry) => entry.name === 'button') as RootCatalogEntry;

        // Assert
        expect(button.content).toEqual(['_title']);
        expect(button.shape.properties._title?.default).toBe('Button');
        expect(button.shape.properties.iconPosition?.values).toContain('only');
        expect(codes({ component: 'button', icon: 'plus', iconPosition: 'only', _title: 'Add' })).toEqual([]);
    });

    it('should report SUI-STATE-RUNTIME for a node that sets error, touched or dirty on any field', () => {
        // Act and Assert
        for (const name of FIELDS) {
            for (const property of ['error', 'touched', 'dirty']) {
                const value = property === 'error' ? 'Wrong' : true;
                expect(codes({ component: name, [property]: value }), `${name}.${property}`).toContain('SUI-STATE-RUNTIME');
            }
        }
    });

    it('should report SUI-STATE-RUNTIME for every runtime property of every component', () => {
        // Arrange: a runtime property that still holds its default is not reported, because a resolved node carries every default, so the value differs
        const offenders: string[] = [];

        // Act
        for (const entry of roots) {
            for (const [name, property] of Object.entries(entry.shape.properties)) {
                if (!property.runtime) continue;
                if (!codes({ component: entry.name, [name]: { notTheDefault: true } }).includes('SUI-STATE-RUNTIME')) offenders.push(`${entry.name}.${name}`);
            }
        }

        // Assert
        expect(offenders).toEqual([]);
    });
});

describe('the theme section of the catalog', () => {
    const semantic = DEFAULT_LEAVES.filter((leaf) => leaf.layer === 'semantic');

    it('should list every semantic token of the default tree and no primitive', () => {
        // Arrange
        const listed = catalog.theme.tokens.map((token) => token.path);

        // Assert
        expect(listed).toEqual(semantic.map((leaf) => leaf.path));
        expect(catalog.theme.tokens.filter((token) => ['palette', 'scale', 'font'].includes(token.group))).toEqual([]);
    });

    it('should give every token a type, a default and a one-line description', () => {
        for (const token of catalog.theme.tokens) {
            expect(token.type, token.path).toBeTruthy();
            expect(token.default, token.path).not.toBe('');
            expect(token.description, token.path).toMatch(/^[^\r\n]+$/);
        }
    });

    it('should list the shipped overlays by kind with the groups the kind may touch', () => {
        expect(Object.keys(catalog.theme.overlays)).toEqual([...OVERLAY_KINDS]);
        for (const kind of OVERLAY_KINDS) {
            expect(catalog.theme.overlays[kind].map((overlay) => overlay.name)).toEqual(Object.keys(SHIPPED_OVERLAYS[kind] ?? {}));
            for (const overlay of catalog.theme.overlays[kind]) expect(overlay.groups).toEqual([...KIND_GROUPS[kind]]);
        }
    });

    it('should keep component tokens on the component entries, not in the theme section', () => {
        const groups = new Set(catalog.theme.tokens.map((token) => token.group));
        const componentGroups = roots.flatMap((entry) => (entry.tokens ?? []).map((token) => token.group));

        expect(componentGroups.length).toBeGreaterThan(0);
        for (const group of componentGroups) expect(groups.has(group), group).toBe(false);
    });
});

/** The lowercased words of a camelCase component name: `dateRangeField` is date, range, field */
const nameWords = (name: string): string[] => name.split(/(?=[A-Z])/).map((word) => word.toLowerCase());

/** True when every word of a phrase is a word of the component's own name, so the phrase says nothing the name does not */
const onlyNameWords = (phrase: string, name: string): boolean => {
    const words = nameWords(name);
    return phrase.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).every((word) => words.includes(word));
};

describe('the search keys of the atoms', () => {
    const atoms = catalog.components.filter((entry) => entry.size === 'atom');

    it('should give every atom a category from the list and three to eight purposes', () => {
        const bad = atoms
            .filter((entry) => !(COMPONENT_CATEGORIES as readonly string[]).includes(entry.category ?? '') || (entry.purposes?.length ?? 0) < 3 || (entry.purposes?.length ?? 0) > 8)
            .map((entry) => entry.name);

        expect(atoms.length).toBe(SPEC_ATOMS.length + LATER_ATOMS.length + SHAPE_ATOMS.length);
        expect(bad).toEqual([]);
    });

    it('should give no atom a purpose made only of the words of its own name', () => {
        const bad = atoms.flatMap((entry) => (entry.purposes ?? []).filter((phrase) => onlyNameWords(phrase, entry.name)).map((phrase) => `${entry.name}: ${phrase}`));

        expect(bad).toEqual([]);
    });

    it('should flag a phrase that only repeats the name', () => {
        expect(onlyNameWords('Date range', 'dateRangeField')).toBe(true);
        expect(onlyNameWords('pick a date range', 'dateRangeField')).toBe(false);
    });
});

describe('the search keys of the molecules', () => {
    const molecules = catalog.components.filter((entry) => entry.size === 'molecule');

    it('should give every molecule a category from the list and three to eight purposes', () => {
        const bad = molecules
            .filter((entry) => !(COMPONENT_CATEGORIES as readonly string[]).includes(entry.category ?? '') || (entry.purposes?.length ?? 0) < 3 || (entry.purposes?.length ?? 0) > 8)
            .map((entry) => entry.name);

        expect(molecules.length).toBe(SPEC_MOLECULES.length + LATER_MOLECULES.length + SHAPE_MOLECULES.length);
        expect(bad).toEqual([]);
    });

    it('should give no molecule a purpose made only of the words of its own name', () => {
        const bad = molecules.flatMap((entry) => (entry.purposes ?? []).filter((phrase) => onlyNameWords(phrase, entry.name)).map((phrase) => `${entry.name}: ${phrase}`));

        expect(bad).toEqual([]);
    });

    it('should put every field in forms and the named molecules in their design categories', () => {
        const categoryOf = (name: string): string | undefined => molecules.find((entry) => entry.name === name)?.category;

        expect(FIELDS.filter((name) => categoryOf(name) !== 'forms')).toEqual([]);
        expect(['breadcrumb', 'pagination', 'stepper', 'menuItem'].map(categoryOf)).toEqual(['navigation', 'navigation', 'navigation', 'navigation']);
        expect(['stat', 'descriptionList'].map(categoryOf)).toEqual(['data', 'data']);
        expect(categoryOf('alert')).toBe('feedback');
        expect(['card', 'avatar'].map(categoryOf)).toEqual(['content', 'content']);
    });

    it('should keep the phrases the search tests depend on', () => {
        const purposesOf = (name: string): readonly string[] => molecules.find((entry) => entry.name === name)?.purposes ?? [];

        expect(purposesOf('dateRangeField')).toEqual(expect.arrayContaining(['pick a date range', 'choose start and end dates', 'filter by period']));
        expect(purposesOf('stepper')).toEqual(expect.arrayContaining(['step through a process', 'show progress through steps']));
    });
});

describe('the search keys of the whole catalog', () => {
    it('should give every entry, composed included, a category from the list and three to eight purposes', () => {
        const bad = catalog.components
            .filter((entry) => !(COMPONENT_CATEGORIES as readonly string[]).includes(entry.category ?? '') || (entry.purposes?.length ?? 0) < 3 || (entry.purposes?.length ?? 0) > 8)
            .map((entry) => entry.name);

        expect(bad).toEqual([]);
    });

    it('should give no composite or composed component a purpose made only of the words of its own name', () => {
        const bad = catalog.components
            .filter((entry) => entry.size === 'composite')
            .flatMap((entry) => (entry.purposes ?? []).filter((phrase) => onlyNameWords(phrase, entry.name)).map((phrase) => `${entry.name}: ${phrase}`));

        expect(bad).toEqual([]);
    });

    it('should put the components the design names in their categories', () => {
        const categoryOf = (name: string): string | undefined => catalog.components.find((entry) => entry.name === name)?.category;

        expect([categoryOf('appFrame'), categoryOf('tableRow')]).toEqual(['layout', 'data']);
    });
});

describe('what commands need', () => {
    it('should mark the commands that do nothing or fail without a value, and the table delete that needs a row', () => {
        // Arrange
        const needs = Object.fromEntries(roots.flatMap((entry) => (entry.shape.commandNeeds === undefined ? [] : [[entry.name, entry.shape.commandNeeds]])));

        // Act and Assert
        expect(needs).toEqual({
            accordion: { open: 'value' },
            appFrame: { grant: 'value', message: 'value' },
            carousel: { select: 'value' },
            drawing: { arrange: 'value' },
            slideDeck: { select: 'value', show: 'value' },
            map: { lookAt: 'place' },
            recordGrid: { scrollTo: 'value' },
            recordList: { scrollTo: 'value' },
            sheet: { select: 'value', format: 'value', fill: 'value', border: 'value', rowHeight: 'value', columnWidth: 'value', renameSheet: 'value', showSheet: 'value', highlight: 'value' },
            stepper: { complete: 'value' },
            table: { delete: 'row' },
            tabs: { select: 'value' },
            toastRegion: { show: 'value' },
            tree: { expand: 'value', collapse: 'value' },
            viewport: { lookAt: 'box', center: 'box' }
        });
    });

    it('should mark the events whose payload carries a box or a place, which lookAt takes', () => {
        // Arrange
        const payloads = Object.fromEntries(roots.flatMap((entry) => (entry.shape.eventPayloads === undefined ? [] : [[entry.name, entry.shape.eventPayloads]])));

        // Act and Assert
        expect(payloads).toEqual({
            map: { change: 'place', select: 'place' },
            treeDiagram: { select: 'box', open: 'box' }
        });
    });
});
