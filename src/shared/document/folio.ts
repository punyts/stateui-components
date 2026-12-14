import type { Block, Caption, FolioDocument, Inline, Running, TableBlock, Wrap } from '@punyts/stateui-folio';
import { WRAPS } from '@punyts/stateui-folio';
import { nodesBelow, outlineOf, RUNNING_SLOTS } from './outline.js';
import type { TreeNode } from './outline.js';

/** A figure's picture as PNG bytes, with its height over its width */
export interface Picture {
    png: Uint8Array;
    aspect: number;
}

/** What `folioOf` needs besides the document node */
export interface FolioInput {
    /** The document node as the store holds it */
    node: TreeNode;
    /** Its state path */
    path: string;
    title: string;
    fonts: { body: string; heading: string };
    colors: { text: string; accent: string; muted: string };
    /** The picture of the figure at a state path, when it draws one */
    picture: (path: string) => Promise<Picture | undefined>;
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const isNode = (value: unknown): value is TreeNode =>
    typeof value === 'object' && value !== null && !Array.isArray(value) && typeof (value as TreeNode).component === 'string';
const childrenOf = (node: TreeNode): [string, TreeNode][] => {
    const children = node['children'];
    if (typeof children !== 'object' || children === null) return [];
    return Object.entries(children as Record<string, unknown>).filter((entry): entry is [string, TreeNode] => isNode(entry[1]));
};

/** The placeholders of a running text that become fields: the page, the page count and the section */
const FIELDS: Readonly<Record<string, Inline>> = { page: { field: 'page' }, count: { field: 'pages' }, pages: { field: 'pages' }, section: { field: 'section' } };

/** A text's words: what it shows filled, else its own text; a text in plural forms gives its `other` form */
function wordsOf(node: TreeNode): string {
    const filled = text(node['filled']);
    if (filled !== '') return filled;
    const own = node['_text'];
    if (typeof own === 'string') return own;
    return typeof own === 'object' && own !== null ? text((own as Record<string, unknown>)['other']) : '';
}

/** A running text as inlines: `{page}`, `{count}` (or `{pages}`) and `{section}` become fields, other placeholders their value */
function inlinesOf(node: TreeNode): Inline[] {
    const source = typeof node['_text'] === 'string' ? (node['_text'] as string) : wordsOf(node);
    const values = typeof node['values'] === 'object' && node['values'] !== null ? (node['values'] as Record<string, unknown>) : {};
    const parts: Inline[] = [];
    let rest = source;
    for (let match = /\{([A-Za-z_][A-Za-z0-9_]*)(:[^}]*)?\}/.exec(rest); match !== null; match = /\{([A-Za-z_][A-Za-z0-9_]*)(:[^}]*)?\}/.exec(rest)) {
        if (match.index > 0) parts.push({ text: rest.slice(0, match.index) });
        const name = match[1] as string;
        const known = FIELDS[name];
        if (known !== undefined) parts.push(known);
        else parts.push({ text: String(values[name] ?? '') });
        rest = rest.slice(match.index + match[0].length);
    }
    if (rest !== '') parts.push({ text: rest });
    return parts;
}

/** The texts of a slot in order (a running header or footer): the first goes at the start of the line, the rest at its end */
function runningOf(slot: unknown, path: string): Running | undefined {
    if (!isNode(slot)) return undefined;
    const texts = [...(slot.component === 'text' ? [{ node: slot, path }] : []), ...nodesBelow(slot, path)].filter(({ node }) => node.component === 'text' || node.component === 'heading');
    if (texts.length === 0) return undefined;
    const [first, ...rest] = texts;
    const end: Inline[] = [];
    rest.forEach(({ node }, index) => {
        if (index > 0) end.push({ text: '   ' });
        end.push(...inlinesOf(node));
    });
    return { start: first === undefined ? [] : inlinesOf(first.node), end };
}

function watermarkOf(slot: unknown, path: string): string | undefined {
    if (!isNode(slot)) return undefined;
    const words = [...(slot.component === 'text' ? [{ node: slot, path }] : []), ...nodesBelow(slot, path)]
        .filter(({ node }) => node.component === 'text')
        .map(({ node }) => wordsOf(node))
        .filter((word) => word !== '');
    return words.length === 0 ? undefined : words.join(' ');
}

/** A table node's header (the column titles) and rows (each record's field values), in the order of its columns */
function tableOf(node: TreeNode, caption?: Caption): TableBlock {
    const columns = typeof node['columns'] === 'object' && node['columns'] !== null ? Object.entries(node['columns'] as Record<string, Record<string, unknown>>) : [];
    const items = node['items'];
    const records = Array.isArray(items) ? items : typeof items === 'object' && items !== null ? Object.values(items as Record<string, unknown>) : [];
    const field = (record: unknown, path: string): string => {
        let value: unknown = record;
        for (const step of path.split('.')) value = typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[step] : undefined;
        return value === undefined || value === null ? '' : typeof value === 'object' ? '' : String(value);
    };
    return {
        kind: 'table',
        header: columns.map(([key, column]) => text(column['_title']) || text(column['_label']) || key),
        rows: records.map((record) => columns.map(([, column]) => field(record, text(column['field'])))),
        ...(caption === undefined ? {} : { caption })
    };
}

/** A column's letters (0 is A) and a cell's address (A1) */
const lettersOf = (column: number): string => {
    let name = '';
    for (let rest = column + 1; rest > 0; rest = Math.floor((rest - 1) / 26)) name = String.fromCharCode(65 + ((rest - 1) % 26)) + name;
    return name;
};
const CELL_ADDRESS = /^([A-Z]{1,2})([1-9][0-9]{0,3})$/;

/**
 * A sheet node's shown sheet as a table: the cells from A1 to the last filled row and column, each its computed value
 * (the sheet's `values`) or else what was typed; a sheet with nothing in it gives no table
 */
function sheetTableOf(node: TreeNode, caption?: Caption): TableBlock | undefined {
    const record = (value: unknown): Record<string, unknown> => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
    const sheets = record(node['sheets']);
    const shown = text(node['shownSheet']) || text(node['activeSheet']);
    const page = record(sheets[shown] ?? Object.values(sheets)[0]);
    const cells = record(page['cells']);
    const values = record(node['values']);
    let bottom = -1;
    let right = -1;
    for (const [address, cell] of Object.entries(cells)) {
        const found = CELL_ADDRESS.exec(address);
        if (found === null || text(record(cell)['input']) === '') continue;
        const letters = found[1] as string;
        const column = [...letters].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0) - 1;
        bottom = Math.max(bottom, Number(found[2]) - 1);
        right = Math.max(right, column);
    }
    if (bottom < 0) return undefined;
    const shownOf = (address: string): string => {
        const value = values[address];
        if (typeof value === 'number' || typeof value === 'boolean' || (typeof value === 'string' && value !== '')) return String(value);
        const input = text(record(cells[address])['input']);
        return input.startsWith('=') ? '' : input.replace(/^'/, '');
    };
    const rowOf = (row: number): string[] => Array.from({ length: right + 1 }, (_unused, column) => shownOf(`${lettersOf(column)}${row + 1}`));
    return {
        kind: 'table',
        header: rowOf(0),
        rows: Array.from({ length: bottom }, (_unused, index) => rowOf(index + 1)),
        ...(caption === undefined ? {} : { caption })
    };
}

/** True for a list whose records are a document's outline: it is written as a table of contents */
function isContents(node: TreeNode): boolean {
    if (node.component !== 'list') return false;
    const items = node['items'];
    if (typeof items !== 'object' || items === null) return false;
    const records = Object.values(items as Record<string, unknown>);
    return records.length > 0 && records.every((record) => typeof record === 'object' && record !== null && 'label' in record && 'page' in record && 'kind' in record);
}

const widthOf = (value: unknown): number => ({ '25%': 0.25, '33%': 1 / 3, '50%': 0.5, '100%': 1 })[text(value)] ?? 0.5;
const wrapOf = (value: unknown): Wrap => ((WRAPS as readonly string[]).includes(text(value)) ? (text(value) as Wrap) : 'inline');
const STYLE_BY_ROLE: Readonly<Record<string, 'title' | 'subtitle' | 'caption' | 'quote'>> = { display: 'title', title: 'title', caption: 'caption' };

/**
 * The document as `writeWordprocessing` takes it: its pages in order, a page break between them, each page's text in
 * document order (headings with their numbers, texts as paragraphs in a style that follows their role, figures with
 * their picture and caption, tables, a sheet's shown sheet as a table of its values, and a list of the outline as a table of contents), the running header, footer
 * and watermark of the first page that has them, and a first page without them when it has none and a later one
 * does. Components it does not know are read for the nodes inside them
 */
export async function folioOf(input: FolioInput): Promise<FolioDocument> {
    const childrenPath = `${input.path}.children`;
    const outline = outlineOf(input.node['children'], childrenPath);
    const numbers = new Map(outline.numbers.map((entry) => [entry.path, entry.number]));
    const pages = childrenOf(input.node).filter(([, page]) => page.component === 'page');
    const blocks: Block[] = [];

    const walk = async (node: TreeNode, path: string): Promise<void> => {
        for (const [key, child] of childrenOf(node)) await visit(child, `${path}.children.${key}`);
    };
    const visit = async (node: TreeNode, path: string): Promise<void> => {
        switch (node.component) {
            case 'heading': {
                const level = node['level'] === 2 || node['level'] === 3 ? node['level'] : 1;
                blocks.push({ kind: 'heading', level, number: numbers.get(path) ?? '', text: text(node['_text']) });
                return;
            }
            case 'text': {
                const element = text(node['element']);
                const words = wordsOf(node);
                if (words === '') return;
                if (/^h[1-3]$/.test(element)) {
                    blocks.push({ kind: 'heading', level: Number(element.slice(1)) as 1 | 2 | 3, number: '', text: words });
                    return;
                }
                const align = text(node['align']);
                const style = STYLE_BY_ROLE[text(node['textRole'])];
                blocks.push({ kind: 'paragraph', text: words, ...(style === undefined ? {} : { style }), ...(align === 'center' || align === 'end' ? { align } : {}) });
                return;
            }
            case 'figure': {
                const number = Number(numbers.get(path) ?? '0');
                const table = node['label'] === 'table';
                const caption: Caption | undefined = number > 0 ? { label: table ? 'Table' : 'Figure', number, text: text(node['_caption']) } : undefined;
                const content = node['content'];
                if (isNode(content) && content.component === 'table') {
                    blocks.push(tableOf(content, caption));
                    return;
                }
                if (isNode(content) && content.component === 'sheet') {
                    const sheet = sheetTableOf(content, caption);
                    if (sheet !== undefined) blocks.push(sheet);
                    return;
                }
                const picture = await input.picture(path);
                const alt = isNode(content) ? text(content['_alt']) || text(content['_label']) : '';
                blocks.push({
                    kind: 'figure',
                    ...(picture === undefined ? {} : { png: picture.png }),
                    width: widthOf(node['width']),
                    aspect: picture?.aspect ?? 0.75,
                    wrap: wrapOf(node['wrap']),
                    side: node['side'] === 'start' ? 'start' : 'end',
                    alt: alt || text(node['_caption']),
                    ...(caption === undefined ? {} : { caption })
                });
                return;
            }
            case 'table':
                blocks.push(tableOf(node));
                return;
            case 'sheet': {
                const sheet = sheetTableOf(node);
                if (sheet !== undefined) blocks.push(sheet);
                return;
            }
            default:
                if (isContents(node)) {
                    const entries = Object.values(node['items'] as Record<string, Record<string, unknown>>)
                        .filter((entry) => entry['kind'] === 'heading')
                        .map((entry) => ({ level: (entry['level'] === 2 || entry['level'] === 3 ? entry['level'] : 1) as 1 | 2 | 3, text: text(entry['label']), page: Number(entry['page']) || 1 }));
                    blocks.push({ kind: 'contents', entries });
                    return;
                }
                for (const [key, value] of Object.entries(node)) {
                    if (key !== 'children' && isNode(value) && !RUNNING_SLOTS.has(key)) await visit(value, `${path}.${key}`);
                }
                await walk(node, path);
        }
    };

    let header: Running | undefined;
    let footer: Running | undefined;
    let watermark: string | undefined;
    let index = 0;
    for (const [key, page] of pages) {
        const path = `${childrenPath}.${key}`;
        if (index > 0) blocks.push({ kind: 'pageBreak' });
        header ??= runningOf(page['header'], `${path}.header`);
        footer ??= runningOf(page['footer'], `${path}.footer`);
        watermark ??= watermarkOf(page['watermark'], `${path}.watermark`);
        await walk(page, path);
        index += 1;
    }
    const [, first] = pages[0] ?? [];
    const plainFirst = first !== undefined && !isNode(first['header']) && !isNode(first['footer']) && (header !== undefined || footer !== undefined);
    const size = text(input.node['paper']);
    const margins = text(input.node['margins']);
    const fontSize = text(input.node['fontSize']);
    return {
        title: input.title,
        size: size === 'a4' || size === 'legal' ? size : 'letter',
        orientation: input.node['orientation'] === 'landscape' ? 'landscape' : 'portrait',
        margins: margins === 'narrow' || margins === 'wide' ? margins : 'normal',
        ...(header === undefined ? {} : { header }),
        ...(footer === undefined ? {} : { footer }),
        ...(watermark === undefined ? {} : { watermark }),
        differentFirst: plainFirst,
        points: fontSize === 'small' ? 10 : fontSize === 'large' ? 12 : 11,
        fonts: input.fonts,
        colors: input.colors,
        blocks
    };
}
