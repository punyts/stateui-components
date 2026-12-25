import { report } from '@punyts/core';
import type { ControllerContext } from '@punyts/stateui';
import { storeLibrary } from '@punyts/stateui-app/core';
import { layoutPaths, screenInfoOf, screenLayout } from '@punyts/stateui-app/document';
import type { ComponentShapes } from '@punyts/stateui-app/document';
import { boxRecord, markedOf } from '../shared/embed/marks.js';
import { dropAsked, dropsOf } from '../shared/embed/drops.js';
import { bindingsOf, outputPath, sameJson } from '../shared/embed/bindings.js';
import type { EmbedBinding } from '../shared/embed/bindings.js';
import type { MeasuredNode } from '../shared/embed/marks.js';
import { XRAY_KINDS, xrayView } from '../shared/embed/xray.js';
import type { XrayKind } from '../shared/embed/xray.js';

/** The event that asks the page's app host for an app (the `mountApp` of `@punyts/stateui-app` answers it) */
const APP_OPEN_EVENT = 'ui-app-open';

/** The event an app's elements raise to move its route (`NAVIGATE_EVENT` of `@punyts/stateui-app`) */
const NAVIGATE_EVENT = 'sui-navigate';

/** The events of the app inside that stop at its holder: they belong to that app, never to the page around it */
const BOUNDARY_EVENTS = [NAVIGATE_EVENT, APP_OPEN_EVENT];

/** Stops an event of the app inside at the holder */
const stopAtBoundary = (event: Event): void => {
    event.stopPropagation();
};

/** The category of the embedded apps' reports: an app asked for, mounted, refused, moved and unmounted */
const CATEGORY = 'stateui-components.embed';

/** An app mounted inside this component, as the answer to `ui-app-open` gives it */
interface EmbeddedApp {
    navigate(screen: string): string | undefined;
    document?(changed: (document: unknown) => void): () => void;
    measure?(paths: readonly string[], report: (nodes: readonly MeasuredNode[]) => void): () => void;
    write?(writes: readonly { readonly path: string; readonly value: unknown }[]): void;
    readonly state?: {
        get(path: string): unknown;
        follow(root: string, changed: (path: string, value: unknown) => void): () => void;
    };
    dispose(): void;
}

/** What a node of the app inside that carries an `@id` raised (`RaisedReport` of `@punyts/stateui-app`) */
interface RaisedReport {
    readonly id: string;
    readonly event: string;
    readonly value?: unknown;
    readonly row?: unknown;
}

/** The detail of `ui-app-open`, in the shape `@punyts/stateui-app` reads it */
interface AppOpenRequest {
    readonly app: string;
    readonly screen?: string;
    readonly live: boolean;
    readonly element: Element;
    readonly onRaised: (report: RaisedReport) => void;
    readonly onNavigate: (screen: string) => void;
    readonly respond: (result: Promise<EmbeddedApp>) => void;
}

/** One ask for an app: what was asked, and the app once it has come */
interface Opening {
    readonly key: string;
    /** The app's name and whether it is live, for the reports */
    readonly name: string;
    readonly live: boolean;
    /** When the ask went out (`performance.now()`), for the time the mount took */
    readonly asked: number;
    screen: string;
    app?: EmbeddedApp;
    /** Stops following the app's document and measuring its nodes */
    stops: (() => void)[];
    /** The paths it measures now, as JSON, so an unchanged list is not asked for again */
    measured: string;
}

/**
 * Shows another app inside the node. While `active` holds and `app` names one, it asks the page's app host for it by
 * name with the bubbling, composed `ui-app-open` event and mounts the answer in its frame, at `width` by `height`, or with `fill` at the size its node is given; the
 * host attribute `mounted` is set while one shows. Without a host, while the host refuses, or while not active, the
 * frame shows `_label`. A change of `app` or `live` mounts again, and a change of `appScreen` moves the app there.
 *
 * A preview (`live` false) is inert: it takes no input, and a press or Enter on it raises `press`, a right press or the
 * context-menu key `menu`, both with `{ app, screen }`. A live app takes its own input: its frame is marked
 * `data-own-gestures="all"`, so a `viewport` around it neither pans on a drag nor scrolls on a wheel over it. The app inside raises
 * `navigated` with `{ screen }` when it moves to another screen itself, and `raised` with `{ id, event, value?, row? }`
 * for each event of one of its nodes that carries an `@id`. Its state is its own: nothing of it is in this app's store but
 * what the host shares: `document`, the app's assembled document, and `boxes`, the boxes of the nodes `measure` names,
 * in the app's own pixels. `marks` names measured nodes to point out (records with a `path` and fields of their own):
 * `marked` holds each with its node's box, and `markedLayout` the gaps and grid cells of those with `layout: true`. `overlay` is a node laid over the app at its own size and scale, for what is drawn on its nodes.
 *
 * `inputs` and `outputs` bind data of the app inside to data of this app, each an object of a path inside
 * (`$.work.theme.app`) to a path here (`$.data.app.id`), each below `$.data` or `$.work` (its logic's working values). An input's value here is written into the
 * app inside when it mounts and whenever it changes, as a change its logic hears; an output's value inside is written
 * here whenever the app inside changes it, where the host lets it be followed. A value already there is not written
 * again, so a path bound both ways settles
 */
export default function controller({ element, store, basePath }: ControllerContext) {
    const read = (name: string): unknown => store.get<unknown>(`${basePath}.${name}`);
    const text = (name: string): string => {
        const value = read(name);
        return typeof value === 'string' ? value : '';
    };
    const live = (): boolean => read('live') === true;
    const raise = (name: string, detail: unknown): void => {
        element.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
    };
    /** The shapes of the library this app was mounted with, by component, for reading the app inside's layout */
    let shapes: ComponentShapes | undefined;
    const shapesOf = (): ComponentShapes => {
        if (shapes === undefined) {
            const library = storeLibrary(store) ?? {};
            shapes = Object.fromEntries(Object.entries(library).flatMap(([name, entry]) => (entry.tier === 'composed' ? [] : [[name, entry.shape]])));
        }
        return shapes;
    };
    const target = (): { app: string; screen: string } => ({ app: text('app'), screen: text('appScreen') });

    let opening: Opening | undefined;
    let disposed = false;
    let scheduled = false;
    /** The holders that stop the app inside's navigation and app requests at the boundary */
    const bounded = new Set<HTMLElement>();

    /** The node paths to measure, from `measure`: those it lists, or with `screen` every node of the screen shown */
    const measurePaths = (current: Opening): string[] => {
        const value = read('measure');
        if (value === 'screen') {
            const layout = current.screen === '' ? undefined : screenLayout(read('document'), current.screen, shapesOf());
            return layout === undefined ? [] : layoutPaths(layout);
        }
        return Array.isArray(value) ? value.filter((path): path is string => typeof path === 'string') : [];
    };

    /** The nodes last measured, for the marks */
    let measuredNodes: readonly MeasuredNode[] = [];
    /** Lays the marks over the nodes last measured into `marked` and `markedLayout` */
    const remark = (): void => {
        const { marked, markedLayout } = markedOf(measuredNodes, read('marks'));
        store.set(`${basePath}.marked`, marked as never);
        store.set(`${basePath}.markedLayout`, markedLayout as never);
        redrop();
    };

    /** Reads the drop zones of what `drop` asks for over the nodes last measured, and the one `dropAt` names */
    const redrop = (): void => {
        const asked = dropAsked(read('drop'));
        const screen = opening?.screen ?? '';
        const info = asked?.kind === 'records' && screen !== '' ? screenInfoOf(read('document') as Record<string, unknown>, screen, shapesOf()) : undefined;
        const drops = dropsOf(measuredNodes, read('drop'), info?.records ?? [], read('dropAt'));
        for (const [name, value] of Object.entries(drops)) store.set(`${basePath}.${name}`, value as never);
    };

    /** Measures the nodes `measure` names in the app that shows, keeping their records in `boxes` */
    const remeasure = (current: Opening): void => {
        const paths = measurePaths(current);
        const key = JSON.stringify(paths);
        if (current.app?.measure === undefined || key === current.measured) return;
        current.measured = key;
        current.app.measure(paths, (nodes) => {
            if (opening !== current) return;
            measuredNodes = nodes;
            store.set(`${basePath}.boxes`, nodes.map(boxRecord) as never);
            remark();
        });
        if (paths.length === 0) {
            measuredNodes = [];
            store.set(`${basePath}.boxes`, [] as never);
            remark();
        }
    };

    /** Reads the x-ray of the screen shown in the layer `xray` names into `xrayView`; empty with none */
    const rexray = (): void => {
        const kind = text('xray') as XrayKind;
        const screen = opening?.screen ?? '';
        const info = XRAY_KINDS.includes(kind) && screen !== '' ? screenInfoOf(read('document') as Record<string, unknown>, screen, shapesOf()) : undefined;
        store.set(`${basePath}.xrayView`, (info === undefined ? {} : { x0: xrayView(info, kind, text('focus')) }) as never);
    };

    /** The bindings of `inputs` and `outputs` */
    const inputs = (): EmbedBinding[] => bindingsOf(read('inputs'));
    const outputs = (): EmbedBinding[] => bindingsOf(read('outputs'));
    /** The paths here the inputs read, as followed now, so a new `inputs` follows its own */
    let inputPaths: string[] = [];
    /** Writes the inputs into the app that shows: all of them, or those reading `changed` here */
    const writeInputs = (changed?: string): void => {
        const app = opening?.app;
        if (app?.write === undefined) return;
        const writes = inputs()
            .filter(({ here }) => changed === undefined || changed === here || changed.startsWith(`${here}.`))
            .map(({ inside, here }) => ({ path: inside, value: store.get<unknown>(here) }))
            .filter(({ path, value }) => value !== undefined && !sameJson(app.state?.get(path), value));
        if (writes.length > 0) app.write(writes);
    };
    const onInput = (path: string): void => writeInputs(path);
    /** Follows the paths here the inputs read, and writes them all */
    const rebind = (): void => {
        if (inputPaths.length > 0) store.off(inputPaths, onInput);
        inputPaths = inputs().flatMap(({ here }) => [here, `${here}.$all`]);
        if (inputPaths.length > 0) store.on(inputPaths, onInput);
        writeInputs();
    };
    /**
     * Writes a change the app inside made at a path an output binds here, unless it is there already; a value the app
     * deleted is deleted here
     */
    const onOutput = (path: string, value: unknown): void => {
        const here = outputPath(outputs(), path);
        if (here === undefined || sameJson(store.get<unknown>(here), value)) return;
        if (value === undefined) store.delete(here);
        else store.set(here, value as never);
    };
    /** Writes here each value the outputs bind in the app that shows, as it is now */
    const pushOutputs = (): void => {
        const state = opening?.app?.state;
        if (state === undefined) return;
        for (const { inside } of outputs()) {
            const value = state.get(inside);
            if (value !== undefined) onOutput(inside, value);
        }
    };

    /** Follows the document of the app that shows into `document`, and measures its nodes */
    const attachFollowers = (current: Opening): void => {
        const app = current.app;
        // The inputs first: an app starts with its own values, which the outputs would otherwise write over the ones here
        writeInputs();
        if (app?.state !== undefined) {
            for (const branch of ['$.data', '$.work'])
                current.stops.push(app.state.follow(branch, (path, value) => {
                    if (opening === current) onOutput(path, value);
                }));
            pushOutputs();
        }
        if (app?.document !== undefined) {
            current.stops.push(app.document((document) => {
                if (opening !== current) return;
                store.set(`${basePath}.document`, document as never);
                remeasure(current);
                rexray();
            }));
        }
        if (app?.measure !== undefined) current.stops.push(() => app.measure?.([], () => undefined));
        remeasure(current);
    };

    const close = (): void => {
        for (const stop of opening?.stops.splice(0) ?? []) stop();
        if (opening?.app !== undefined) report(CATEGORY, 'Unmounted app %s from %s', [opening.name, basePath]);
        opening?.app?.dispose();
        opening = undefined;
        element.removeAttribute('mounted');
    };

    /** Moves the app that shows to `screen`, when it shows another */
    const follow = (current: Opening): void => {
        const screen = text('appScreen');
        if (current.app === undefined || screen === '' || screen === current.screen) return;
        if (current.app.navigate(screen) === undefined) {
            current.screen = screen;
            remeasure(current);
            report(CATEGORY, 'Moved app %s of %s to screen %s', [current.name, basePath, screen]);
        }
    };

    const open = (): void => {
        scheduled = false;
        if (disposed) return;
        const app = text('app');
        const holder = element.shadowRoot?.querySelector<HTMLElement>('.app');
        if (app === '' || read('active') === false || !holder) {
            close();
            return;
        }
        const isLive = live();
        const key = `${isLive ? 'live' : 'preview'}:${app}`;
        if (opening?.key === key) {
            follow(opening);
            return;
        }
        close();
        holder.inert = !isLive;
        if (!bounded.has(holder)) {
            bounded.add(holder);
            for (const name of BOUNDARY_EVENTS) holder.addEventListener(name, stopAtBoundary);
        }
        const screen = text('appScreen');
        const current: Opening = { key, name: app, live: isLive, asked: performance.now(), screen, stops: [], measured: '' };
        report(CATEGORY, 'Asked for app %s in %s: %s, %s', [app, basePath, isLive ? 'live' : 'preview', read('fill') === true ? 'fill' : 'fixed size']);
        opening = current;
        const request: AppOpenRequest = {
            app,
            live: isLive,
            ...(screen === '' ? {} : { screen }),
            element: holder,
            onRaised: (raised) => raise('raised', raised),
            onNavigate: (shown) => {
                current.screen = shown;
                raise('navigated', { screen: shown });
                remeasure(current);
                rexray();
            },
            respond: (result) => {
                result.then(
                    (embedded) => {
                        if (opening !== current) {
                            report(CATEGORY, 'Dropped app %s of %s: another was asked for meanwhile', [current.name, basePath]);
                            embedded.dispose();
                            return;
                        }
                        current.app = embedded;
                        element.setAttribute('mounted', '');
                        report(CATEGORY, 'Mounted app %s in %s: %s, in %s ms', [current.name, basePath, current.live ? 'live' : 'preview', Math.round((performance.now() - current.asked) * 10) / 10]);
                        follow(current);
                        attachFollowers(current);
                    },
                    () => {
                        report(CATEGORY, 'The host refused app %s for %s', [current.name, basePath]);
                        if (opening === current) element.removeAttribute('mounted');
                    }
                );
            }
        };
        element.dispatchEvent(new CustomEvent(APP_OPEN_EVENT, { detail: request, bubbles: true, composed: true }));
    };

    // The frame is rendered after the controller runs, and several properties may change in one go: open once, soon
    const schedule = (): void => {
        if (scheduled) return;
        scheduled = true;
        queueMicrotask(open);
    };
    const paths = ['app', 'appScreen', 'live', 'active'].map((name) => `${basePath}.${name}`);
    store.on(paths, schedule);
    schedule();
    const measureAt = `${basePath}.measure`;
    const onMeasure = (): void => {
        if (opening !== undefined) remeasure(opening);
    };
    store.on([measureAt], onMeasure);
    const marksAt = `${basePath}.marks`;
    store.on([marksAt], remark);
    const xrayAt = [`${basePath}.xray`, `${basePath}.focus`];
    store.on(xrayAt, rexray);
    const dropPaths = [`${basePath}.drop`, `${basePath}.dropAt`];
    store.on(dropPaths, redrop);
    const inputsAt = [`${basePath}.inputs`];
    store.on(inputsAt, rebind);
    rebind();
    const outputsAt = [`${basePath}.outputs`];
    store.on(outputsAt, pushOutputs);

    return {
        onClick: (): void => {
            if (!live()) raise('press', target());
        },
        onKeyDown: (event: KeyboardEvent): void => {
            if (live()) return;
            if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                raise('press', target());
            } else if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) {
                event.preventDefault();
                raise('menu', target());
            }
        },
        onContextMenu: (event: MouseEvent): void => {
            if (live()) return;
            event.preventDefault();
            raise('menu', target());
        },
        dispose: (): void => {
            disposed = true;
            store.off(paths, schedule);
            store.off([measureAt], onMeasure);
            store.off([marksAt], remark);
            store.off(xrayAt, rexray);
            store.off(dropPaths, redrop);
            store.off(inputsAt, rebind);
            store.off(outputsAt, pushOutputs);
            if (inputPaths.length > 0) store.off(inputPaths, onInput);
            close();
            for (const holder of bounded) for (const name of BOUNDARY_EVENTS) holder.removeEventListener(name, stopAtBoundary);
        }
    };
}
