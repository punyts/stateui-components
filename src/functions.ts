import type { FunctionCatalog } from '@punyts/stateui-app/core';
import { componentFunctionCatalog } from './functions/catalog.js';
import { FUNCTIONS as EMBEDDED_APP } from './functions/embeddedApp.js';
import { FUNCTIONS as PROPERTY_INSPECTOR } from './functions/propertyInspector.js';
import { FUNCTIONS as RICH_TEXT } from './functions/richText.js';
import { FUNCTIONS as TREE_DIAGRAM } from './functions/treeDiagram.js';

export { componentFunctionCatalog } from './functions/catalog.js';
export type { ComponentFunctions } from './functions/types.js';

/**
 * The catalog of every component's functions, each at `$.components.<component>.functions.<name>`. A component's
 * functions go with the component: a host that installs the library installs this catalog, and none of its functions is
 * turned off on its own. The browser runtime installs each package's share of it instead
 */
export const COMPONENT_FUNCTIONS: FunctionCatalog = componentFunctionCatalog('components', [TREE_DIAGRAM, RICH_TEXT, EMBEDDED_APP, PROPERTY_INSPECTOR]);
