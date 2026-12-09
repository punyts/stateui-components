import { describe, expect, it } from 'vitest';
import { themeTokenLookup, libraryFromCatalog, validateDocument } from '@punyts/stateui-app/core';
import { formatError } from '@punyts/stateui-app/build';
import type { Catalog, RootCatalogEntry, ShapeCatalogEntry } from '@punyts/stateui-app/build';
import catalogJson from '../.test-build/real/components/catalog.json';
import { NODE3D_KINDS, NODE3D_PROPERTIES } from '../src/shared/scene3d/tree.js';

const catalog = catalogJson as unknown as Catalog;
const hasToken = themeTokenLookup(libraryFromCatalog(catalog));

/** The 3D nodes (G3.4 of the graphics epic 3; `repeat3d` and `label3d` with their renderers, G3.6 and G3.6b) and the group folders they sit in */
const NODES = {
    camera: 'atom',
    light: 'atom',
    mesh: 'atom',
    model: 'atom',
    group3d: 'molecule',
    repeat3d: 'molecule',
    label3d: 'atom'
} as const;

/** The properties every 3D node has: the partials `transform3d`, `interaction3d` and `motion3d` */
const COMMON = ['position', 'rotation', 'scale', 'visible', 'interactive', '_label', 'transition', 'animate', 'layers', 'velocity', 'body'];

const GLB = { type: 'model/gltf-binary', size: 18_000, codec: '', segments: { s0: { at: 0, bytes: { '@bytes': '0b'.repeat(32), size: 1 } } }, name: 'chair.glb' };
const PNG = { type: 'image/png', size: 2_000, codec: '', segments: { s0: { at: 0, bytes: { '@bytes': '7c'.repeat(32), size: 1 } } }, name: 'wood.png' };

/** One node of each kind, with the properties that make it draw something */
const ONE_OF_EACH: Record<string, Record<string, unknown>> = {
    eye: { component: 'camera', kind: 'perspective', position: [0, 2, 6], target: [0, 0, 0], fov: 45, active: true },
    sun: { component: 'light', kind: 'directional', color: '{color.surface.raised}', intensity: 2.5, position: [5, 10, 5], shadows: true },
    fill: { component: 'light', kind: 'ambient', color: '#ffffff', intensity: 0.4 },
    box: {
        component: 'mesh',
        geometry: { kind: 'box', width: 1, height: 1, depth: 1 },
        material: { color: '{color.accent.base}', metalness: 0.2, roughness: 0.6, opacity: 1, emissive: '#000000', map: PNG },
        castShadow: true,
        rotation: [0, 45, 0],
        interactive: true,
        _label: 'Box',
        transition: { duration: 300, easing: 'standard' }
    },
    chair: { component: 'model', src: GLB, animation: 'Idle', playing: true, scale: [2, 2, 2] },
    tag: { component: 'label3d', _text: 'Oak chair', color: '{color.text.base}', fontSize: 0.25, position: [0, 1.5, 0], interactive: true, _label: 'Chair label' },
    rig: {
        component: 'group3d',
        position: [1, 0, 0],
        children: {
            ball: { component: 'mesh', geometry: { kind: 'sphere', radius: 0.5, segments: 32 }, animate: { name: 'bob', duration: 2000, loop: true } },
            ring: { component: 'mesh', geometry: { kind: 'torus', radius: 1, tube: 0.1 }, animate: { name: 'spin' } },
            nested: { component: 'group3d', children: { cap: { component: 'mesh', geometry: { kind: 'capsule', radius: 0.2, height: 1 }, animate: { name: 'pulse' } } } }
        }
    }
};

function sceneDocument(children: Record<string, unknown>, own: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        locale: 'en',
        app: { component: 'scene3d', _title: 'Chair', background: '{scene3d.background}', environment: 'studio', fog: { color: '#cccccc', near: 5, far: 30 }, controls: 'orbit', ...own, children }
    };
}

const validate = (document: Record<string, unknown>) => validateDocument(document, catalog, { hasToken });
const codesAt = (document: Record<string, unknown>): string[][] => validate(document).errors.map((error) => [error.code, error.statePath ?? '']);

describe('scene3d and the 3D nodes in the catalog', () => {
    it('should hold scene3d as a root composite with its properties, its key, exported and recorded events, tokens and German title', () => {
        // Arrange
        const entry = catalog.components.find((candidate) => candidate.name === 'scene3d') as RootCatalogEntry;

        // Assert
        expect(entry.tier).toBe('root');
        expect(entry.tag).toBe('ui-scene3d');
        expect(entry.size).toBe('composite');
        expect(entry.category).toBe('graphics');
        expect(entry.purposes?.length).toBeGreaterThanOrEqual(3);
        expect(entry.own).toEqual(['background', 'backgroundImage', 'environment', 'fog', 'controls', 'keys', 'play', 'exportRequest', 'exported', 'recordRequest', 'recorded', '_title', '_description', '_fallback']);
        expect(entry.shape.properties.environment?.values).toEqual(['none', 'studio', 'daylight', 'neutral']);
        expect(entry.shape.properties.controls?.values).toEqual(['none', 'orbit', 'pan']);
        expect(entry.shape.properties.controls?.default).toBe('none');
        expect(entry.shape.properties.keys?.default).toEqual([]);
        expect(entry.shape.events).toEqual(['key', 'exported', 'recorded']);
        expect(entry.shape.properties.exported?.default).toEqual({});
        expect(Object.keys(entry.shape.properties.fog?.validators.fields ?? {})).toEqual(['color', 'near', 'far']);
        expect(entry.shape.childComponents).toEqual(Object.keys(NODES));
        expect((entry.tokens ?? []).map((token) => token.path)).toEqual(['scene3d.background', 'scene3d.ambient', 'scene3d.height']);
        expect(entry.locales).toEqual(['de', 'es', 'fr']);
    });

    it.each(Object.entries(NODES))('should hold %s as a shape of size %s with the shared 3D properties and the events press, hover, dragEnd, contact, marker and settle', (name, size) => {
        // Arrange
        const entry = catalog.components.find((candidate) => candidate.name === name) as ShapeCatalogEntry;

        // Assert
        expect(entry.tier).toBe('shape');
        expect(entry.size).toBe(size);
        expect(entry.category).toBe('graphics');
        expect(entry.purposes?.length).toBeGreaterThanOrEqual(3);
        expect(entry.events).toEqual(['press', 'hover', 'dragEnd', 'contact', 'marker', 'settle']);
        expect(entry.shape.properties.body?.validators.fields?.onContact?.values).toEqual(['stop', 'bounce', 'pass']);
        expect(Object.keys(entry.shape.properties)).toEqual(expect.arrayContaining(COMMON));
        expect(entry.shape.properties.position?.validators).toEqual({ vector: 3 });
        expect(entry.shape.properties.animate?.validators.fields?.name?.values).toEqual(['spin', 'bob', 'pulse', 'keyframes', 'path']);
    });

    it('should give each node its own properties, with the vector, range, fields and stream validators', () => {
        // Arrange
        const shape = (name: string) => (catalog.components.find((candidate) => candidate.name === name) as ShapeCatalogEntry).shape;

        // Assert
        expect(shape('camera').properties.fov?.validators).toEqual({ range: { min: 1, max: 179 } });
        expect(shape('camera').properties.target?.validators).toEqual({ vector: 3 });
        expect(shape('light').properties.intensity?.validators).toEqual({ range: { min: 0, max: 100 } });
        expect(shape('light').properties.kind?.values).toEqual(['ambient', 'directional', 'point', 'spot']);
        expect(shape('mesh').properties.geometry?.validators.fields?.kind?.values).toEqual(['box', 'sphere', 'cylinder', 'cone', 'plane', 'torus', 'capsule', 'custom']);
        expect(Object.keys(shape('mesh').properties.material?.validators.fields ?? {})).toEqual(['color', 'metalness', 'roughness', 'opacity', 'emissive', 'map', 'bumpMap', 'bumpScale', 'fur']);
        expect(Object.keys(shape('mesh').properties.material?.validators.fields?.fur?.validators?.fields ?? {})).toEqual(['length', 'density', 'curl', 'droop', 'bones', 'shells', 'color', 'tipColor']);
        expect(shape('mesh').properties.material?.validators.fields?.map?.validators?.media).toEqual({ types: ['image/png', 'image/jpeg', 'image/gif', 'image/webp'] });
        expect(shape('model').properties.src?.validators).toEqual({ media: { types: ['model/gltf-binary'] } });
        expect(Object.keys(shape('model').properties)).toEqual(expect.arrayContaining(['src', 'animation', 'playing']));
        expect(shape('group3d').childComponents).toEqual(Object.keys(NODES));
    });

    it('should hold repeat3d with records and a row slot that takes a mesh or a group3d (G3.6, group rows)', () => {
        // Arrange
        const entry = catalog.components.find((candidate) => candidate.name === 'repeat3d') as ShapeCatalogEntry;

        // Assert
        expect(entry.shape.properties.records?.type).toEqual(['array', 'object']);
        expect(entry.shape.properties.row?.type).toBe('node');
        expect(entry.shape.properties.row?.childComponents).toEqual(['mesh', 'group3d']);
    });

    it('should hold label3d with _text as content, a color and a fontSize in scene units (G3.6b)', () => {
        // Arrange
        const entry = catalog.components.find((candidate) => candidate.name === 'label3d') as ShapeCatalogEntry;

        // Assert
        expect(entry.shape.properties._text?.kind).toBe('content');
        expect(entry.shape.properties.color?.validators).toEqual({ color: true });
        expect(entry.shape.properties.fontSize?.validators).toEqual({ range: { min: 0, max: 1000 } });
        expect(entry.shape.properties.fontSize?.default).toBe(0.3);
        expect(entry.shape.childComponents).toBeUndefined();
    });

    it('should read the nodes the catalog has, and no other (G3.5)', () => {
        // Assert
        expect([...NODE3D_KINDS].sort()).toEqual(Object.keys(NODES).sort());
    });

    it.each(Object.keys(NODES))('should list the properties of %s in NODE3D_PROPERTIES, which the scene reads linked values by (G3.5)', (name) => {
        // Arrange
        const entry = catalog.components.find((candidate) => candidate.name === name) as ShapeCatalogEntry;
        const declared = Object.entries(entry.shape.properties)
            .filter(([, property]) => property.type !== 'node')
            .map(([key]) => key);

        // Assert
        expect([...NODE3D_PROPERTIES[name as keyof typeof NODES]].sort()).toEqual(declared.sort());
    });
});

describe('a 3D scene document', () => {
    it('should validate with one of each node, tokens, media records and nested groups', () => {
        // Act
        const result = validate(sceneDocument(ONE_OF_EACH));

        // Assert
        expect(result.errors.map(formatError)).toEqual([]);
        expect(result.valid).toBe(true);
    });

    it('should refuse a position, rotation, scale and target that are not three numbers', () => {
        // Act
        const found = codesAt(
            sceneDocument({
                a: { component: 'mesh', position: [0, 0] },
                b: { component: 'mesh', rotation: [0, 0, 0, 0] },
                c: { component: 'mesh', scale: [1, 'x', 1] },
                d: { component: 'camera', target: [0, 0] }
            })
        );

        // Assert
        expect(found).toEqual([
            ['SUI-STATE-INVALID', '$.app.children.a.position'],
            ['SUI-STATE-INVALID', '$.app.children.b.rotation'],
            ['SUI-STATE-INVALID', '$.app.children.c.scale'],
            ['SUI-STATE-INVALID', '$.app.children.d.target']
        ]);
    });

    it('should refuse an fov or intensity out of range and a material value out of 0..1', () => {
        // Act
        const found = codesAt(
            sceneDocument({
                wide: { component: 'camera', fov: 180 },
                narrow: { component: 'camera', fov: 0 },
                blinding: { component: 'light', intensity: 101 },
                shiny: { component: 'mesh', material: { metalness: 1.5 } },
                ghost: { component: 'mesh', material: { opacity: -0.1 } }
            })
        );

        // Assert
        expect(found).toEqual([
            ['SUI-STATE-INVALID', '$.app.children.wide.fov'],
            ['SUI-STATE-INVALID', '$.app.children.narrow.fov'],
            ['SUI-STATE-INVALID', '$.app.children.blinding.intensity'],
            ['SUI-STATE-INVALID', '$.app.children.shiny.material'],
            ['SUI-STATE-INVALID', '$.app.children.ghost.material']
        ]);
    });

    it('should take fur within its bounds and refuse shells outside 8..32, a negative length, a curl or droop over 1 and a field it does not know', () => {
        // Act
        const found = codesAt(
            sceneDocument({
                dog: { component: 'mesh', material: { color: '#a0522d', fur: { length: 0.08, density: 120, curl: 0.4, droop: 0.6, bones: { snout: 0.2 }, shells: 24, color: '#a0522d', tipColor: '#f5deb3' } } },
                few: { component: 'mesh', material: { fur: { shells: 4 } } },
                many: { component: 'mesh', material: { fur: { shells: 33 } } },
                bald: { component: 'mesh', material: { fur: { length: -0.1 } } },
                curly: { component: 'mesh', material: { fur: { curl: 1.5 } } },
                limp: { component: 'mesh', material: { fur: { droop: 1.5 } } },
                odd: { component: 'mesh', material: { fur: { wiggle: 1 } } }
            })
        );

        // Assert
        expect(found).toEqual(['few', 'many', 'bald', 'curly', 'limp', 'odd'].map((key) => ['SUI-STATE-INVALID', `$.app.children.${key}.material`]));
    });

    it('should refuse an unknown geometry, a material colour that is not one, a fog field it does not know and a 2D animate name', () => {
        // Act
        const found = codesAt(
            sceneDocument(
                {
                    blob: { component: 'mesh', geometry: { kind: 'blob' } },
                    sizeless: { component: 'mesh', geometry: { width: 1 } },
                    muddy: { component: 'mesh', material: { color: 'rgb(1, 2' } },
                    fader: { component: 'mesh', animate: { name: 'fade' } }
                },
                { fog: { color: '#cccccc', density: 0.1 } }
            )
        );

        // Assert
        expect(found).toEqual([
            ['SUI-STATE-INVALID', '$.app.fog'],
            ['SUI-STATE-INVALID', '$.app.children.blob.geometry'],
            ['SUI-STATE-INVALID', '$.app.children.sizeless.geometry'],
            ['SUI-STATE-INVALID', '$.app.children.muddy.material'],
            ['SUI-STATE-INVALID', '$.app.children.fader.animate']
        ]);
    });

    it('should take a custom geometry of vertices and faces, and refuse one whose faces cannot be drawn (mesh editor, V1)', () => {
        // Arrange
        const vertices = [[0, 0, 0], [1, 0, 0], [0, 1, 0]];

        // Act
        const found = codesAt(
            sceneDocument({
                tri: { component: 'mesh', geometry: { kind: 'custom', vertices, faces: [[0, 1, 2]], shading: 'smooth' } },
                empty: { component: 'mesh', geometry: { kind: 'custom', vertices: [], faces: [] } },
                outside: { component: 'mesh', geometry: { kind: 'custom', vertices, faces: [[0, 1, 3]] } },
                faceless: { component: 'mesh', geometry: { kind: 'custom', vertices } },
                glossy: { component: 'mesh', geometry: { kind: 'custom', vertices, faces: [], shading: 'glossy' } }
            })
        );

        // Assert
        expect(found).toEqual([
            ['SUI-STATE-INVALID', '$.app.children.outside.geometry'],
            ['SUI-STATE-INVALID', '$.app.children.faceless.geometry'],
            ['SUI-STATE-INVALID', '$.app.children.glossy.geometry']
        ]);
    });

    it('should take a group3d bone naming a mesh and a bone, and refuse one without both or with a field it does not know', () => {
        // Arrange
        const box = { kind: 'box' };

        // Act
        const found = codesAt(
            sceneDocument({
                dog: { component: 'mesh', geometry: box },
                face: { component: 'group3d', bone: { mesh: 'dog', name: 'neck' } },
                nameless: { component: 'group3d', bone: { mesh: 'dog' } },
                odd: { component: 'group3d', bone: { mesh: 'dog', name: 'neck', weight: 1 } }
            })
        );

        // Assert
        expect(found).toEqual([
            ['SUI-STATE-INVALID', '$.app.children.nameless.bone'],
            ['SUI-STATE-INVALID', '$.app.children.odd.bone']
        ]);
    });

    it('should take a mesh look naming a bone, and refuse one without a bone, with most past 180, a chain outside 1..4 or a field it does not know', () => {
        // Arrange
        const box = { kind: 'box' };

        // Act
        const found = codesAt(
            sceneDocument({
                dog: { component: 'mesh', geometry: box, look: { bone: 'head', most: 70, chain: 2 } },
                boneless: { component: 'mesh', geometry: box, look: { most: 70 } },
                round: { component: 'mesh', geometry: box, look: { bone: 'neck', most: 270 } },
                long: { component: 'mesh', geometry: box, look: { bone: 'neck', chain: 5 } },
                odd: { component: 'mesh', geometry: box, look: { bone: 'neck', at: 'camera' } }
            })
        );

        // Assert
        expect(found).toEqual([
            ['SUI-STATE-INVALID', '$.app.children.boneless.look'],
            ['SUI-STATE-INVALID', '$.app.children.round.look'],
            ['SUI-STATE-INVALID', '$.app.children.long.look'],
            ['SUI-STATE-INVALID', '$.app.children.odd.look']
        ]);
    });

    it('should take an edit mode and a pick on a mesh, and refuse a mode it does not know (mesh editor, V2)', () => {
        // Arrange
        const geometry = { kind: 'custom', vertices: [[0, 0, 0], [1, 0, 0], [0, 1, 0]], faces: [[0, 1, 2]] };

        // Act
        const found = codesAt(
            sceneDocument({
                picking: { component: 'mesh', geometry, edit: { mode: 'edge', picked: [[0, 1]] } },
                resting: { component: 'mesh', geometry, edit: { mode: 'none' } },
                carving: { component: 'mesh', geometry, edit: { mode: 'carve' } },
                listless: { component: 'mesh', geometry, edit: { mode: 'vertex', picked: 2 } }
            })
        );

        // Assert
        expect(found).toEqual([
            ['SUI-STATE-INVALID', '$.app.children.carving.edit'],
            ['SUI-STATE-INVALID', '$.app.children.listless.edit']
        ]);
    });

    it('should take an edit request and the request done, and refuse an operation it does not know or an undo, which is a scene command (mesh editor, V4)', () => {
        // Arrange
        const geometry = { kind: 'custom', vertices: [[0, 0, 0], [1, 0, 0], [0, 1, 0]], faces: [[0, 1, 2]] };

        // Act
        const found = codesAt(
            sceneDocument({
                extruding: { component: 'mesh', geometry, edit: { mode: 'face', picked: [0], done: { op: 'flip', n: 1 } }, editRequest: { op: 'extrude', amount: 0.3, n: 2 } },
                mirroring: { component: 'mesh', geometry, editRequest: { op: 'mirror', axis: 'z' } },
                undoing: { component: 'mesh', geometry, editRequest: { op: 'undo' } },
                boolean: { component: 'mesh', geometry, editRequest: { op: 'union' } },
                nameless: { component: 'mesh', geometry, editRequest: { amount: 1 } }
            })
        );

        // Assert
        expect(found).toEqual([
            ['SUI-STATE-INVALID', '$.app.children.undoing.editRequest'],
            ['SUI-STATE-INVALID', '$.app.children.boolean.editRequest'],
            ['SUI-STATE-INVALID', '$.app.children.nameless.editRequest']
        ]);
    });

    it('should take a GLB file for model.src and an image file for material.map, and refuse the other way round', () => {
        // Act
        const found = codesAt(
            sceneDocument({
                picture: { component: 'model', src: PNG },
                url: { component: 'model', src: 'chair.glb' },
                wrapped: { component: 'mesh', material: { map: GLB } },
                inline: { component: 'mesh', material: { map: 'data:image/png;base64,iVBORw0KGgo=' } }
            })
        );

        // Assert
        expect(found).toEqual([
            ['SUI-STATE-INVALID', '$.app.children.picture.src'],
            ['SUI-STATE-INVALID', '$.app.children.url.src'],
            ['SUI-STATE-INVALID', '$.app.children.wrapped.material'],
            ['SUI-STATE-INVALID', '$.app.children.inline.material']
        ]);
    });

    it('should refuse an environment and controls it does not know', () => {
        // Act
        const found = codesAt(sceneDocument({}, { environment: 'sunset', controls: 'fly' }));

        // Assert
        expect(found).toEqual([
            ['SUI-STATE-INVALID', '$.app.environment'],
            ['SUI-STATE-INVALID', '$.app.controls']
        ]);
    });

    it('should refuse a 2D shape and another component inside a scene, and in a group3d', () => {
        // Act
        const found = codesAt(
            sceneDocument({
                box: { component: 'rect', width: 1, height: 1 },
                words: { component: 'text', _text: 'Hi' },
                rig: { component: 'group3d', children: { dot: { component: 'circle', r: 1 } } }
            })
        );

        // Assert
        expect(found).toEqual([
            ['SUI-NODE-CHILD', '$.app.children.box'],
            ['SUI-NODE-CHILD', '$.app.children.words'],
            ['SUI-NODE-CHILD', '$.app.children.rig.children.dot']
        ]);
    });

    it('should refuse group3d and the other 3D nodes outside a scene, under a panel and inside a drawing', () => {
        // Act
        const outside = codesAt({ locale: 'en', app: { component: 'panel', children: ONE_OF_EACH } });
        const inDrawing = codesAt({
            locale: 'en',
            app: { component: 'drawing', children: { box: { component: 'mesh' }, rig: { component: 'group3d' } } }
        });

        // Assert
        expect(outside).toEqual(Object.keys(ONE_OF_EACH).map((key) => ['SUI-NODE-CHILD', `$.app.children.${key}`]));
        expect(inDrawing).toEqual([
            ['SUI-NODE-CHILD', '$.app.children.box'],
            ['SUI-NODE-CHILD', '$.app.children.rig']
        ]);
    });

    it('should take a repeat3d of a mesh row with $row links in a scene and in a group3d (G3.6)', () => {
        // Arrange
        const row = { component: 'mesh', geometry: { kind: 'box' }, '<-position': '$row.at', '<-material': '$row.paint', interactive: true, '<-_label': '$row.name' };

        // Act
        const result = validate({
            ...sceneDocument({ crates: { component: 'repeat3d', '<-records': '$.data.crates', row }, rig: { component: 'group3d', children: { dots: { component: 'repeat3d', records: [], row } } } }),
            data: { crates: [{ id: 'a', at: [0, 0, 0], paint: { color: '#ff0000' }, name: 'Crate A' }] }
        });

        // Assert
        expect(result.errors.map(formatError)).toEqual([]);
    });

    it('should refuse a repeat3d row that is neither a mesh nor a group3d, and a repeat3d outside a scene', () => {
        // Act
        const inScene = codesAt(sceneDocument({ lamps: { component: 'repeat3d', records: [], row: { component: 'light' } } }));
        const outside = codesAt({ locale: 'en', app: { component: 'drawing', children: { crates: { component: 'repeat3d', records: [], row: { component: 'mesh' } } } } });

        // Assert
        expect(inScene).toEqual([['SUI-NODE-CHILD', '$.app.children.lamps.row']]);
        expect(outside).toEqual([['SUI-NODE-CHILD', '$.app.children.crates']]);
    });

    it('should take a label3d in a scene and in a group3d, linked text included, and refuse a bad fontSize, colour or size (G3.6b)', () => {
        // Act
        const valid = validate({
            ...sceneDocument({ tag: { component: 'label3d', '<-_text': '$.data.price' }, rig: { component: 'group3d', children: { name: { component: 'label3d', _text: 'Lid', fontSize: 0.1 } } } }),
            data: { price: '12 EUR' }
        });
        const found = codesAt(
            sceneDocument({
                a: { component: 'label3d', _text: 'A', fontSize: -1 },
                b: { component: 'label3d', _text: 'B', color: 'not a colour' },
                c: { component: 'label3d', _text: 'C', size: 'lg' }
            })
        );

        // Assert: `size` is the shared articulation name, which a label3d does not take (its size is fontSize)
        expect(valid.errors.map(formatError)).toEqual([]);
        expect(found).toEqual([
            ['SUI-STATE-INVALID', '$.app.children.a.fontSize'],
            ['SUI-STATE-INVALID', '$.app.children.b.color'],
            ['SUI-STATE-SHARED', '$.app.children.c.size']
        ]);
    });

    it('should warn for an interactive 3D node without a _label', () => {
        // Act
        const result = validate(sceneDocument({ hotspot: { component: 'mesh', interactive: true } }));

        // Assert
        expect(result.valid).toBe(true);
        expect(result.errors.map((error) => [error.code, error.severity, error.statePath])).toEqual([['SUI-STATE-LABEL', 'warning', '$.app.children.hotspot']]);
    });

    it('should warn past 16 scenes on one page, and say nothing for 16', () => {
        // Arrange
        const scenes = (count: number): Record<string, unknown> =>
            Object.fromEntries(Array.from({ length: count }, (_, index) => [`s${index}`, { component: 'scene3d', children: { box: { component: 'mesh' } } }]));

        // Act
        const sixteen = validate({ locale: 'en', app: { component: 'panel', children: scenes(16) } });
        const seventeen = validate({ locale: 'en', app: { component: 'panel', children: scenes(17) } });

        // Assert
        expect(sixteen.errors.map(formatError)).toEqual([]);
        expect(seventeen.valid).toBe(true);
        expect(seventeen.errors.map((error) => [error.code, error.severity, error.statePath])).toEqual([['SUI-DOC-LIMIT-SCENES', 'warning', '$.app']]);
        expect(seventeen.errors[0]?.message).toContain('17 scene3d nodes');
    });
});
