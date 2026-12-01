import type { LogicComputeFunction } from '@punyts/stateui-app/core';
import { fromMarkdown, toMarkdown } from '../shared/richtext/markdown.js';
import type { ComponentFunctions } from './types.js';

/** The GUIDs of `richText`'s Markdown converters */
const FROM_MARKDOWN_ID = '57bb2987-6652-46ba-878c-b00665fac3fa';
const TO_MARKDOWN_ID = '44c25905-0e8c-4a47-b417-df0a4cd5b9a5';

const NUMBER = { type: 'number' } as const;

/** `richText`'s functions: the Markdown converters `fromMarkdown` and `toMarkdown` */
export const FUNCTIONS: ComponentFunctions = {
    entries: [
        {
            id: FROM_MARKDOWN_ID,
            path: '$.components.richText.functions.fromMarkdown',
            kind: 'compute',
            runs: ['server', 'browser'],
            summary: 'Reads Markdown source into a rich-text value: blocks with new keys and order keys, marks and safe links only',
            inputs: {
                type: 'object',
                properties: { source: { type: 'string' }, maxLength: NUMBER },
                required: ['source']
            },
            outputs: { type: 'object', properties: { value: { type: 'object' } } }
        },
        {
            id: TO_MARKDOWN_ID,
            path: '$.components.richText.functions.toMarkdown',
            kind: 'compute',
            runs: ['server', 'browser'],
            summary: 'Writes a rich-text value as CommonMark that fromMarkdown reads back to the same blocks',
            inputs: { type: 'object', properties: { value: { type: 'object' } }, required: ['value'] },
            outputs: { type: 'object', properties: { markdown: { type: 'string' } } }
        }
    ],
    code: {
        [FROM_MARKDOWN_ID]: ((inputs) => {
            const source = typeof inputs['source'] === 'string' ? inputs['source'] : '';
            const maxLength = typeof inputs['maxLength'] === 'number' ? inputs['maxLength'] : undefined;
            return { value: fromMarkdown(source, maxLength === undefined ? {} : { maxLength }) as never };
        }) satisfies LogicComputeFunction,
        [TO_MARKDOWN_ID]: ((inputs) => ({ markdown: toMarkdown(inputs['value']) })) satisfies LogicComputeFunction
    }
};
