/** A node as the store holds it */
export type TreeNode = Record<string, unknown> & { component?: unknown };

/** One numbered entry of a document: a heading, a figure or a table, with the page it is on */
export interface OutlineEntry {
    kind: 'heading' | 'figure' | 'table';
    level: number;
    number: string;
    text: string;
    /** The number and the text as a contents list shows them: `1.2  Bell's theorem`, `Figure 3. The CHSH test` */
    label: string;
    page: number;
}

/** What `outlineOf` works out: a page's number and section, and the number of each heading and figure, by state path */
export interface Outline {
    pages: { path: string; position: number; section: string }[];
    numbers: { path: string; number: string }[];
    /** Keyed `e1`, `e2`… in document order: keys that are not integer-like, so the order holds */
    entries: Record<string, OutlineEntry>;
}

/** The slots of a page drawn on it but not part of its text: they are never numbered or listed */
export const RUNNING_SLOTS = new Set(['header', 'footer', 'watermark']);

const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const isNode = (value: unknown): value is TreeNode =>
    typeof value === 'object' && value !== null && !Array.isArray(value) && typeof (value as TreeNode).component === 'string';

/**
 * The nodes below `node` in document order, each with its state path: the `children` map in key order and the
 * node-valued properties (slots such as a figure's `content`), depth first. `skip` names slots to leave out
 */
export function* nodesBelow(node: TreeNode, path: string, skip: ReadonlySet<string> = new Set()): Generator<{ node: TreeNode; path: string }> {
    for (const [key, value] of Object.entries(node)) {
        if (skip.has(key)) continue;
        if (key === 'children' && typeof value === 'object' && value !== null && !Array.isArray(value)) {
            for (const [child, item] of Object.entries(value as Record<string, unknown>)) {
                if (!isNode(item)) continue;
                const at = `${path}.children.${child}`;
                yield { node: item, path: at };
                yield* nodesBelow(item, at);
            }
        } else if (isNode(value) && key !== 'children') {
            const at = `${path}.${key}`;
            yield { node: value, path: at };
            yield* nodesBelow(value, at);
        }
    }
}

const levelOf = (value: unknown): number => (value === 2 || value === 3 ? value : 1);

/**
 * Numbers a document: its `page` children in key order get their position (from 1) and section; each `heading`
 * below them that is `numbered` gets an outline number (1, 1.1, 1.1.1), and each `figure` that is `numbered` a number
 * counted apart for figures and tables. A page's section is its own `_section`, else the first level-1 heading on it,
 * else the last one before it. The header, footer and watermark of a page are left out. Pure: it reads only `children`
 */
export function outlineOf(children: unknown, childrenPath: string): Outline {
    const outline: Outline = { pages: [], numbers: [], entries: {} };
    if (typeof children !== 'object' || children === null) return outline;
    const counters = [0, 0, 0];
    let figures = 0;
    let tables = 0;
    let section = '';
    let entry = 0;
    let position = 0;
    for (const [key, page] of Object.entries(children as Record<string, unknown>)) {
        if (!isNode(page) || page.component !== 'page') continue;
        position += 1;
        const pagePath = `${childrenPath}.${key}`;
        let first = '';
        for (const { node, path } of nodesBelow(page, pagePath, RUNNING_SLOTS)) {
            if (node.component === 'heading') {
                const level = levelOf(node['level']);
                let number = '';
                if (node['numbered'] !== false) {
                    counters[level - 1] = (counters[level - 1] ?? 0) + 1;
                    for (let below = level; below < 3; below++) counters[below] = 0;
                    number = counters.slice(0, level).map((count) => String(count === 0 ? 1 : count)).join('.');
                }
                outline.numbers.push({ path, number });
                const words = text(node['_text']);
                const label = number === '' ? words : `${number}  ${words}`;
                if (level === 1 && first === '') first = label;
                if (level === 1) section = label;
                entry += 1;
                outline.entries[`e${entry}`] = { kind: 'heading', level, number, text: words, label, page: position };
            } else if (node.component === 'figure') {
                const table = node['label'] === 'table';
                const numbered = node['numbered'] !== false;
                const count = numbered ? (table ? ++tables : ++figures) : 0;
                const number = numbered ? String(count) : '';
                outline.numbers.push({ path, number });
                if (!numbered) continue;
                const words = text(node['_caption']);
                const tag = text(node[table ? '_table' : '_figure']) || (table ? 'Table {number}' : 'Figure {number}');
                const named = tag.replaceAll('{number}', number);
                entry += 1;
                outline.entries[`e${entry}`] = { kind: table ? 'table' : 'figure', level: 1, number, text: words, label: words === '' ? named : `${named}. ${words}`, page: position };
            }
        }
        const own = text(page['_section']);
        outline.pages.push({ path: pagePath, position, section: own !== '' ? own : first !== '' ? first : section });
    }
    return outline;
}
