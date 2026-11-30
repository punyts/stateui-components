import { report } from '@punyts/core';
import type { ControllerContext } from '@punyts/stateui';
import { runtimePath } from '@punyts/stateui-app/core';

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

/**
 * The category of the app frames' reports: an app asked for, mounted, refused, unmounted, and grants and messages passed.
 * They name the frame's node path, never the address: an address names an owner, and an instance a person
 */
const CATEGORY = 'stateui-components.frame';

/** The branches of the framed app `reads` may name */
const BRANCHES = ['data', 'route', 'app', 'screens', 'theme'] as const;

/** The name of a message: the `<name>` of the app event `message.<name>` it raises in the framed app */
const MESSAGE_NAME = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;

/** A grant: two base64url parts joined by a dot, the signed body and its mac (`isGrant` of `@punyts/stateui-app`'s runtime) */
const GRANT = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

/** The longest grant (`MAX_GRANT_LENGTH`) */
const MAX_GRANT_LENGTH = 4096;

/** The deepest a message payload may nest */
const MAX_PAYLOAD_DEPTH = 32;

type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

/** The live state of the framed app, read only (`EmbeddedState` of `@punyts/stateui-app`) */
interface FramedState {
    get(path: string): Json | undefined;
    follow(root: string, changed: (path: string, value: Json | undefined) => void): () => void;
}

/** An app mounted inside this component, as the answer to `ui-app-open` gives it (`EmbeddedApp`) */
interface FramedApp {
    navigate(screen: string): string | undefined;
    readonly state?: FramedState;
    grant?(grant: string): void;
    message?(name: string, payload: Json | undefined): void;
    dispose(): void;
}

/** What a node of the framed app that carries an `@id` raised (`RaisedReport` of `@punyts/stateui-app`) */
interface RaisedReport {
    readonly id: string;
    readonly event: string;
    readonly value?: unknown;
    readonly row?: unknown;
}

/** The detail of `ui-app-open`, in the shape `@punyts/stateui-app` reads it, asking by address */
interface AppOpenRequest {
    readonly app: string;
    readonly by: 'address';
    readonly screen?: string;
    readonly live: boolean;
    readonly element: Element;
    readonly onRaised: (report: RaisedReport) => void;
    readonly onNavigate: (screen: string) => void;
    readonly respond: (result: Promise<FramedApp>) => void;
}

interface CommandHost {
    commands?: Record<string, (value?: unknown) => void>;
}

/** One ask for an app: what was asked, and the app once it has come */
interface Opening {
    readonly key: string;
    readonly live: boolean;
    readonly asked: number;
    screen: string;
    app?: FramedApp;
    /** Stops following the framed app's branches */
    stops: (() => void)[];
}

/** True for a value made of JSON only: text, finite numbers, booleans, null, arrays and plain objects, not too deep */
function isJson(value: unknown, depth = 0): value is Json {
    if (depth > MAX_PAYLOAD_DEPTH) return false;
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
    if (typeof value === 'number') return Number.isFinite(value);
    if (Array.isArray(value)) return value.every((entry) => isJson(entry, depth + 1));
    if (typeof value !== 'object') return false;
    const prototype = Object.getPrototypeOf(value) as unknown;
    if (prototype !== Object.prototype && prototype !== null) return false;
    return Object.values(value as Record<string, unknown>).every((entry) => isJson(entry, depth + 1));
}

/** A deep copy of a JSON value, so the frame's copy never shares objects with the framed app's store */
function copyOf(value: Json | undefined): Json | undefined {
    return value === undefined ? undefined : (JSON.parse(JSON.stringify(value)) as Json);
}

/**
 * Frames another app by its statenet address (`<owner>/<key>/<name>`: an app, or a person's instance of one). While
 * `active` holds and `address` names one, it asks the page's app host for it with the bubbling, composed `ui-app-open`
 * event (`by: "address"`) and mounts the answer in its frame, at `width` by `height`, or with `fill` at the size its
 * node is given; the host attribute `mounted` is set while one shows. Without a host, while the host refuses, or while
 * not active, the frame shows `_label`. A change of `address` or `live` mounts again, a change of `appScreen` moves the
 * app there, and a change of `reads` reads the branches again.
 *
 * The framed app's state is read live and read only: each branch `reads` names (`data`, `route`, `app`, `screens`,
 * `theme`) is copied into the exposed runtime property `state` (`state.data`, `state.route`, ...) and kept up to date
 * with every change of the framed app. `state` lives under `$.runtime`, so it never syncs, and it is protected, so
 * nothing in this app writes it. A host that keeps the framed app's state to itself (an app it runs in a frame) leaves
 * `state` empty.
 *
 * Commands: `grant` hands the framed app a grant (the read grant of its files: two base64url parts joined by a dot, at
 * most 4096 characters; anything else is refused) when the host takes grants, and
 * `message` sends `{ name, payload? }`, which raises the app event `message.<name>` in the framed app; the payload is
 * JSON only, and a message of anything else is refused.
 *
 * A preview (`live` false) is inert and raises `press` and `menu` with `{ app, screen }` (`app` is the address) like an
 * `embeddedApp`; a live app takes its own input (`data-own-gestures="all"`). The framed app raises `navigated` with
 * `{ screen }` and `raised` with `{ id, event, value?, row? }` for each event of a node of it that carries an `@id`
 */
export default function controller({ element, store, basePath }: ControllerContext) {
    const host = element as Element & CommandHost;
    const runtime = runtimePath(basePath);
    const statePath = `${runtime}.state`;
    const stateAlias = `${basePath}.state`;
    const read = (name: string): unknown => store.get<unknown>(`${basePath}.${name}`);
    const text = (name: string): string => {
        const value = read(name);
        return typeof value === 'string' ? value : '';
    };
    const live = (): boolean => read('live') === true;
    const raise = (name: string, detail: unknown): void => {
        element.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
    };
    const target = (): { app: string; screen: string } => ({ app: text('address'), screen: text('appScreen') });
    const reads = (): string[] => {
        const value = read('reads');
        return Array.isArray(value) ? BRANCHES.filter((branch) => value.includes(branch)) : [];
    };

    let opening: Opening | undefined;
    let disposed = false;
    let scheduled = false;
    /** The holders that stop the app inside's navigation and app requests at the boundary */
    const bounded = new Set<HTMLElement>();
    let aliased = false;
    let readKey = '';

    //the store creates no parents, so each missing object between `$.runtime.nodes` and the frame's branch is written first
    const segments = runtime.split('.');
    for (let length = 3; length <= segments.length; length++) {
        const prefix = segments.slice(0, length).join('.');
        if (store.get<unknown>(prefix) === undefined) store.set(prefix, {});
    }
    store.set(statePath, {});
    store.protect(statePath);

    /** Writes the frame's copy of the framed app's state with the protection lifted: this controller is its one writer */
    const write = (path: string, value: Json | undefined): boolean => {
        const was = store.unprotect(statePath);
        try {
            return value === undefined ? store.get<unknown>(path) === undefined || store.delete(path) : store.set(path, value as never);
        } finally {
            if (was) store.protect(statePath);
        }
    };

    /** Stops following the framed app and empties `state` */
    const unread = (current: Opening | undefined): void => {
        for (const stop of current?.stops ?? []) stop();
        if (current) current.stops = [];
        readKey = '';
        write(statePath, {});
    };

    /** Copies each branch `reads` names into `state` and follows its changes */
    const follow = (current: Opening): void => {
        const state = current.app?.state;
        const branches = reads();
        const key = branches.join(',');
        if (state === undefined || key === readKey) return;
        unread(current);
        readKey = key;
        const next: Record<string, Json> = {};
        for (const branch of branches) {
            const value = copyOf(state.get(`$.${branch}`));
            if (value !== undefined) next[branch] = value;
        }
        write(statePath, next);
        for (const branch of branches) {
            const root = `$.${branch}`;
            current.stops.push(
                state.follow(root, (path, value) => {
                    if (opening !== current || disposed) return;
                    const local = `${statePath}${path.slice(1)}`;
                    // A change below a branch the copy lacks a parent for is written as the whole branch again
                    if (!write(local, copyOf(value))) write(`${statePath}.${branch}`, copyOf(state.get(root)) ?? {});
                })
            );
        }
        report(CATEGORY, 'Reading %s of the app in %s', [key === '' ? 'nothing' : key, basePath]);
    };

    const close = (): void => {
        if (opening?.app !== undefined) report(CATEGORY, 'Unmounted the app from %s', [basePath]);
        unread(opening);
        opening?.app?.dispose();
        opening = undefined;
        element.removeAttribute('mounted');
    };

    /** Moves the app that shows to `appScreen`, when it shows another */
    const move = (current: Opening): void => {
        const screen = text('appScreen');
        if (current.app === undefined || screen === '' || screen === current.screen) return;
        if (current.app.navigate(screen) === undefined) {
            current.screen = screen;
            report(CATEGORY, 'Moved the app of %s to screen %s', [basePath, screen]);
        }
    };

    const open = (): void => {
        scheduled = false;
        if (disposed) return;
        const address = text('address');
        const holder = element.shadowRoot?.querySelector<HTMLElement>('.app');
        if (address === '' || read('active') === false || !holder) {
            close();
            return;
        }
        const isLive = live();
        const key = `${isLive ? 'live' : 'preview'}:${address}`;
        if (opening?.key === key) {
            move(opening);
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
        const current: Opening = { key, live: isLive, asked: performance.now(), screen, stops: [] };
        report(CATEGORY, 'Asked for an app by address in %s: %s', [basePath, isLive ? 'live' : 'preview']);
        opening = current;
        const request: AppOpenRequest = {
            app: address,
            by: 'address',
            live: isLive,
            ...(screen === '' ? {} : { screen }),
            element: holder,
            onRaised: (raised) => raise('raised', raised),
            onNavigate: (shown) => {
                current.screen = shown;
                raise('navigated', { screen: shown });
            },
            respond: (result) => {
                result.then(
                    (framed) => {
                        if (opening !== current) {
                            report(CATEGORY, 'Dropped the app of %s: another was asked for meanwhile', [basePath]);
                            framed.dispose();
                            return;
                        }
                        current.app = framed;
                        element.setAttribute('mounted', '');
                        report(CATEGORY, 'Mounted the app in %s: %s, in %s ms', [basePath, current.live ? 'live' : 'preview', Math.round((performance.now() - current.asked) * 10) / 10]);
                        move(current);
                        follow(current);
                    },
                    () => {
                        report(CATEGORY, 'The host refused the app for %s', [basePath]);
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
    const paths = ['address', 'appScreen', 'live', 'active', 'reads'].map((name) => `${basePath}.${name}`);
    store.on(paths, schedule);
    schedule();

    // The default of `state` in `$.app` becomes an alias of the runtime copy once the node has rendered
    queueMicrotask(() => {
        if (disposed) return;
        if (store.get<unknown>(stateAlias) !== undefined) store.delete(stateAlias);
        aliased = store.link(stateAlias, statePath);
    });

    host.commands = {
        grant: (value?: unknown) => {
            const app = opening?.app;
            if (app === undefined) return;
            if (typeof value !== 'string' || value.length > MAX_GRANT_LENGTH || !GRANT.test(value)) {
                report(CATEGORY, 'Refused a grant for the app in %s: not a grant', [basePath]);
                return;
            }
            if (app.grant === undefined) {
                report(CATEGORY, 'The host of the app in %s takes no grants', [basePath]);
                return;
            }
            app.grant(value);
            report(CATEGORY, 'Handed a grant to the app in %s', [basePath]);
        },
        message: (value?: unknown) => {
            const app = opening?.app;
            if (app === undefined || typeof value !== 'object' || value === null || Array.isArray(value)) return;
            const { name, payload } = value as { name?: unknown; payload?: unknown };
            if (typeof name !== 'string' || !MESSAGE_NAME.test(name)) {
                report(CATEGORY, 'Refused a message to the app in %s: no name', [basePath]);
                return;
            }
            if (payload !== undefined && !isJson(payload)) {
                report(CATEGORY, 'Refused message %s to the app in %s: its payload is not JSON', [name, basePath]);
                return;
            }
            if (app.message === undefined) {
                report(CATEGORY, 'The host of the app in %s takes no messages', [basePath]);
                return;
            }
            app.message(name, copyOf(payload as Json | undefined));
            report(CATEGORY, 'Sent message %s to the app in %s', [name, basePath]);
        }
    };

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
            close();
            for (const holder of bounded) for (const name of BOUNDARY_EVENTS) holder.removeEventListener(name, stopAtBoundary);
            if (aliased) store.unlink(stateAlias);
            store.unprotect(statePath);
            delete host.commands;
        }
    };
}
