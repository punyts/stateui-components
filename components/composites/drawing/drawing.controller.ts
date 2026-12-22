import { report } from '@punyts/core';
import type { ControllerContext } from '@punyts/stateui';
import { streamCompressor } from '@punyts/stateui-app';
import type { JsonValue } from '@punyts/stateui-app/core';
import { lockUnlinkedCopies } from '@punyts/stateui-2d/drawing/drag.js';
import { createDrawingRenderer, drawingIssueError, isRendererKind } from '@punyts/stateui-2d/drawing/render.js';
import type { ConnectorDrop, DrawingIssue, DrawingRenderer, RendererKind, ShapeEvent, ShapeMove } from '@punyts/stateui-2d/drawing/render.js';
import { arrangedPositions, readArrangement } from '@punyts/stateui-2d/diagram/arrange.js';
import { findTree } from '@punyts/stateui-2d/connect/endpoints.js';
import '@punyts/stateui-2d/drawing/canvasRenderer.js';
import '@punyts/stateui-2d/drawing/svgRenderer.js';
import '../shared/vectorHost.js';
import { expandRepeats, targetOf } from '@punyts/stateui-2d/drawing/rows.js';
import { readMedia } from '../shared/field/files.js';
import { isReducedMotion } from '@punyts/stateui-2d/drawing/scheduler.js';
import { locateShape, readShapeTree, shapeProperties } from '@punyts/stateui-2d/drawing/tree.js';
import type { ShapeTree } from '@punyts/stateui-2d/drawing/tree.js';
import { readViewBox, shapeBounds, treeBounds } from '@punyts/stateui-2d/drawing/geometry.js';
import { SceneLoop, drawingReader, keyName, readBody, readSceneKeys, takenKey } from '@punyts/stateui-game';
import type { PlayContact } from '@punyts/stateui-game';

/** What the drawing's commands need of its element */
interface CommandHost {
    commands?: Record<string, (value?: unknown) => void>;
}

const rendererOf = (value: unknown): RendererKind => (isRendererKind(value) ? value : 'svg');

/** The paths of the theme a mode, brand or motion switch writes; the drawing is pending until the next frame after one */
const THEME_PATHS = ['$.theme.active', '$.theme.active.$all'];

/** True when a copy of a repeat may move in a game: it has a speed, falls or has keys */
function mayMove(copy: ShapeTree): boolean {
    const body = readBody(copy.properties.body);
    if (body === undefined) return false;
    const velocity = copy.properties.velocity;
    return body.falls || Object.keys(body.control).length > 0 || (Array.isArray(velocity) && velocity.some((value) => typeof value === 'number' && value !== 0));
}

/** True when a shape of the tree (a group's children and a repeat's copies included) has `interactive: true` */
const hasInteractive = (shapes: readonly ShapeTree[]): boolean =>
    shapes.some((shape) => shape.properties.interactive === true || hasInteractive(shape.children));

/**
 * The drawing (G1.5 of the graphics epic 1). The view holds the host (`role="img"`, labelled by `_title` and described
 * by `_description` when there is one) and a surface marked with `data-renderer`. The controller reads the shape nodes
 * of `children` into the plain shape tree (`readShapeTree`: the map as the store holds it, `peek`, with only its aliases read
 * through the store) and hands it to the
 * renderer `renderer` names (`createDrawingRenderer`; the SVG renderer is `stateui-2d/src/drawing/svgRenderer.ts`), again
 * on every change at or below `children`, `paints`, `viewBox`, `fit` or `colors`, at most once per microtask. A node that is not a
 * 2D shape, a shape the renderer cannot draw and a colour that resolves to no paint are reported once each
 * (`SUI-RUN-DRAW`, `SUI-STATE-PAINT`, `SUI-STATE-TOKEN`); the other shapes draw. Each `drawRepeat` is bound to its
 * records with the row binder (`expandRepeats`, G1.5b) before the tree goes to the renderer, capped for the renderer
 * (over the cap is `SUI-RUN-CAP`, reported once), and its record paths and the store paths its template reads are
 * watched too.
 *
 * The element carries `data-render="pending"` from the moment a redraw is asked for (the first draw, a state change, a
 * resize, a theme or mode switch) until the renderer says it is on screen (`drawn()`, after the next frame), then
 * `"ready"`; `ui_screenshot` waits for it.
 *
 * Events (G1.7): the renderer hears `press` and `hover` on interactive shapes, and the controller raises each on the
 * element as a bubbling, composed `CustomEvent` with `detail: { shape, key, x, y }` (the shape's state path, its key or
 * a copy's record key, the position in drawing units). The dispatcher runs the `on` entry of the shape `detail.shape`
 * names (for a repeat copy, the row template's, with `$row` at the record). While any shape is interactive the drawing
 * is a `group` rather than an `img`, since an image hides its children from assistive technology
 *
 * Drag (G1.7b): the renderer moves a dragged shape itself and writes nothing; on release (and for each arrow key) it
 * hands the new position to `onMove`, and the controller writes one value per axis: to the shape's own `x` and `y`
 * (where a `<-x` link on the node lands, since a linked property is a store alias of its target), or for a repeat copy
 * to the record path the row binder reports (`targetOf`). A copy whose `x` or `y` is a literal has no such path: it is
 * not draggable, and the repeat is reported once (`SUI-RUN-DRAW`). The renderer raises `dragEnd` after the write
 *
 * Motion (G1.8): the renderer tweens the shapes with `transition` and asks `reducedMotion()` on every update. The
 * controller reads `--ui-motion-duration-base` from the element's computed style on mount and again after a theme
 * switch (the `motion` overlay writes `$.theme.active.motion`): a duration of 0 (`0ms`, `0s`, `0`) is reduced
 * motion, and every change jumps. The drawing stays `pending` while a tween runs (`drawn()` waits for it), so a
 * screenshot shows the shapes where they go. The renderer also plays each shape's `animate` (G1.8b) without writing to
 * the store and without holding `data-render` pending; with reduced motion the shapes rest
 *
 * Pictures (G1.9b): a `drawImage` whose `raster` holds a raster image (usually linked) is decoded with
 * `streamCompressor` and drawn from its pixels; one whose `src` is a media record is read by the resolved state path of
 * that record from the store (`readMedia`: the segments joined, with the bubbling, composed `ui-media-window` event
 * opening windows for segments held as references; an unanswered one is `offline`). The drawing stays
 * `pending` until its pictures are decoded and drawn; a picture that cannot be read or decoded is not drawn and is
 * reported once as `SUI-RUN-FILE` with the node's path, and the other shapes draw
 *
 * Play (docs/design/stateui-game-2d.md): while `play.running` is true, the shapes with a `body` move by their
 * `velocity`, the keys held on their `control` and `play.gravity` (`SceneLoop` of stateui-game with its drawing
 * reader), and the renderer gets each frame's positions; the store hears of a body's `x`, `y` and `velocity` only at a
 * contact, when it comes to rest and when the game stops. A contact raises `contact` with
 * `detail: { shape, key, with, repeat?, side }` on each body. The keys the bodies' `control` and `keys` name are taken
 * while the drawing has focus (it is focusable then), a `keys` one raising `key`. While bodies move the element has
 * `data-play="moving"`. A repeat copy that may move needs `$row` links for its `x` and `y`; one without them is not a
 * body, and the repeat is reported once (`SUI-RUN-DRAW`)
 */
export default function controller({ element, store, basePath }: ControllerContext) {
    const host = element as Element & CommandHost;
    const childrenPath = `${basePath}.children`;
    const read = (name: string): JsonValue | undefined => store.get<JsonValue | undefined>(`${basePath}.${name}`) ?? undefined;
    const watched = [
        ...['children', 'paints', 'viewBox', 'fit', 'colors', 'play'].flatMap((name) => [`${basePath}.${name}`, `${basePath}.${name}.$all`]),
        ...THEME_PATHS
    ];
    const rendererPath = `${basePath}.renderer`;
    let renderer: DrawingRenderer | undefined;
    let kind: RendererKind | undefined;
    let surface: HTMLElement | undefined;
    let observer: ResizeObserver | undefined;
    let disposed = false;
    let scheduled = false;
    let generation = 0;
    const reported = new Set<string>();
    /** The store paths the repeats read outside the drawing (records, linked template values), watched since the last draw */
    let repeatPaths: string[] = [];
    /** The repeats whose cut has been reported; one under its cap again is forgotten, so a later cut reports again */
    const cut = new Set<string>();
    /** The tree last handed to the renderer: a move's shape is found in it (a copy as the row binder made it, for `targetOf`) */
    let drawnTree: readonly ShapeTree[] = [];
    /** Reduced motion as last read from the theme; undefined until read, and again after a theme switch */
    let reduced: boolean | undefined;
    const keysPath = `${basePath}.keys`;
    const keysWatched = [keysPath, `${keysPath}.$all`];
    /** True when the controller gave the drawing box its `tabindex` for the keys it takes */
    let ownTabIndex = false;

    /** The shape at a path of the tree last drawn, and whether it is in a repeat copy */
    const shapeAt = (path: string): { shape: ShapeTree; inCopy: boolean } | undefined => {
        const chain = locateShape(drawnTree, path);
        const shape = chain?.[chain.length - 1];
        return chain === undefined || shape === undefined ? undefined : { shape, inCopy: chain.slice(0, -1).some((ancestor) => ancestor.kind === 'drawRepeat') };
    };

    /** The game loop of `play` and the shapes' `body` (docs/design/stateui-game-2d.md) */
    const loop = new SceneLoop<ShapeTree>({
        reader: drawingReader<ShapeTree>({
            measure: (path) => {
                const found = shapeAt(path);
                return found === undefined ? undefined : shapeBounds(found.shape);
            },
            viewHeight: () => readViewBox(read('viewBox'))?.height ?? treeBounds(drawnTree)?.height ?? 0
        }),
        write: (path, value) => {
            const cut = path.lastIndexOf('.');
            const found = shapeAt(path.slice(0, cut));
            if (found === undefined) return false;
            const name = path.slice(cut + 1);
            // A copy's property with no $row link has nowhere to go; its game value lives in the drawing until it stops
            const target = found.inCopy ? targetOf(found.shape, name) : `${found.shape.path}.${name}`;
            if (target === undefined) return false;
            store.set(target, value);
            return true;
        },
        contact: (contact: PlayContact) => {
            if (disposed) return;
            const detail = { shape: contact.path, key: contact.key, with: contact.with, ...(contact.repeat !== undefined && { repeat: contact.repeat }), side: contact.side };
            element.dispatchEvent(new CustomEvent('contact', { detail, bubbles: true, composed: true }));
        },
        draw: (tree) => {
            if (!disposed) renderer?.update(tree);
        },
        problem: (reason, path) => {
            const at = path === '' ? basePath : path;
            const error = drawingIssueError({ code: 'SUI-RUN-DRAW', path: at, reason });
            reportOnce(`${at}\u0000${reason}`, error.message, error.code, at);
        },
        frame: (callback) => requestAnimationFrame(callback),
        cancel: (handle) => cancelAnimationFrame(handle),
        // `data-play="moving"` while bodies move, so a check (ui_interact) can wait for the game to come to rest
        moving: (on) => {
            if (disposed) return;
            if (on) element.setAttribute('data-play', 'moving');
            else element.removeAttribute('data-play');
        }
    });

    /** The keys the drawing takes: those `keys` lists and those a body's `control` names while the game runs */
    const takenKeys = (): string[] => [...new Set([...readSceneKeys(read('keys')), ...loop.controlKeys()])];

    /** Makes the drawing box focusable and names the keys while it takes some; gives back a `tabindex` it set */
    const syncKeys = (): void => {
        const box = element.shadowRoot?.querySelector<HTMLElement>('.drawing');
        if (disposed || !box) return;
        const keys = takenKeys();
        if (keys.length > 0) {
            if (!box.hasAttribute('tabindex')) {
                box.setAttribute('tabindex', '0');
                ownTabIndex = true;
            }
            const names = keys.join(' ');
            if (box.getAttribute('aria-keyshortcuts') !== names) box.setAttribute('aria-keyshortcuts', names);
            return;
        }
        if (ownTabIndex) box.removeAttribute('tabindex');
        ownTabIndex = false;
        box.removeAttribute('aria-keyshortcuts');
    };

    /** Takes a key the drawing takes on its way down, before a shape's arrow-key nudge: holds it for the game, raises `key` for a `keys` one */
    const onKeyDown = (event: KeyboardEvent): void => {
        if (disposed) return;
        const origin = event.composedPath()[0];
        const name = takenKey(event, takenKeys(), origin instanceof HTMLButtonElement);
        if (name === undefined) return;
        event.preventDefault();
        event.stopPropagation();
        loop.keyDown(name);
        if (readSceneKeys(read('keys')).includes(name)) element.dispatchEvent(new CustomEvent('key', { detail: { key: name }, bubbles: true, composed: true }));
    };

    /** A key the game loop holds came up */
    const onKeyUp = (event: KeyboardEvent): void => {
        if (!disposed) loop.keyUp(keyName(event.key));
    };

    /** Focus left the drawing: the loop lets go of every key */
    const onFocusOut = (event: FocusEvent): void => {
        if (!disposed && !(event.relatedTarget instanceof Node && element.contains(event.relatedTarget))) loop.releaseAll();
    };

    /** True while motion is reduced: read on mount and after a theme switch, not on every update */
    const reducedMotion = (): boolean => {
        if (reduced === undefined) {
            const style = getComputedStyle(element);
            reduced = isReducedMotion((name) => style.getPropertyValue(name).trim() || undefined);
        }
        return reduced;
    };

    /** A theme switch (the `motion` overlay among them) may change reduced motion; it is read again at the next draw */
    const onTheme = (): void => {
        reduced = undefined;
    };

    const onIssue = (issue: DrawingIssue): void => {
        const error = drawingIssueError(issue);
        report.error(error.message, { code: error.code, path: error.statePath ?? basePath });
    };

    /** Makes the renderer `renderer` names, replacing one of another kind; none when that kind is not registered */
    const ensureRenderer = (): void => {
        if (surface === undefined) return;
        const wanted = rendererOf(store.get<unknown>(rendererPath));
        surface.setAttribute('data-renderer', wanted);
        if (renderer !== undefined && kind === wanted) return;
        renderer?.dispose();
        renderer = undefined;
        kind = wanted;
        try {
            renderer = createDrawingRenderer(surface, {
                renderer: wanted,
                path: basePath,
                reducedMotion,
                readProperty: read,
                onEvent: raise,
                onMove: write,
                onConnect: connect,
                onIssue,
                readFile: (path, signal) => readMedia(element, store, store.resolve(path), signal),
                compressor: streamCompressor
            });
        } catch {
            // Both kinds are registered (the imports above); a renderer that is not draws nothing
        }
    };

    /** Raises a shape's event on the element, for the dispatcher (`detail.shape` names the shape) */
    const raise = (event: ShapeEvent): void => {
        if (disposed) return;
        const detail = {
            shape: event.shape,
            key: event.key,
            x: event.x,
            y: event.y,
            ...(event.end !== undefined && { end: event.end }),
            ...(event.target !== undefined && { target: event.target }),
            ...(event.anchor !== undefined && { anchor: event.anchor })
        };
        element.dispatchEvent(new CustomEvent(event.name, { detail, bubbles: true, composed: true }));
    };

    /**
     * Writes the position a drag or an arrow key gave a shape, one write per axis: to the node's own property (a link
     * on it is an alias, so the write reaches the link's target), or for a shape of a repeat copy to its record path
     */
    const write = (move: ShapeMove): void => {
        if (disposed) return;
        const chain = locateShape(drawnTree, move.shape);
        const shape = chain?.[chain.length - 1];
        if (chain === undefined || shape === undefined) return;
        const inCopy = chain.slice(0, -1).some((ancestor) => ancestor.kind === 'drawRepeat');
        for (const axis of ['x', 'y'] as const) {
            const value = move[axis];
            if (value === undefined) continue;
            const target = inCopy ? targetOf(shape, axis) : `${shape.path}.${axis}`;
            if (target !== undefined) store.set(target, value);
        }
    };

    /** Writes one property of a shape: its own, or for a shape of a repeat copy the record path its link reaches */
    const writeProperty = (path: string, name: string, value: JsonValue): void => {
        const chain = locateShape(drawnTree, path);
        const shape = chain?.[chain.length - 1];
        if (chain === undefined || shape === undefined) return;
        const inCopy = chain.slice(0, -1).some((ancestor) => ancestor.kind === 'drawRepeat');
        const target = inCopy ? targetOf(shape, name) : `${shape.path}.${name}`;
        if (target !== undefined) store.set(target, value);
    };

    /**
     * Writes where a dragged end of a connector was dropped: `from` (or `to`) the key path of the shape and
     * `fromAnchor` its anchor, or the point and `auto`
     */
    const connect = (drop: ConnectorDrop): void => {
        if (disposed) return;
        const point = drop.point === undefined ? undefined : [Math.round(drop.point[0] * 100) / 100, Math.round(drop.point[1] * 100) / 100];
        writeProperty(drop.connector, drop.end, drop.shape ?? (point as JsonValue));
        writeProperty(drop.connector, `${drop.end}Anchor`, drop.anchor ?? 'auto');
    };

    /**
     * The `arrange` command: places the children of the group `group` names (a key path from `children`; absent for the
     * drawing's own) once, as `{ kind, direction, gap, layerGap, columns }` asks, and writes each one's `x` and `y`
     */
    const arrange = (value?: unknown): void => {
        if (disposed || typeof value !== 'object' || value === null || Array.isArray(value)) return;
        const arrangement = readArrangement(value as JsonValue);
        if (arrangement === undefined) return;
        const groupName = (value as Record<string, unknown>).group;
        const group: ShapeTree | undefined =
            typeof groupName === 'string' && groupName !== ''
                ? findTree(drawnTree, groupName)
                : { kind: 'drawGroup', key: '', path: childrenPath, properties: {}, children: drawnTree };
        if (group === undefined || group.kind !== 'drawGroup') return;
        for (const [path, position] of arrangedPositions(drawnTree, group, arrangement)) {
            writeProperty(path, 'x', position.x);
            writeProperty(path, 'y', position.y);
        }
    };
    host.commands = { arrange };

    /** The role of the drawing: `group` while a shape is interactive, so the shapes are reached as buttons, else `img` */
    const syncRole = (shapes: readonly ShapeTree[]): void => {
        const box = element.shadowRoot?.querySelector('.drawing');
        const role = hasInteractive(shapes) || takenKeys().length > 0 ? 'group' : 'img';
        if (box && box.getAttribute('role') !== role) box.setAttribute('role', role);
    };

    /** Reports once a key not reported before */
    const reportOnce = (key: string, message: string, code: string, path: string): void => {
        if (reported.has(key)) return;
        reported.add(key);
        report.error(message, { code, path });
    };

    /**
     * Binds each `drawRepeat` (G1.5b, `expandRepeats`: the raw template at `<repeat>.row`, the records, capped for the
     * renderer), reports a cut once as `SUI-RUN-CAP` and a template node or link it leaves out once, and watches the
     * record paths and the store paths each binding lists, so a record change redraws
     */
    const bindRepeats = (shapes: readonly ShapeTree[]): readonly ShapeTree[] => {
        const { shapes: expanded, repeats } = expandRepeats(shapes, {
            renderer: kind ?? 'svg',
            read: (path) => store.get<JsonValue | undefined>(path) ?? undefined,
            resolve: (path) => store.resolve(path),
            properties: shapeProperties
        });
        const paths = new Set<string>();
        const stillCut = new Set<string>();
        for (const { path, binding } of repeats) {
            for (const watch of [binding.recordsPath, ...binding.watch]) paths.add(watch).add(`${watch}.$all`);
            for (const node of binding.unknown) {
                const what = node.component === '' ? 'it is not a node' : `component "${node.component}" is not a 2D shape`;
                const issue = { code: 'SUI-RUN-DRAW', path: node.path, reason: `${what}, so it is not drawn` } as const;
                const error = drawingIssueError(issue);
                reportOnce(`${node.path}\u0000${node.component}`, error.message, error.code, node.path);
            }
            for (const error of binding.errors) reportOnce(`${error.code}\u0000${error.message}`, error.message, error.code, error.statePath ?? path);
            if (binding.cut === undefined) continue;
            stillCut.add(path);
            if (cut.has(path)) continue;
            cut.add(path);
            report.error(binding.cut.error.message, { code: binding.cut.code, path });
        }
        for (const path of cut) if (!stillCut.has(path)) cut.delete(path);
        const next = [...paths];
        const added = next.filter((path) => !repeatPaths.includes(path));
        const removed = repeatPaths.filter((path) => !paths.has(path));
        if (removed.length > 0) store.off(removed, request);
        if (added.length > 0) store.on(added, request);
        repeatPaths = next;
        return expanded;
    };

    /**
     * Makes the draggable shapes of repeat copies that have no record path for an axis not draggable, and reports each
     * such repeat once (`SUI-RUN-DRAW`): a copy is not a node, so its literal `x` or `y` has nowhere to be written
     */
    const lockCopies = (shapes: readonly ShapeTree[]): readonly ShapeTree[] => {
        const { shapes: locked, unlinked } = lockUnlinkedCopies(shapes);
        for (const { path, axis } of unlinked) {
            const reason = `the copies' "${axis}" is not linked to a field of their record ($row), so a copy cannot be dragged`;
            const error = drawingIssueError({ code: 'SUI-RUN-DRAW', path, reason });
            reportOnce(`${path}\u0000drag`, error.message, error.code, path);
        }
        return locked;
    };

    /**
     * Leaves out of the game the repeat copies that may move but have no record path for `x` or `y` (a literal
     * position, or none), reporting each such repeat once (`SUI-RUN-DRAW`): they would move and never keep where they went
     */
    const unstick = (shapes: readonly ShapeTree[]): readonly ShapeTree[] =>
        shapes.map((shape) => {
            if (shape.kind === 'drawRepeat') {
                let changed = false;
                const copies = shape.children.map((copy) => {
                    if (!mayMove(copy) || (targetOf(copy, 'x') !== undefined && targetOf(copy, 'y') !== undefined)) return copy;
                    changed = true;
                    const { body: _body, ...properties } = copy.properties;
                    return { ...copy, properties };
                });
                if (changed) {
                    const error = drawingIssueError({ code: 'SUI-RUN-DRAW', path: shape.path, reason: 'the copies move in the game but their "x" and "y" are not linked to fields of their record ($row), so they are not bodies' });
                    reportOnce(`${shape.path}\u0000play`, error.message, error.code, shape.path);
                }
                return changed ? { ...shape, children: copies } : shape;
            }
            if (shape.kind !== 'drawGroup') return shape;
            const children = unstick(shape.children);
            return children.every((child, index) => child === shape.children[index]) ? shape : { ...shape, children };
        });

    const draw = (): void => {
        scheduled = false;
        if (disposed) return;
        const at = generation;
        ensureRenderer();
        // With no renderer the drawing is ready after the next frame; a renderer says itself (one frame for all canvases)
        let shown: Promise<void> | undefined;
        if (renderer !== undefined) {
            // The map as the store holds it, with its aliases read through the store, unless the map itself lies under a link
            const stored = store.resolve(childrenPath) === childrenPath;
            const read = (path: string): JsonValue | undefined => store.get<JsonValue | undefined>(path) ?? undefined;
            const { shapes, unknown } = stored
                ? readShapeTree(store.peek<JsonValue | undefined>(childrenPath), childrenPath, { read, properties: shapeProperties, aliases: store.aliases(childrenPath) })
                : readShapeTree(store.get<JsonValue | undefined>(childrenPath), childrenPath, { read, properties: shapeProperties });
            for (const node of unknown) {
                const key = `${node.path}\u0000${node.component}`;
                if (reported.has(key)) continue;
                reported.add(key);
                const what = node.component === '' ? 'it is not a node' : `component "${node.component}" is not a 2D shape`;
                onIssue({ code: 'SUI-RUN-DRAW', path: node.path, reason: `${what}, so it is not drawn` });
            }
            const tree = lockCopies(bindRepeats(shapes));
            drawnTree = tree;
            renderer.update(loop.sync(unstick(tree), store.get<JsonValue | undefined>(`${basePath}.play`) ?? undefined));
            syncRole(tree);
            syncKeys();
            shown = renderer.drawn();
        }
        shown ??= new Promise((resolve) => requestAnimationFrame(() => resolve()));
        void shown.then(() => {
            if (!disposed && at === generation) element.setAttribute('data-render', 'ready');
        });
    };

    /** Marks the drawing pending and draws it in the next microtask; several requests in one task draw once */
    const request = (): void => {
        if (disposed) return;
        generation += 1;
        element.setAttribute('data-render', 'pending');
        if (scheduled) return;
        scheduled = true;
        queueMicrotask(draw);
    };

    element.setAttribute('data-render', 'pending');
    store.on(keysWatched, syncKeys);
    element.addEventListener('keydown', onKeyDown, true);
    element.addEventListener('keyup', onKeyUp, true);
    element.addEventListener('focusout', onFocusOut);
    store.on(THEME_PATHS, onTheme);
    store.on(watched, request);
    store.on(rendererPath, request);

    //the view is drawn once the controller has returned, so the renderer and the observer start in a later microtask
    const start = (attempts: number): void => {
        if (disposed) return;
        const found = element.shadowRoot?.querySelector<HTMLElement>('.surface') ?? undefined;
        if (found === undefined) {
            if (attempts > 0) queueMicrotask(() => start(attempts - 1));
            return;
        }
        surface = found;
        observer = new ResizeObserver(request);
        observer.observe(found);
        request();
    };
    queueMicrotask(() => start(8));

    return {
        dispose: () => {
            disposed = true;
            loop.dispose();
            element.removeEventListener('keydown', onKeyDown, true);
            element.removeEventListener('keyup', onKeyUp, true);
            element.removeEventListener('focusout', onFocusOut);
            store.off(keysWatched, syncKeys);
            observer?.disconnect();
            store.off(THEME_PATHS, onTheme);
            store.off(watched, request);
            store.off(rendererPath, request);
            if (repeatPaths.length > 0) store.off(repeatPaths, request);
            repeatPaths = [];
            renderer?.dispose();
            renderer = undefined;
            drawnTree = [];
            delete host.commands;
        }
    };
}
