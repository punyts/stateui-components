import type { FunctionCode, FunctionEntry } from '@punyts/stateui-app/core';

/**
 * The functions of one component: their entries and their code by GUID. Each component's functions are a module of
 * their own (`src/functions/<component>.ts`), so a runtime package carries only the code of its own components
 */
export interface ComponentFunctions {
    readonly entries: readonly FunctionEntry[];
    readonly code: Readonly<Record<string, FunctionCode>>;
}
