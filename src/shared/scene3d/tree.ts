import { isMediaRecord } from '../field/files.js';
import type { JsonObject, JsonValue } from '@punyts/stateui-app/core';
import { mediaIdentity } from '@punyts/stateui-app/core';

/**
 * The plain 3D node tree the renderer of `@punyts/stateui-3d` draws, and its API, declared here by structure: the
 * component library must not depend on that package at runtime (it is loaded as a second script, the runtime chunk),
 * and a type import would make its declarations a dependency of this package's published types. These types mirror
 * `src/tree.ts` and `src/scene3d.ts` of `@punyts/stateui-3d`; the browser test with the real chunk
 * (`test/composites/scene3d-chunk.browser.test.ts`) checks that they still fit.
 */

/** The 3D node components the renderer draws, by component name (`label3d` with G3.6b) */
export const NODE3D_KINDS = ['camera', 'light', 'mesh', 'model', 'group3d', 'repeat3d', 'label3d'] as const;

export type Node3dKind = (typeof NODE3D_KINDS)[number];

/** True for the name of a 3D node component the renderer draws */
export const isNode3dKind = (name: unknown): name is Node3dKind => typeof name === 'string' && (NODE3D_KINDS as readonly string[]).includes(name);

/** One node of a 3D scene, as the renderer takes it (`Scene3dTree` of `@punyts/stateui-3d`) */
export interface Scene3dTree {
    readonly kind: Node3dKind;
    /** The key of the node in its parent's `children` map */
    readonly key: string;
    /** The state path of the node; it is also its id for `boundsOf` and `elementOf` of the scene */
    readonly path: string;
    /** The resolved properties of the node, links followed; the reserved keys and the node slots are not among them */
    readonly properties: Readonly<Record<string, JsonValue>>;
    /**
     * The nodes of a `group3d`'s `children`, in the order of the map. For a `repeat3d`, its copies (`mesh` trees at
     * `<repeat>.rows.<recordKey>`, keyed by record key) once the feeder has bound them (`expandRepeats3d` of
     * `repeat.ts`; `readScene3dTree` leaves them empty), drawn as one instanced mesh. Empty for every other kind
     */
    readonly children: readonly Scene3dTree[];
    /** The row template of a `repeat3d` (the renderer draws the copies in `children`; the reader leaves it unset) */
    readonly row?: Scene3dTree;
}

/** The scene's own properties the renderer takes (`Scene3dSettings` of `@punyts/stateui-3d`) */
export interface Scene3dSettings {
    readonly background?: JsonValue;
    /** A picture behind the scene, as a chunk file (`asChunkFile`) */
    readonly backgroundImage?: JsonValue;
    readonly ambient?: JsonValue;
    readonly environment?: JsonValue;
    readonly fog?: JsonValue;
    /** `none`, `orbit` or `pan` (G3.8b) */
    readonly controls?: JsonValue;
    /** The colour of a `label3d` with no `color` (G3.6b): the controller passes the `color.text.base` token */
    readonly labelColor?: JsonValue;
}

/**
 * What a scene hands its feeder when an orbit or pan gesture that moved the camera ends (`CameraMove` of
 * `@punyts/stateui-3d`, G3.8b): the active camera node's path and its new `position` and `target`, in its parent's space
 */
export interface CameraMove {
    readonly path: string;
    readonly position: readonly [number, number, number];
    readonly target: readonly [number, number, number];
}

/** Resolves a colour value (a literal or a token reference) to a CSS colour, or undefined (`ColorResolver`) */
export type ColorResolver = (value: JsonValue) => string | undefined;

/**
 * What a scene tells by itself (`Scene3dStatus` of `@punyts/stateui-3d`): `pending` for a frame it asked for (a resize,
 * a restored context), `lost` for a lost WebGL context, `failed` when it was not restored within 5 s
 */
export type Scene3dStatus = 'pending' | 'lost' | 'failed';

/**
 * Something a node of a scene cannot draw (`Scene3dIssue` of `@punyts/stateui-3d`, G3.7b): `file` when a `model`'s file
 * cannot be had (`no_file` for an empty `src`, else the read's code), reported as `SUI-RUN-FILE`; `model` when its bytes
 * cannot be drawn (`not_glb`, `draco`, `meshopt`, `ktx2`, `external_uri`, `invalid_glb`, with what in the file it is
 * about), reported as `SUI-RUN-3D`. A `mesh`'s `material.map` (G3.7c) is a `file` issue too (the read's code,
 * `not_an_image` or `unsupported_type`), with `node` `mesh`, or `repeat3d` at the repeat's path. `geometry` when a
 * `custom` geometry has a face that cannot be drawn (`bad_face: <index>`) or a `material.map` (`no_uvs`), reported as
 * `SUI-RUN-3D`
 */
export interface Scene3dIssue {
    readonly kind: 'file' | 'model' | 'geometry';
    readonly path: string;
    readonly reason: string;
    /** The kind of node it is about; unset for a `model` */
    readonly node?: string;
}

/** What a scene is made with (`Scene3dOptions` of `@punyts/stateui-3d`) */
export interface Scene3dOptions {
    readonly reducedMotion?: boolean;
    readonly resolveColor?: ColorResolver;
    readonly onStatus?: (status: Scene3dStatus) => void;
    /** Told the camera once when an orbit or pan gesture ends (G3.8b) */
    readonly onCamera?: (move: CameraMove) => void;
    /** The element that is focusable with controls and whose keys move the camera (G3.8b); default the host */
    readonly keyTarget?: Element;
    /** Reads a stored file's bytes by its id (`<path>#<source>` of a `model`'s `src` or a `mesh`'s `material.map`, `recordPathOf`); rejects with an object whose `code` names the failure */
    readonly readFile?: (id: string, signal: AbortSignal) => Promise<ArrayBuffer>;
    readonly onIssue?: (issue: Scene3dIssue) => void;
    /** Reads a theme token (`--ui-motion-duration-slow`) for `transition` (G3.9); default the host's computed style */
    readonly readToken?: (name: string) => string | undefined;
    /** Told a `press`, a `hover` or a `dragEnd` of an interactive node (G3.8, docs/design/stateui-3d-drag.md) */
    readonly onEvent?: (event: Scene3dEvent) => void;
    /**
     * Told a dragged node's new `position` once when a drag ends, or for an arrow key on its proxy, or the `position`,
     * `rotation` or `scale` a gizmo's handle changed (docs/design/stateui-3d-gizmo.md); without it no node is dragged and
     * no gizmo is shown
     */
    readonly onMove?: (move: NodeMove) => void;
    /** Told a mesh's new `edit.picked` once per press that changes it (docs/design/stateui-mesh-editor.md); without it no mesh is in edit mode */
    readonly onPick?: (pick: MeshPick) => void;
    /** Told a mesh's new `geometry` once when a gizmo that moved its pick is let go (docs/design/stateui-mesh-editor.md, V3) */
    readonly onGeometry?: (change: MeshGeometry) => void;
    /** Told a stroke of the sculpt brush on a mesh in `sculpt` mode once when it ends (docs/design/stateui-mesh-editor.md, V7) */
    readonly onSculpt?: (stroke: MeshStroke) => void;
    /** Reads the font family of a `label3d` (G3.6b); default the host's computed `font-family` (the page font) */
    readonly readFont?: () => string | undefined;
}

/**
/** A mesh's new pick (`MeshPick` of `@punyts/stateui-3d`): the vertex or face indices, or the edges as `[a, b]`, of its `edit.mode` */
export interface MeshPick {
    readonly path: string;
    readonly picked: readonly (number | readonly [number, number])[];
}

/** A stroke of the sculpt brush (`MeshStroke` of `@punyts/stateui-3d`): one point for each dab, in the mesh's own space */
export interface MeshStroke {
    readonly path: string;
    readonly points: readonly (readonly [number, number, number])[];
}

/** A mesh's new `geometry` with its moved vertices (`MeshGeometry` of `@punyts/stateui-3d`) */
export interface MeshGeometry {
    readonly path: string;
    readonly geometry: JsonValue;
}

/** A node's new `position` (its parent's space), `rotation` (degrees) or `scale`, by its state path (`NodeMove` of `@punyts/stateui-3d`) */
export interface NodeMove {
    readonly path: string;
    readonly property: 'position' | 'rotation' | 'scale';
    readonly value: readonly [number, number, number];
}

/**
 * A `press`, a `hover` or a `dragEnd` of an interactive node (`Scene3dEvent` of `@punyts/stateui-3d`, G3.8): the node's state path
 * (`<repeat>.rows.<recordKey>` for a `repeat3d` copy), its key (a copy's record key) and the point in world space (where
 * the ray hit it, or the centre of its bounds for a press through its proxy)
 */
export interface Scene3dEvent {
    readonly name: 'press' | 'hover' | 'dragEnd';
    readonly shape: string;
    readonly key: string;
    readonly point: readonly [number, number, number];
}

/** A drawn scene (`Scene3d` of `@punyts/stateui-3d`) */
export interface Scene3d {
    update(tree: readonly Scene3dTree[], settings?: Scene3dSettings): void;
    /** The interactive node at a point; for an instance of a `repeat3d`, its copy (`key` the record key, G3.6) */
    hit(x: number, y: number): Scene3dTree | undefined;
    boundsOf(path: string): { readonly min: readonly [number, number, number]; readonly max: readonly [number, number, number] } | undefined;
    /** The proxy button of an interactive node that is drawn (G3.8) */
    elementOf(path: string): Element | undefined;
    /** Resolves every colour again and draws (a theme or mode change) */
    restyle(): void;
    setReducedMotion(reduced: boolean): void;
    readonly reducedMotion: boolean;
    drawn(): Promise<void>;
    /** A binary glTF 2.0 file of what the scene draws now: its meshes and repeat instances with world matrices and plain materials */
    exportGlb(): ArrayBuffer;
    /** What the scene holds now; this package reads only the meshes in edit mode (docs/design/stateui-mesh-editor.md) */
    info(): { readonly editing: number };
    dispose(): void;
}

/** Makes a scene in a host element; throws a `Scene3dError` (`name` `Scene3dError`, `code` `no_webgl`) without WebGL */
export type CreateScene3d = (host: Element, options?: Scene3dOptions) => Scene3d;

/** True for the error `createScene3d` throws when it cannot draw, made in the chunk's realm, so known by its name */
export function isScene3dError(value: unknown): value is Error & { readonly code: string } {
    const error = value as { name?: unknown; code?: unknown } | null;
    return typeof error === 'object' && error !== null && error.name === 'Scene3dError' && typeof error.code === 'string';
}

/** A node of a scene whose component is not a 3D node the renderer draws; it is left out with everything below it */
export interface UnknownNode3d {
    readonly path: string;
    /** The component the node names, or an empty string when the value is not a node */
    readonly component: string;
}

/** What `readScene3dTree` gives: the nodes in the order of the tree and the nodes it left out */
export interface Scene3dTreeResult {
    readonly nodes: readonly Scene3dTree[];
    readonly unknown: readonly UnknownNode3d[];
}

export interface ReadScene3dTreeOptions {
    /**
     * Reads one property by its state path, links followed (the store's `get`). A linked property's value lives at its
     * target, so the `scene3d` component passes this; without it, or when it gives undefined, the node object's value is used
     */
    read?(statePath: string): JsonValue | undefined;
    /**
     * Resolves a state path through its links (the store's `resolve`), for the path of a media record. Without it the
     * node's own path is used
     */
    resolve?(statePath: string): string;
}

/**
 * The file a 3D node hands the chunk for a media record (docs/design/statenet-media.md): the chunk reads a file by an
 * `id`, so the id is the resolved state path of the record and its identity, `<path>#<identity>` (`mediaIdentity`),
 * which changes when the record does. `recordPathOf` gives the path back. A value that is not a media record is left as it is
 */
export function asChunkFile(value: JsonValue | undefined, path: string): JsonValue | undefined {
    if (!isMediaRecord(value)) return value;
    return { id: `${path}#${mediaIdentity(value)}`, type: value.type, size: value.size, ...(value.name === undefined ? {} : { name: value.name }) };
}

/** The state path of the record a chunk file id names (`<path>#<identity>`, `asChunkFile`) */
export function recordPathOf(id: string): string {
    const at = id.lastIndexOf('#');
    return at < 0 ? id : id.slice(0, at);
}

/** The properties of the shared 3D partials (`transform3d`, `interaction3d`, `motion3d`) every 3D node merges in, and the shared `hidden` */
const SHARED_PROPERTIES = ['position', 'rotation', 'scale', 'visible', 'interactive', '_label', 'transition', 'animate', 'layers', 'hidden', 'draggable', 'bounds', 'step', 'snap', 'gizmo', 'velocity', 'body'] as const;

/**
 * The properties each 3D node declares (its own and the partials'), `children` left out. A test compares it with the
 * built catalog, so it follows the `state.json` files. A link the mount applied is a store alias the node object no
 * longer shows, so the reader reads each of these through the store
 */
export const NODE3D_PROPERTIES: Readonly<Record<Node3dKind, readonly string[]>> = (() => {
    const own: Record<Node3dKind, readonly string[]> = {
        camera: ['kind', 'target', 'fov', 'active'],
        light: ['kind', 'color', 'intensity', 'target', 'shadows'],
        mesh: ['geometry', 'material', 'castShadow', 'receiveShadow', 'edit', 'editRequest', 'skin', 'pose', 'springs', 'look'],
        model: ['src', 'textures', 'animation', 'moveAnimation', 'jumpAnimation', 'duckAnimation', 'duckMoveAnimation', 'playing'],
        group3d: ['bone'],
        repeat3d: ['records'],
        label3d: ['_text', 'color', 'fontSize']
    };
    const all = {} as Record<Node3dKind, readonly string[]>;
    for (const kind of NODE3D_KINDS) all[kind] = Object.freeze([...new Set([...SHARED_PROPERTIES, ...own[kind]])]);
    return Object.freeze(all);
})();

/**
 * The keys of a node the reader leaves out of its properties beside the reserved ones: a `repeat3d`'s `row` template
 * and its `records` (bound by `expandRepeats3d`, which watches them; copying every record into the tree on each
 * draw would cost as much as the copies)
 */
const NODE_SLOTS: Readonly<Partial<Record<Node3dKind, readonly string[]>>> = { repeat3d: ['row', 'records'] };

/** The keys of a node that are not properties (`RESERVED_KEYS` of `@punyts/stateui-app/core`) */
const RESERVED = new Set(['component', 'children', 'layout', 'placement', 'theme', 'on']);
const LINK_PREFIX = '<-';

const isObject = (value: unknown): value is JsonObject => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * A copy of a value read from the store: the store may change an array or object it holds in place on a later write,
 * and the renderer compares the tree it was given with the next one, so the tree must not share them
 */
const copy = (value: JsonValue): JsonValue => (typeof value === 'object' && value !== null ? (JSON.parse(JSON.stringify(value)) as JsonValue) : value);

class TreeReader {
    readonly unknown: UnknownNode3d[] = [];

    constructor(private readonly options: ReadScene3dTreeOptions) {}

/**
     * A model asset's `textures` as the chunk takes them: each GLB image name with the chunk file of the texture record
     * its state path names (`$.runtime.assets.<texture>.file`), read through the store. A name whose path holds no
     * media record is left out, so the model draws without that image
     */
    textureFiles(textures: JsonValue): JsonObject {
        const files: JsonObject = {};
        if (!isObject(textures)) return files;
        for (const [name, at] of Object.entries(textures)) {
            if (typeof at !== 'string' || !at.startsWith('$.')) continue;
            const record = this.options.read?.(at);
            if (isMediaRecord(record)) files[name] = asChunkFile(record, this.options.resolve?.(at) ?? at) as JsonValue;
        }
        return files;
    }

    readChildren(map: JsonValue | undefined, path: string): Scene3dTree[] {
        if (!isObject(map)) return [];
        const nodes: Scene3dTree[] = [];
        for (const [key, value] of Object.entries(map)) {
            const node = this.readNode(value, key, `${path}.${key}`);
            if (node !== undefined) nodes.push(node);
        }
        return nodes;
    }

    readNode(value: JsonValue | undefined, key: string, path: string): Scene3dTree | undefined {
        if (value === undefined || value === null) return undefined;
        const component = isObject(value) && typeof value.component === 'string' ? value.component : '';
        if (!isObject(value) || !isNode3dKind(component)) {
            this.unknown.push({ path, component });
            return undefined;
        }
        const properties: Record<string, JsonValue> = {};
        const slots = NODE_SLOTS[component] ?? [];
        for (const [name, raw] of Object.entries(value)) {
            if (RESERVED.has(name) || name.startsWith(LINK_PREFIX) || slots.includes(name)) continue;
            const read = this.options.read?.(`${path}.${name}`);
            properties[name] = copy(read === undefined ? raw : read);
        }
        // A linked property the node object lacks, in its `<-name` form or no form at all once the mount applied it
        const linked = Object.keys(value)
            .filter((name) => name.startsWith(LINK_PREFIX))
            .map((name) => name.slice(LINK_PREFIX.length));
        for (const property of new Set([...linked, ...NODE3D_PROPERTIES[component]])) {
            if (Object.hasOwn(properties, property) || RESERVED.has(property) || slots.includes(property) || this.options.read === undefined) continue;
            const read = this.options.read(`${path}.${property}`);
            if (read !== undefined) properties[property] = copy(read);
        }
        const resolve = (statePath: string): string => this.options.resolve?.(statePath) ?? statePath;
        if (component === 'model' && properties.src !== undefined) properties.src = asChunkFile(properties.src, resolve(`${path}.src`)) as JsonValue;
        if (component === 'model' && properties.textures !== undefined) properties.textures = this.textureFiles(properties.textures);
        const material = properties.material;
        // A mesh's map and bump map (V7) are files of the store, read by their chunk file ids
        if (component === 'mesh' && isObject(material) && (material.map !== undefined || material.bumpMap !== undefined)) {
            properties.material = {
                ...material,
                ...(material.map !== undefined && { map: asChunkFile(material.map, resolve(`${path}.material.map`)) as JsonValue }),
                ...(material.bumpMap !== undefined && { bumpMap: asChunkFile(material.bumpMap, resolve(`${path}.material.bumpMap`)) as JsonValue })
            };
        }
        return {
            kind: component,
            key,
            path,
            properties,
            children: component === 'group3d' ? this.readChildren(value.children, `${path}.children`) : []
        };
    }
}

/**
 * Reads the `children` map of a `scene3d` (`children` is the map's value as the store holds it, `path` its state path)
 * into the plain 3D node tree. A node whose component is not a 3D node the renderer draws is left out with its subtree
 * and listed in `unknown`, for the caller to report; an empty or null entry is skipped. Pure: it writes nothing
 */
export function readScene3dTree(children: JsonValue | undefined, path: string, options: ReadScene3dTreeOptions = {}): Scene3dTreeResult {
    const reader = new TreeReader(options);
    const nodes = reader.readChildren(children, path);
    return { nodes, unknown: reader.unknown };
}
