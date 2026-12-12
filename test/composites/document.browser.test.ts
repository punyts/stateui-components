import { afterEach, describe, expect, it } from 'vitest';
import { mountComponent } from '../harness/mountComponent.js';

const page = (title: string, extra: Record<string, unknown> = {}) => ({
    component: 'page',
    layout: { type: 'flow' },
    footer: { component: 'text', _text: 'Page {page} of {count}', values: { '<-page': '#page.position', '<-count': '#page.count' } },
    children: {
        heading: { component: 'heading', level: 1, _text: title },
        picture: { component: 'figure', wrap: 'square', width: '33%', _caption: 'A picture', content: { component: 'icon', name: 'photo' } },
        body: { component: 'text', element: 'p', _text: 'Some text.' }
    },
    ...extra
});
const children = { first: page('Start'), second: page('Middle'), third: page('End') };
const shadowText = (element: Element | null | undefined): string => element?.shadowRoot?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('document in Chromium', () => {
    afterEach(() => {
        mountComponent.unmountAll();
    });

    it('should number its pages, headings and figures and let a footer read its own page', async () => {
        // Arrange
        const mounted = mountComponent('document', { children });

        // Act
        await settle();
        const pages = Array.from(mounted.element.shadowRoot?.querySelectorAll('ui-page') ?? []);

        // Assert
        expect(mounted.store.get('$.app.count')).toBe(3);
        expect(mounted.store.get('$.app.children.second.position')).toBe(2);
        expect(mounted.store.get('$.app.children.second.section')).toBe('2 Middle');
        expect(mounted.store.get('$.app.children.third.children.heading.number')).toBe('3');
        expect(mounted.store.get('$.app.children.third.children.picture.number')).toBe('3');
        expect(shadowText(pages[1]?.shadowRoot?.querySelector('.footer ui-text'))).toBe('Page 2 of 3');
    });

    it('should list its headings and figures with their pages in its outline', async () => {
        // Arrange
        const mounted = mountComponent('document', { children });

        // Act
        await settle();
        const outline = Object.values(JSON.parse(JSON.stringify(mounted.store.get<unknown>('$.app.outline') ?? {})) as Record<string, { kind: string; label: string; page: number }>);

        // Assert
        expect(outline.map((entry) => [entry.kind, entry.page])).toEqual([['heading', 1], ['figure', 1], ['heading', 2], ['figure', 2], ['heading', 3], ['figure', 3]]);
        expect(outline[3]?.label).toBe('Figure 2. A picture');
    });

    it('should renumber pages and their footers when a page is removed', async () => {
        // Arrange
        const mounted = mountComponent('document', { children });
        await settle();

        // Act
        mounted.store.delete('$.app.children.first');
        await settle();

        // Assert
        expect(mounted.store.get('$.app.count')).toBe(2);
        expect(mounted.store.get('$.app.children.third.position')).toBe(2);
        expect(mounted.store.get('$.app.children.third.children.heading.number')).toBe('2');
        const pages = Array.from(mounted.element.shadowRoot?.querySelectorAll('ui-page') ?? []);
        expect(shadowText(pages[1]?.shadowRoot?.querySelector('.footer ui-text'))).toBe('Page 2 of 2');
    });
    it('should set every page in the font and size it is given and draw its toolbar above the pages', async () => {
        // Arrange
        const toolbar = { component: 'button', _title: 'Print', on: { press: { command: 'print', target: '#doc' } } };
        const mounted = mountComponent('document', { '@id': 'doc', children, toolbar, font: 'code', fontSize: 'large' });

        // Act
        (mounted.element as HTMLElement).style.inlineSize = '60rem';
        await settle();
        const root = mounted.element.shadowRoot;
        const first = root?.querySelector('ui-page');
        const body = first?.shadowRoot?.querySelector('.page');
        const style = body === null || body === undefined ? undefined : getComputedStyle(body);
        const paper = first?.shadowRoot?.querySelector('.page')?.getBoundingClientRect().width ?? 0;

        // Assert
        expect(root?.querySelector('.toolbar ui-button')).not.toBeNull();
        expect(style?.fontFamily).toContain('monospace');
        expect(Number.parseFloat(style?.fontSize ?? '0')).toBeCloseTo((paper / 8.5) * 12 / 72, 1);
    });

    it('should export a Word package and raise exported with its name', async () => {
        // Arrange
        const mounted = mountComponent('document', { children, _exportName: 'Field notes' });
        await settle();
        const blobs: Blob[] = [];
        const create = URL.createObjectURL;
        URL.createObjectURL = (blob: Blob | MediaSource) => {
            blobs.push(blob as Blob);
            return create.call(URL, blob);
        };
        const done = new Promise<{ ok: boolean; name?: string }>((resolve) => mounted.element.addEventListener('exported', (event) => resolve((event as CustomEvent).detail)));

        // Act
        (mounted.element as HTMLElement & { commands: Record<string, (value?: unknown) => void> }).commands['export']!();
        const detail = await done;
        URL.createObjectURL = create;
        const word = blobs.find((blob) => blob.type.includes('wordprocessingml'));
        const head = new Uint8Array(await word!.arrayBuffer()).slice(0, 2);

        // Assert
        expect(detail).toEqual({ ok: true, name: 'Field notes.docx' });
        expect(Array.from(head)).toEqual([0x50, 0x4b]);
        expect(mounted.store.get('$.app.exporting')).toBe(false);
    });
});
