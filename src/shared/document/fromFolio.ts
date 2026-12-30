import type { Block, FolioDocument } from '@punyts/stateui-folio';

/** A node of a document's content, as the app document holds it */
export type ContentNode = { component: string } & Record<string, unknown>;

/** The most pages and the most nodes on one page `documentPagesOf` makes */
export const MAX_IMPORTED_PAGES = 500;
export const MAX_IMPORTED_NODES = 2000;

const ROLE_BY_STYLE: Readonly<Record<string, string>> = { title: 'title', caption: 'caption' };

/** A table block as a table node: its columns keyed c1, c2… with the header as titles, its rows as items keyed r1, r2… */
function tableNode(header: readonly string[], rows: readonly (readonly string[])[]): ContentNode {
    const width = rows.reduce((widest, row) => Math.max(widest, row.length), header.length);
    const keys = Array.from({ length: width }, (_, index) => `c${index + 1}`);
    return {
        component: 'table',
        columns: Object.fromEntries(keys.map((key, index) => [key, { _title: header[index] ?? '', field: key }])),
        items: Object.fromEntries(rows.map((row, index) => [`r${index + 1}`, Object.fromEntries(keys.map((key, column) => [key, row[column] ?? '']))]))
    };
}

function nodeOf(block: Block): ContentNode | undefined {
    switch (block.kind) {
        case 'heading':
            return { component: 'heading', level: block.level, _text: block.text };
        case 'paragraph': {
            const role = block.style === undefined ? undefined : ROLE_BY_STYLE[block.style];
            return {
                component: 'text',
                element: 'p',
                _text: block.text,
                ...(role !== undefined && { textRole: role }),
                ...((block.style === 'quote' || block.style === 'subtitle') && { muted: true }),
                ...(block.align !== undefined && block.align !== 'start' && { align: block.align })
            };
        }
        case 'table': {
            const table = tableNode(block.header, block.rows);
            return block.caption === undefined ? table : { component: 'figure', label: 'table', _caption: block.caption.text, content: table };
        }
        case 'figure':
            // The picture's bytes stay in the file: the figure keeps its description in its caption
            return block.alt === '' && block.caption === undefined
                ? undefined
                : { component: 'figure', _caption: block.caption?.text ?? block.alt, content: { component: 'icon', name: 'photo', size: 'lg' } };
        default:
            return undefined;
    }
}

/**
 * A read document as a `document` component's children: one `page` per stretch between page breaks, keyed page1,
 * page2…, each a flow of headings, paragraphs (`text` with element p, its role from the paragraph's style), tables and
 * figures keyed n1, n2…. A table of contents is left out: the document makes its own outline
 */
export function documentPagesOf(folio: FolioDocument): Record<string, ContentNode> {
    const pages: Record<string, ContentNode>[] = [{}];
    for (const block of folio.blocks) {
        if (block.kind === 'pageBreak') {
            if (pages.length < MAX_IMPORTED_PAGES && Object.keys(pages[pages.length - 1] as object).length > 0) pages.push({});
            continue;
        }
        const node = nodeOf(block);
        const page = pages[pages.length - 1] as Record<string, ContentNode>;
        const count = Object.keys(page).length;
        if (node !== undefined && count < MAX_IMPORTED_NODES) page[`n${count + 1}`] = node;
    }
    return Object.fromEntries(pages.map((children, index) => [`page${index + 1}`, { component: 'page', layout: { type: 'flow' }, children }]));
}
