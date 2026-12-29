import { libraryFromCatalog } from '@punyts/stateui-app';
import type { AppAsk, AppDocument, AppHost, MountedApp, OpenedApp } from '@punyts/stateui-app';
import type { Catalog } from '@punyts/stateui-app/build';
import type { Store } from '@punyts/state';
import { afterEach, describe, expect, it } from 'vitest';
import catalog from '../../.test-build/real/components/catalog.json';
import { mountComponent } from '../harness/mountComponent.js';
import type { MountedComponent } from '../harness/createMountComponent.js';

const library = libraryFromCatalog(catalog as unknown as Catalog);
const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** An app of two screens that shows `$.data.name`, has a Save button with the id `save` and moves itself to `about` */
const SHOP: AppDocument = {
    data: { name: 'Ada' },
    start: 'home',
    app: { component: 'app', _title: 'Shop' },
    screens: {
        home: {
            root: {
                component: 'panel',
                children: {
                    hello: { component: 'text', '<-_text': '$.data.name' },
                    save: { component: 'button', '@id': 'save', _title: 'Save' },
                    more: { component: 'button', _title: 'More', on: { press: { command: 'navigate', target: 'about' } } }
                }
            }
        },
        about: { root: { component: 'text', _text: 'About the shop' } }
    }
} as unknown as AppDocument;

/** Every text node below `root`, crossing shadow roots */
function textOf(root: ParentNode): string {
    let text = '';
    for (const child of Array.from(root.childNodes)) {
        if (child.nodeType === Node.TEXT_NODE) text += child.textContent ?? '';
        else if (child instanceof Element) {
            text += child.shadowRoot ? textOf(child.shadowRoot) : '';
            text += textOf(child);
        }
    }
    return text;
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

const frame = (mounted: MountedComponent): HTMLElement => mounted.element.shadowRoot!.querySelector('.frame') as HTMLElement;
const holder = (mounted: MountedComponent): HTMLElement => mounted.element.shadowRoot!.querySelector('.app') as HTMLElement;

/** An app host that knows `shop`, refuses anything else, and hands each preview the live app's store */
function shopHost(): AppHost & { asks: AppAsk[]; live?: MountedApp } {
    const host: AppHost & { asks: AppAsk[]; live?: MountedApp } = {
        asks: [],
        open(ask) {
            host.asks.push(ask);
            if (ask.app !== 'shop') return Promise.reject(new Error('No such app'));
            const opened: OpenedApp = ask.live
                ? { document: SHOP, library, mounted: (app) => (host.live = app) }
                : { document: SHOP, library, ...(host.live?.store === undefined ? {} : { follows: host.live.store as unknown as Store<unknown> }) };
            return Promise.resolve(opened);
        }
    };
    return host;
}

/** An app whose root scrolls: a header over a body whose pane holds forty lines */
const PANES: AppDocument = {
    start: 'home',
    app: { component: 'app', _title: 'Panes' },
    screens: {
        home: {
            root: {
                component: 'panel',
                padding: 'none',
                overflow: 'scroll',
                layout: { type: 'column', gap: 'none' },
                children: {
                    header: { component: 'text', _text: 'Header' },
                    body: {
                        component: 'panel',
                        padding: 'none',
                        placement: { grow: 1 },
                        layout: { type: 'row', gap: 'none', align: 'stretch' },
                        children: {
                            pane: {
                                component: 'panel',
                                overflow: 'scroll',
                                placement: { grow: 1 },
                                layout: { type: 'column', gap: 'sm' },
                                children: Object.fromEntries(Array.from({ length: 40 }, (_, n) => [`line${String.fromCharCode(97 + (n % 26))}${Math.floor(n / 26)}`, { component: 'text', _text: 'Line' }]))
                            }
                        }
                    }
                }
            }
        }
    }
} as unknown as AppDocument;

/** An app host that knows one app, `panes` */
function panesHost(): AppHost {
    return { open: () => Promise.resolve({ document: PANES, library }) };
}

describe('embeddedApp in Chromium', () => {
    afterEach(() => {
        mountComponent.unmountAll();
    });

    it('should mount the app its host gives on its screen, follow screen, and leave the page title alone', async () => {
        // Arrange
        const apps = shopHost();
        const title = document.title;

        // Act
        const mounted = mountComponent('embeddedApp', { app: 'shop', appScreen: 'about', live: true, _label: 'Shop' }, { apps });
        await flush();

        // Assert
        expect(apps.asks).toEqual([{ app: 'shop', screen: 'about', live: true }]);
        expect(mounted.element.hasAttribute('mounted')).toBe(true);
        expect(textOf(holder(mounted))).toContain('About the shop');
        expect(document.title).toBe(title);

        // Act
        mounted.store.set('$.app.appScreen', 'home');
        await flush();

        // Assert
        expect(textOf(holder(mounted))).toContain('Ada');
        expect(apps.asks).toHaveLength(1);
    });

    it('should show its label without an app host, and when the host refuses the app', async () => {
        // Arrange
        const apps = shopHost();

        // Act
        const alone = mountComponent('embeddedApp', { app: 'shop', _label: 'Shop' });
        const refused = mountComponent('embeddedApp', { app: 'nowhere', _label: 'Nowhere' }, { apps });
        await flush();

        // Assert
        expect(alone.element.hasAttribute('mounted')).toBe(false);
        expect(getComputedStyle(holder(alone)).display).toBe('none');
        expect(textOf(alone.element.shadowRoot!)).toContain('Shop');
        expect(refused.element.hasAttribute('mounted')).toBe(false);
        expect(textOf(holder(refused))).toBe('');
    });

    it('should take the size its node is given with fill, and width by height without', async () => {
        // Arrange
        const apps = shopHost();

        // Act
        const filled = mountComponent('embeddedApp', { app: 'shop', live: true, fill: true, width: 800, height: 600 }, { apps });
        const sized = mountComponent('embeddedApp', { app: 'shop', live: true, width: 320, height: 240 }, { apps });
        const box = document.createElement('div');
        box.style.cssText = 'width: 300px; height: 200px;';
        filled.element.before(box);
        box.append(filled.element);
        await flush();

        // Assert
        expect(filled.element.hasAttribute('fill')).toBe(true);
        expect(frame(filled).getBoundingClientRect().width).toBeCloseTo(300, 0);
        expect(frame(filled).getBoundingClientRect().height).toBeCloseTo(200, 0);
        expect(frame(sized).clientWidth).toBe(320);
        expect(frame(sized).clientHeight).toBe(240);
    });

    it('should scroll an app taller than its screen inside the screen, with fill in its frame under the overlay', async () => {
        // Arrange
        const apps = shopHost();
        const box = document.createElement('div');
        box.style.cssText = 'width: 300px; height: 40px;';

        // Act
        const mounted = mountComponent('embeddedApp', { app: 'shop', live: true, width: 320, height: 40 }, { apps });
        await flush();
        const filled = mountComponent('embeddedApp', { app: 'shop', live: true, fill: true }, { apps });
        filled.element.before(box);
        box.append(filled.element);
        await flush();
        const scroller = holder(mounted);
        const filledFrame = frame(filled);
        const overlay = filled.element.shadowRoot!.querySelector('.overlay') as HTMLElement;

        // Assert
        expect(getComputedStyle(scroller).overflowY).toBe('auto');
        expect(scroller.scrollHeight).toBeGreaterThan(scroller.clientHeight);
        expect(scroller.clientHeight).toBe(40);
        expect(getComputedStyle(scroller).scrollbarColor).not.toBe('auto');
        expect(getComputedStyle(filledFrame).overflowY).toBe('auto');
        expect(filledFrame.getBoundingClientRect().height).toBeCloseTo(40, 0);
        expect(filledFrame.scrollHeight).toBeGreaterThan(40);
        expect(overlay.getBoundingClientRect().height).toBeCloseTo(holder(filled).getBoundingClientRect().height, 0);
    });

    it('should keep an app whose root scrolls at its screen\'s height and scroll its panes under a fixed header', async () => {
        // Arrange
        const box = document.createElement('div');
        box.style.cssText = 'width: 400px; height: 300px;';
        const mounted = mountComponent('embeddedApp', { app: 'panes', live: true, fill: true }, { apps: panesHost() });
        mounted.element.before(box);
        box.append(mounted.element);
        await flush();
        await flush();
        const app = findAll(frame(mounted), 'ui-app')[0] as HTMLElement;
        const pane = findAll(app.shadowRoot as ShadowRoot, 'ui-panel').find((panel) => panel.getAttribute('state')?.endsWith('.pane')) as HTMLElement;
        const scroller = pane.shadowRoot?.querySelector('.panel') as HTMLElement;
        const header = findAll(app.shadowRoot as ShadowRoot, 'ui-text')[0] as HTMLElement;
        const top = header.getBoundingClientRect().top;

        // Act
        scroller.scrollTop = 200;
        await flush();

        // Assert
        expect(app.getBoundingClientRect().height).toBeLessThanOrEqual(300);
        expect(frame(mounted).scrollHeight).toBeLessThanOrEqual(frame(mounted).clientHeight + 1);
        expect(scroller.scrollHeight).toBeGreaterThan(scroller.clientHeight);
        expect(scroller.scrollTop).toBe(200);
        expect(header.getBoundingClientRect().top).toBe(top);
    });

    it('should fill its screen with an app shorter than the screen', async () => {
        // Arrange
        const apps = shopHost();

        // Act
        const mounted = mountComponent('embeddedApp', { app: 'shop', live: true, width: 320, height: 2000 }, { apps });
        await flush();
        const app = findAll(frame(mounted), 'ui-app')[0] as HTMLElement;
        const surface = app.shadowRoot?.querySelector('.app') as HTMLElement;

        // Assert
        expect(surface.getBoundingClientRect().height).toBeCloseTo(2000, 0);
    });

    it('should mark a live app as taking its own gestures, and a preview not', async () => {
        // Arrange
        const apps = shopHost();

        // Act
        const live = mountComponent('embeddedApp', { app: 'shop', live: true }, { apps });
        const preview = mountComponent('embeddedApp', { app: 'shop' }, { apps });
        await flush();

        // Assert
        expect(frame(live).getAttribute('data-own-gestures')).toBe('all');
        expect(frame(preview).hasAttribute('data-own-gestures')).toBe(false);
    });

    it('should dispose the app when active turns false, and mount it again when it turns true', async () => {
        // Arrange
        const apps = shopHost();
        const mounted = mountComponent('embeddedApp', { app: 'shop', live: true }, { apps });
        await flush();
        const first = apps.live;

        // Act
        mounted.store.set('$.app.active', false);
        await flush();

        // Assert
        expect(mounted.element.hasAttribute('mounted')).toBe(false);
        expect(holder(mounted).childElementCount).toBe(0);
        expect(first?.store?.get('$.data.name')).toBe('Ada');

        // Act
        mounted.store.set('$.app.active', true);
        await flush();

        // Assert
        expect(mounted.element.hasAttribute('mounted')).toBe(true);
        expect(apps.live).not.toBe(first);
        expect(textOf(holder(mounted))).toContain('Ada');
    });

    it('should raise raised and navigated from the live app, and not run the page node for the app’s own presses', async () => {
        // Arrange
        const apps = shopHost();
        const reports: { id: string; event: string }[] = [];
        const screens: unknown[] = [];
        const mounted = mountComponent('embeddedApp', { app: 'shop', live: true, on: { press: { command: 'set', target: '$.data.pressed', value: true } } }, { apps, data: { pressed: false } });
        await flush();
        mounted.element.addEventListener('raised', (event) => reports.push((event as CustomEvent).detail));
        mounted.element.addEventListener('navigated', (event) => screens.push((event as CustomEvent).detail));
        const [save, more] = ['Save', 'More'].map((label) => findAll(holder(mounted), 'ui-button').find((button) => textOf(button.shadowRoot!).includes(label)));

        // Act
        save!.shadowRoot!.querySelector('button')!.click();
        more!.shadowRoot!.querySelector('button')!.click();
        await flush();

        // Assert
        expect(reports.map((report) => [report.id, report.event])).toEqual([['save', 'press']]);
        expect(screens).toEqual([{ screen: 'about' }]);
        expect(textOf(holder(mounted))).toContain('About the shop');
        expect(mounted.store.get('$.data.pressed')).toBe(false);
    });

    it('should write its inputs into the app inside as they change, and keep what the app inside changes at its outputs', async () => {
        // Arrange
        const apps = shopHost();
        const inputs = { '$.data.name': '$.data.person' };
        const outputs = { '$.data.name': '$.data.shown' };
        const mounted = mountComponent('embeddedApp', { app: 'shop', live: true, inputs, outputs }, { apps, data: { person: 'Grace', shown: '' } });
        await flush();

        // Assert
        expect(textOf(holder(mounted))).toContain('Grace');
        expect(mounted.store.get('$.data.shown')).toBe('Grace');

        // Act
        mounted.store.set('$.data.person', 'Lin');
        await flush();

        // Assert
        expect(textOf(holder(mounted))).toContain('Lin');

        // Act
        apps.live!.store!.set('$.data.name' as never, 'Kay' as never);
        await flush();

        // Assert
        expect(mounted.store.get('$.data.shown')).toBe('Kay');
        expect(mounted.store.get('$.data.person')).toBe('Lin');
    });

    it('should write its inputs before its outputs, follow a new outputs, and delete here what the app inside deletes', async () => {
        // Arrange
        const apps = shopHost();
        const inputs = { '$.data.name': '$.work.person' };
        const mounted = mountComponent('embeddedApp', { app: 'shop', live: true, inputs, outputs: { '$.data.name': '$.work.person' } }, { apps });
        mounted.store.set('$.work' as never, { person: 'Grace' } as never);
        await flush();

        // Assert
        expect(mounted.store.get('$.work.person')).toBe('Grace');
        expect(textOf(holder(mounted))).toContain('Grace');

        // Act
        mounted.store.set('$.app.outputs' as never, { '$.data.name': '$.data.copy' } as never);
        await flush();

        // Assert
        expect(mounted.store.get('$.data.copy')).toBe('Grace');

        // Act
        apps.live!.store!.delete('$.data.name' as never);
        await flush();

        // Assert
        expect(mounted.store.get('$.data.copy')).toBeUndefined();
    });

    it('should keep a preview inert, show the live app’s data as it changes, and raise press and menu with its app and screen', async () => {
        // Arrange
        const apps = shopHost();
        const live = mountComponent('embeddedApp', { app: 'shop', live: true }, { apps });
        await flush();
        const preview = mountComponent('embeddedApp', { app: 'shop', appScreen: 'home', _label: 'Home' }, { apps });
        await flush();
        const presses: unknown[] = [];
        const menus: unknown[] = [];
        preview.element.addEventListener('press', (event) => presses.push((event as CustomEvent).detail));
        preview.element.addEventListener('menu', (event) => menus.push((event as CustomEvent).detail));

        // Act
        apps.live?.store?.set('$.data.name', 'Grace');
        frame(preview).click();
        frame(preview).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        frame(preview).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));

        // Assert
        expect(holder(preview).inert).toBe(true);
        expect(holder(live).inert).toBe(false);
        expect(frame(preview).getAttribute('role')).toBe('button');
        expect(frame(preview).getAttribute('aria-label')).toBe('Home');
        expect(textOf(holder(preview))).toContain('Grace');
        expect(textOf(holder(live))).toContain('Grace');
        expect(presses).toEqual([{ app: 'shop', screen: 'home' }, { app: 'shop', screen: 'home' }]);
        expect(menus).toEqual([{ app: 'shop', screen: 'home' }]);
    });

    it('should stop navigation and app requests of the app inside at its holder', async () => {
        // Arrange
        const apps = shopHost();
        const mounted = mountComponent('embeddedApp', { app: 'shop', live: true }, { apps });
        await flush();
        const seen: string[] = [];
        const listen = (event: Event): void => {
            seen.push(event.type);
        };
        document.addEventListener('sui-navigate', listen);
        document.addEventListener('ui-app-open', listen);
        const inside = holder(mounted).firstElementChild ?? holder(mounted);

        // Act
        inside.dispatchEvent(new CustomEvent('sui-navigate', { detail: { screen: 'about' }, bubbles: true, composed: true }));
        inside.dispatchEvent(new CustomEvent('ui-app-open', { detail: {}, bubbles: true, composed: true }));
        document.removeEventListener('sui-navigate', listen);
        document.removeEventListener('ui-app-open', listen);

        // Assert
        expect(seen).toEqual([]);
    });
});
