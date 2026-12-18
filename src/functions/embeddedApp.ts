import { layoutPaths, screenLayout } from '@punyts/stateui-app/document';
import type { ComponentShapes } from '@punyts/stateui-app/document';
import type { LogicComputeFunction } from '@punyts/stateui-app/core';
import type { ComponentFunctions } from './types.js';

/** The GUID of `screenLayout`, kept for its life whatever its path becomes */
const SCREEN_LAYOUT_ID = '3f0b6c52-8d1e-4a7f-9c25-6e4b1d0a7c93';

const OBJECT = { type: 'object' } as const;

/** `embeddedApp`'s function: `screenLayout`, a screen of the document it shares read as a layout tree */
export const FUNCTIONS: ComponentFunctions = {
    entries: [
        {
            id: SCREEN_LAYOUT_ID,
            path: '$.components.embeddedApp.functions.screenLayout',
            kind: 'compute',
            runs: ['server', 'browser'],
            summary: "Reads a screen of an app document as its layout tree (each node's path, key, component, layout, links and children) and lists every node path, for an embeddedApp's measure",
            inputs: {
                type: 'object',
                properties: {
                    document: OBJECT,
                    screen: { type: 'string' },
                    shapes: OBJECT
                },
                required: ['document', 'screen']
            },
            outputs: {
                type: 'object',
                properties: {
                    layout: { type: ['object', 'null'] },
                    paths: { type: 'array', items: { type: 'string' } }
                }
            }
        }
    ],
    code: {
        [SCREEN_LAYOUT_ID]: ((inputs) => {
            const shapes = (typeof inputs['shapes'] === 'object' && inputs['shapes'] !== null ? inputs['shapes'] : {}) as ComponentShapes;
            const layout = typeof inputs['screen'] === 'string' ? screenLayout(inputs['document'], inputs['screen'], shapes) : undefined;
            return { layout: (layout ?? null) as never, paths: layout === undefined ? [] : layoutPaths(layout) };
        }) satisfies LogicComputeFunction
    }
};
