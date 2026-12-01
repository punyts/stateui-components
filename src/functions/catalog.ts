import type { FunctionCatalog, FunctionCode } from '@punyts/stateui-app/core';
import type { ComponentFunctions } from './types.js';

/**
 * One function catalog of the functions of some components, named `name`. A runtime package builds its own from the
 * functions of its components (`dist/functions/<component>.js`); the code is in the package already (the component
 * calls it), so it loads at once
 */
export function componentFunctionCatalog(name: string, parts: readonly ComponentFunctions[]): FunctionCatalog {
    const code: Record<string, FunctionCode> = {};
    for (const part of parts) Object.assign(code, part.code);
    return Object.freeze({
        name,
        entries: parts.flatMap((part) => part.entries),
        load: (id: string): FunctionCode => {
            const found = code[id];
            if (found === undefined) throw new Error(`${name} has no function ${id}`);
            return found;
        }
    });
}
