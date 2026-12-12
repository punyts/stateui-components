import type { ControllerContext } from '@punyts/stateui';
import { runtimePath } from '@punyts/stateui-app/core';
import { writeWordprocessing } from '@punyts/stateui-folio';
import { folioOf } from '../shared/document/folio.js';
import { outlineOf } from '../shared/document/outline.js';
import type { TreeNode } from '../shared/document/outline.js';
import { figurePictures } from '../shared/document/picture.js';

interface CommandHost {
    commands?: Record<string, (value?: unknown) => void>;
}

/** The runtime properties other nodes link to by node reference (`#document.outline`) */
const EXPOSED = ['count', 'outline', 'exporting'] as const;
/** The inches of each paper, portrait (width, height), for the print sheet */
const PAPER: Readonly<Record<string, string>> = { letter: '8.5in 11in', a4: '210mm 297mm', legal: '8.5in 14in' };
const PRINT_SHEET = 'data-sui-document-print';

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/** A colour as six hex digits, by letting a canvas read it; the fallback when it cannot */
function hexOf(color: string, fallback: string): string {
    const context = document.createElement('canvas').getContext('2d');
    if (context === null || color.trim() === '') return fallback;
    context.fillStyle = '#000000';
    context.fillStyle = color.trim();
    const read = context.fillStyle;
    return /^#[0-9a-f]{6}$/i.test(read) ? read : fallback;
}

/**
 * A paged document. Its children are `page`s (anything else is drawn between them and left out of the numbering), on
 * a desk, each the paper's proportions: `size`, `orientation` and `margins` apply to all of them. The document numbers
 * them, writing each page's `position`, `count` and `section`, so a footer on a page shows "Page 3 of 8" by linking
 * `#page.position` and `#page.count`; it numbers each `heading` (1, 1.1, 1.1.1) and each `figure`, figures and tables
 * apart, writing their `number`. `outline` lists the headings, figures and tables with their page: a `list` linked to
 * `#document.outline` is a table of contents. It reads its pages' node tree, never their layout.
 *
 * Commands: `print` prints one page on each sheet of the document's paper, and `export` writes the document as an
 * ECMA-376 WordprocessingML package (`stateui-folio`) and saves it as `_exportName` (or the name the command gives),
 * raising `exported` with `{ ok, name }` or `{ ok: false, code }`
 */
export default function controller({ element, store, basePath }: ControllerContext) {
    const host = element as Element & CommandHost;
    const read = (name: string): unknown => store.get<unknown>(`${basePath}.${name}`);
    const childrenPath = `${basePath}.children`;
    const runtime = runtimePath(basePath);
    let disposed = false;
    const segments = runtime.split('.');
    for (let length = 3; length <= segments.length; length++) {
        const prefix = segments.slice(0, length).join('.');
        if (store.get<unknown>(prefix) === undefined) store.set(prefix, {});
    }
    const write = (path: string, value: unknown): void => {
        const now = store.get<unknown>(path);
        const same = typeof value === 'object' && value !== null ? JSON.stringify(now) === JSON.stringify(value) : now === value;
        if (!same) store.set(path, value);
    };

    let syncing = false;
    const sync = (): void => {
        if (syncing || disposed) return;
        syncing = true;
        try {
            const outline = outlineOf(read('children'), childrenPath);
            for (const page of outline.pages) {
                write(`${page.path}.position`, page.position);
                write(`${page.path}.count`, outline.pages.length);
                write(`${page.path}.section`, page.section);
            }
            for (const mark of outline.numbers) write(`${mark.path}.number`, mark.number);
            write(`${basePath}.count`, outline.pages.length);
            write(`${basePath}.outline`, outline.entries);
        } finally {
            syncing = false;
        }
    };
    sync();
    const expose = (): void => {
        for (const name of EXPOSED) store.link(`${runtime}.${name}`, `${basePath}.${name}`);
    };
    expose();
    /** Anything below the pages may add, move or rename a heading or figure; the writes sync makes change nothing */
    const watched = [childrenPath, `${childrenPath}.$all`];
    store.on(watched, sync);
    queueMicrotask(() => {
        if (!disposed) expose();
    });

    /** While printing, the page's paper and no margin of the browser's own: a sheet in the document's head */
    const beforePrint = (): void => {
        const size = PAPER[text(read('paper'))] ?? PAPER['letter'];
        const sheet = document.createElement('style');
        sheet.setAttribute(PRINT_SHEET, '');
        sheet.textContent = `@page { size: ${size} ${read('orientation') === 'landscape' ? 'landscape' : 'portrait'}; margin: 0; }`;
        document.head.append(sheet);
    };
    const afterPrint = (): void => {
        for (const sheet of Array.from(document.head.querySelectorAll(`style[${PRINT_SHEET}]`))) sheet.remove();
    };
    window.addEventListener('beforeprint', beforePrint);
    window.addEventListener('afterprint', afterPrint);

    const finish = (detail: { ok: true; name: string } | { ok: false; code: string }): void => {
        store.set(`${basePath}.exporting`, false);
        element.dispatchEvent(new CustomEvent('exported', { detail, bubbles: true, composed: true }));
    };
    const exportDocument = async (value: unknown): Promise<void> => {
        if (read('exporting') === true) return;
        store.set(`${basePath}.exporting`, true);
        try {
            const wanted = typeof value === 'string' && value.trim() !== '' ? value.trim() : text(read('_exportName')) || 'Document';
            const name = `${wanted.replace(/[^\p{L}\p{N} ._-]/gu, '').slice(0, 96).trim() || 'Document'}.docx`;
            const style = getComputedStyle(element);
            const token = (name: string): string => style.getPropertyValue(name).trim();
            const node = store.get<unknown>(basePath) as TreeNode;
            const folio = await folioOf({
                node,
                path: basePath,
                title: text(read('_title')),
                fonts: { body: token('--ui-text-body-family'), heading: token('--ui-text-title-family') || token('--ui-text-body-family') },
                colors: {
                    text: hexOf(token('--ui-color-text-base'), '#1f1f1f'),
                    accent: hexOf(token('--ui-color-accent-base'), '#2f5496'),
                    muted: hexOf(token('--ui-color-text-muted'), '#595959')
                },
                picture: (path) => figurePictures.get(path)?.() ?? Promise.resolve(undefined)
            });
            const bytes = writeWordprocessing(folio);
            if (disposed) return;
            const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }));
            const link = document.createElement('a');
            link.href = url;
            link.download = name;
            link.hidden = true;
            element.shadowRoot?.append(link);
            link.click();
            link.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            finish({ ok: true, name });
        } catch {
            finish({ ok: false, code: 'internal' });
        }
    };

    host.commands = {
        print: () => window.print(),
        export: (value) => void exportDocument(value)
    };

    return {
        dispose: () => {
            disposed = true;
            store.off(watched, sync);
            for (const name of EXPOSED) store.unlink(`${runtime}.${name}`);
            window.removeEventListener('beforeprint', beforePrint);
            window.removeEventListener('afterprint', afterPrint);
            afterPrint();
            delete host.commands;
        }
    };
}
