import { libraryFromCatalog } from '@punyts/stateui-app';
import type { AppAsk, AppDocument, AppHost, AttachedApp, EmbeddedApp, MountedApp, OpenedApp } from '@punyts/stateui-app';
import type { Catalog } from '@punyts/stateui-app/build';
import { afterEach, describe, expect, it } from 'vitest';
import catalog from '../../.test-build/real/components/catalog.json';
import { mountComponent } from '../harness/mountComponent.js';

const library = libraryFromCatalog(catalog as unknown as Catalog);
const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
const ADDRESS = 'ada/shop/app';

/** An app of two screens that shows `$.data.name` */
const SHOP: AppDocument = {
    data: { name: 'Ada', orders: { first: { total: 3 } } },
    start: 'home',
    app: { component: 'app', _title: 'Shop' },
    screens: {
        home: { root: { component: 'text', '<-_text': '$.data.name' } },
        about: { root: { component: 'text', _text: 'About the shop' } }
    }
} as unknown as AppDocument;

const command = (element: Element, name: string, value?: unknown): void => {
    (element as Element & { commands: Record<string, (value?: unknown) => void> }).commands[name]?.(value);
};

/** An app host that opens `SHOP` at `ADDRESS` by address only, and keeps the live app it mounted */
function shopHost(): AppHost & { asks: AppAsk[]; live?: MountedApp; grants: string[] } {
    const host: AppHost & { asks: AppAsk[]; live?: MountedApp; grants: string[] } = {
        asks: [],
        grants: [],
        open(ask) {
            host.asks.push(ask);
            if (ask.by !== 'address' || ask.app !== ADDRESS) return Promise.reject(new Error('No such app'));
            const opened: OpenedApp = { document: SHOP, library, mounted: (app) => (host.live = app), grant: (grant) => host.grants.push(grant) };
            return Promise.resolve(opened);
        }
    };
    return host;
}

/** A framed app with a screen that navigates, a nested `embeddedApp` and a request effect that loads on start */
const NAVIGATING: AppDocument = {
    data: { load: { app: 'shop' } },
    start: 'home',
    app: { component: 'app' },
    screens: {
        home: {
            root: {
                component: 'panel',
                children: {
                    go: { component: 'link', '@id': 'go', screen: 'about', _text: 'About' },
                    inner: { component: 'embeddedApp', app: 'inner' }
                }
            }
        },
        about: { root: { component: 'text', _text: 'About' } }
    },
    logic: { effects: { load: { request: '$.data.load', route: '/apps/{app}', status: '$.data.status', error: '$.data.error', runs: 'browser' } } }
} as unknown as AppDocument;

/** An app host that runs the app itself and records the messages and grants it is handed */
function attachedHost(): AppHost & { messages: unknown[][]; grants: string[] } {
    const host: AppHost & { messages: unknown[][]; grants: string[] } = {
        messages: [],
        grants: [],
        open() {
            const attached: AttachedApp = {
                attach: (): EmbeddedApp => ({
                    navigate: () => undefined,
                    grant: (grant) => host.grants.push(grant),
                    message: (name, payload) => host.messages.push([name, payload]),
                    dispose: () => undefined
                })
            };
            return Promise.resolve(attached);
        }
    };
    return host;
}

/** Every element with `tag` below `root`, crossing shadow roots */
function findAll(root: ParentNode, tag: string): HTMLElement[] {
    const found: HTMLElement[] = [];
    for (const candidate of Array.from(root.querySelectorAll('*'))) {
        if (candidate.localName === tag) found.push(candidate as HTMLElement);
        if (candidate.shadowRoot) found.push(...findAll(candidate.shadowRoot, tag));
    }
    return found;
}

describe('appFrame in Chromium', () => {
    afterEach(() => {
        mountComponent.unmountAll();
    });

    it('should ask its host for the app by address and mount it on its screen', async () => {
        // Arrange
        const apps = shopHost();

        // Act
        const mounted = mountComponent('appFrame', { address: ADDRESS, appScreen: 'about', live: true }, { apps });
        await flush();

        // Assert
        expect(apps.asks).toEqual([{ app: ADDRESS, by: 'address', screen: 'about', live: true }]);
        expect(mounted.element.hasAttribute('mounted')).toBe(true);
    });

    it('should copy the branches reads names into state and follow the framed app’s changes', async () => {
        // Arrange
        const apps = shopHost();
        const mounted = mountComponent('appFrame', { address: ADDRESS, live: true, reads: ['data'] }, { apps });
        await flush();

        // Act
        apps.live?.store?.set('$.data.name', 'Grace');
        await flush();

        // Assert
        expect(mounted.store.get('$.app.state.data.name')).toBe('Grace');
        expect(mounted.store.get('$.app.state.data.orders.first.total')).toBe(3);
        expect(mounted.store.get('$.app.state.route')).toBeUndefined();
    });

    it('should keep state read only for the page', async () => {
        // Arrange
        const apps = shopHost();
        const mounted = mountComponent('appFrame', { address: ADDRESS, live: true }, { apps });
        await flush();

        // Act
        const written = mounted.store.set('$.app.state.data.name', 'Mallory');

        // Assert
        expect(written).toBe(false);
        expect(mounted.store.get('$.app.state.data.name')).toBe('Ada');
    });

    it('should hand grants and JSON messages to the framed app, and refuse a message that is not JSON', async () => {
        // Arrange
        const apps = attachedHost();
        const mounted = mountComponent('appFrame', { address: ADDRESS, live: true }, { apps });
        await flush();

        // Act
        command(mounted.element, 'grant', 'Ym9keQ.bWFj');
        command(mounted.element, 'grant', 'not a grant');
        command(mounted.element, 'grant', `${'a'.repeat(4096)}.b`);
        command(mounted.element, 'message', { name: 'refresh', payload: { page: 2 } });
        command(mounted.element, 'message', { name: 'bad', payload: { when: new Date() } });
        command(mounted.element, 'message', { name: '1st' });

        // Assert
        expect(apps.grants).toEqual(['Ym9keQ.bWFj']);
        expect(apps.messages).toEqual([['refresh', { page: 2 }]]);
    });

    it('should show its label when the host refuses the address, and empty state when it unmounts', async () => {
        // Arrange
        const apps = shopHost();
        const mounted = mountComponent('appFrame', { address: 'ada/nowhere/app', _label: 'Nowhere' }, { apps });
        await flush();

        // Act
        mounted.store.set('$.app.active', false);
        await flush();

        // Assert
        expect(mounted.element.hasAttribute('mounted')).toBe(false);
        expect(mounted.store.get('$.app.state')).toEqual({});
    });

    it('should keep the framed app’s navigation and app requests inside the frame', async () => {
        // Arrange
        const asks: AppAsk[] = [];
        const apps: AppHost = {
            open(ask) {
                asks.push(ask);
                return ask.by === 'address' ? Promise.resolve({ document: NAVIGATING, library, options: { mode: 'standalone' } }) : Promise.reject(new Error('No such app'));
            }
        };
        const seen: string[] = [];
        document.addEventListener('sui-navigate', () => seen.push('sui-navigate'));
        const mounted = mountComponent('appFrame', { address: ADDRESS, live: true }, { apps });
        await flush();

        // Act
        findAll(mounted.element.shadowRoot!, 'a')[0]?.click();
        await flush();

        // Assert
        expect(asks).toEqual([{ app: ADDRESS, by: 'address', live: true }]);
        expect(seen).toEqual([]);
    });

    it('should give the framed app no request adapter, so its request effects call nothing as the viewer', async () => {
        // Arrange
        const calls: string[] = [];
        const original = window.fetch;
        window.fetch = (input) => {
            calls.push(String(input));
            return original(input);
        };
        let live: MountedApp | undefined;
        const apps: AppHost = { open: () => Promise.resolve({ document: NAVIGATING, library, mounted: (app) => (live = app) }) };

        // Act
        mountComponent('appFrame', { address: ADDRESS, live: true }, { apps });
        await flush();
        await flush();
        window.fetch = original;

        // Assert
        expect(calls).toEqual([]);
        expect(live?.store?.get('$.data.error')).toEqual({ reason: 'an app inside another calls no route until its host gives a request adapter' });
    });
});
