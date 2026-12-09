import { describe, expect, it } from 'vitest';
import { fromMarkdown, inlineMarkdown, toMarkdown } from './markdown.js';
import { readRichText } from './model.js';

/** The blocks of a value without keys and orders, for comparing two values */
const shape = (value: unknown) => readRichText(value).map(({ key: _key, order: _order, ...block }) => block);

const SOURCE = [
    '# Opening hours',
    '',
    'Open **every day** except *holidays*; see [the calendar](https://x.example/cal) and `code`.',
    '',
    '- one',
    '- two',
    '    - nested',
    '- [x] done',
    '- [ ] open',
    '',
    '1. first',
    '2. second',
    '',
    '> quoted',
    '',
    '```',
    'let a = 1;',
    '```',
    '',
    '---'
].join('\n');

describe('fromMarkdown', () => {
    it('should read every construct into its block type, marks and links', () => {
        // Act
        const blocks = shape(fromMarkdown(SOURCE));

        // Assert
        expect(blocks).toEqual([
            { type: 'heading', level: 1, runs: [{ text: 'Opening hours' }] },
            {
                type: 'paragraph',
                runs: [
                    { text: 'Open ' },
                    { text: 'every day', marks: ['bold'] },
                    { text: ' except ' },
                    { text: 'holidays', marks: ['italic'] },
                    { text: '; see ' },
                    { text: 'the calendar', link: 'https://x.example/cal' },
                    { text: ' and ' },
                    { text: 'code', marks: ['code'] },
                    { text: '.' }
                ]
            },
            { type: 'bullet', indent: 0, runs: [{ text: 'one' }] },
            { type: 'bullet', indent: 0, runs: [{ text: 'two' }] },
            { type: 'bullet', indent: 1, runs: [{ text: 'nested' }] },
            { type: 'check', indent: 0, checked: true, runs: [{ text: 'done' }] },
            { type: 'check', indent: 0, checked: false, runs: [{ text: 'open' }] },
            { type: 'numbered', indent: 0, runs: [{ text: 'first' }] },
            { type: 'numbered', indent: 0, runs: [{ text: 'second' }] },
            { type: 'quote', runs: [{ text: 'quoted' }] },
            { type: 'code', runs: [{ text: 'let a = 1;' }] },
            { type: 'divider', runs: [] }
        ]);
    });

    it('should read heading levels past 3 as 3, strikethrough in one text, and a hard break as a line break', () => {
        // Act
        const blocks = shape(fromMarkdown('##### deep\n\nnot ~~this~~ one\\\nnext\nsame line'));

        // Assert
        expect(blocks).toEqual([
            { type: 'heading', level: 3, runs: [{ text: 'deep' }] },
            { type: 'paragraph', runs: [{ text: 'not ' }, { text: 'this', marks: ['strike'] }, { text: ' one\nnext same line' }] }
        ]);
    });

    it('should keep no unsafe link and no HTML', () => {
        // Act
        const blocks = shape(fromMarkdown('[bad](javascript:alert(1)) <b>raw</b>'));

        // Assert
        expect(blocks).toHaveLength(1);
        expect(blocks[0]?.runs.every((run) => run.link === undefined)).toBe(true);
        expect(blocks[0]?.runs.map((run) => run.text).join('')).toContain('<b>raw</b>');
    });
});

describe('toMarkdown', () => {
    it('should write Markdown that fromMarkdown reads back to the same blocks', () => {
        // Arrange
        const value = fromMarkdown(SOURCE);

        // Act
        const written = toMarkdown(value);

        // Assert
        expect(shape(fromMarkdown(written))).toEqual(shape(value));
    });

    it('should round-trip text that looks like Markdown syntax as text', () => {
        // Arrange
        const value = {
            blocks: {
                bA: { order: 'a', type: 'paragraph', runs: [{ text: '# not a heading *or* [a link](x) 1. <b>&amp;' }] },
                bB: { order: 'b', type: 'paragraph', runs: [{ text: '2) also not a list | nor a table ~~' }] },
                bC: { order: 'c', type: 'bullet', indent: 0, runs: [{ text: '- dash first' }] }
            }
        };

        // Act
        const back = shape(fromMarkdown(toMarkdown(value)));

        // Assert
        expect(back).toEqual(shape(value));
    });

    it('should write overlapping marks, marked spaces and code with backticks so they read back', () => {
        // Arrange
        const value = {
            blocks: {
                bA: {
                    order: 'a',
                    type: 'paragraph',
                    runs: [
                        { text: 'plain ' },
                        { text: 'bold ', marks: ['bold'] },
                        { text: 'both', marks: ['italic', 'bold'] },
                        { text: ' italic', marks: ['italic'] },
                        { text: ' and ' },
                        { text: 'a`b', marks: ['code'] },
                        { text: ' end' }
                    ]
                }
            }
        };

        // Act
        const back = shape(fromMarkdown(toMarkdown(value)));

        // Assert
        expect(back).toEqual([
            {
                type: 'paragraph',
                runs: [
                    { text: 'plain ' },
                    { text: 'bold', marks: ['bold'] },
                    { text: ' ' },
                    { text: 'both', marks: ['italic', 'bold'] },
                    { text: ' ' },
                    { text: 'italic', marks: ['italic'] },
                    { text: ' and ' },
                    { text: 'a`b', marks: ['code'] },
                    { text: ' end' }
                ]
            }
        ]);
    });

    it('should write a code block with its language and a fence longer than any inside it', () => {
        // Arrange
        const value = { blocks: { bA: { order: 'a', type: 'code', language: 'md', runs: [{ text: '```\ninner\n```' }] } } };

        // Act
        const written = toMarkdown(value);

        // Assert
        expect(written).toBe('````md\n```\ninner\n```\n````');
        expect(shape(fromMarkdown(written))).toEqual([{ type: 'code', runs: [{ text: '```\ninner\n```' }] }]);
    });

    it('should write a link around the runs that share it', () => {
        // Act
        const written = inlineMarkdown([{ text: 'see ' }, { text: 'the ', link: '/help' }, { text: 'guide', marks: ['bold'], link: '/help' }]);

        // Assert
        expect(written).toBe('see [the **guide**](</help>)');
    });
});

describe('tables in Markdown', () => {
    it('should read a GFM table as a table block with its alignment and write it back the same', () => {
        // Arrange
        const source = '| Name | Score |\n| :--- | ---: |\n| **Ada** | 3 |\n| Bo | |';

        // Act
        const value = fromMarkdown(source);
        const [read] = readRichText(value);
        const written = toMarkdown(value);

        // Assert
        expect(read?.type).toBe('table');
        expect(read?.align).toEqual(['left', 'right']);
        expect(read?.rows?.[1]?.cells[0]?.runs).toEqual([{ text: 'Ada', marks: ['bold'] }]);
        expect(written).toBe('| Name | Score |\n| :--- | ---: |\n| **Ada** | 3 |\n| Bo |   |');
        expect(readRichText(fromMarkdown(written)).map(({ key: _key, order: _order, ...rest }) => rest)).toEqual([{ type: 'table', runs: [], align: ['left', 'right'], rows: read?.rows }]);
    });

    it('should write a mention as its text and escape a pipe in a cell', () => {
        // Arrange
        const value = { blocks: { t: { order: 'V', type: 'table', runs: [], rows: [{ cells: [{ runs: [{ text: 'a|b' }] }] }] }, p: { order: 'W', type: 'paragraph', runs: [{ text: '@Ada', mention: 'u1' }] } } };

        // Act
        const written = toMarkdown(value);

        // Assert
        expect(written).toBe('| a\\|b |\n| --- |\n\n@Ada');
    });
});

describe('images in Markdown', () => {
    it('should write an image as its file name with its alt text and its caption as an italic line', () => {
        // Arrange
        const value = { blocks: { a: { order: 'V', type: 'image', file: { type: 'image/png', codec: '', size: 1, name: 'p.png', segments: { s0: { at: 0, bytes: { '@bytes': 'f1'.repeat(32), size: 1 } } } }, alt: 'a [chart]', caption: 'Sales by month' } } };

        // Act
        const text = toMarkdown(value);

        // Assert
        expect(text).toBe(`![a \\[chart\\]](p.png)\n*Sales by month*`);
    });

    it('should make no image from Markdown', () => {
        // Act
        const blocks = shape(fromMarkdown('![a chart](file:f1)'));

        // Assert
        expect(blocks.some((block) => block.type === 'image')).toBe(false);
    });
});
