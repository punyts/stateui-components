import { layoutPaths, screenLayout } from '@punyts/stateui-app/document';
import type { ComponentShapes } from '@punyts/stateui-app/document';
import type { LogicComputeFunction } from '@punyts/stateui-app/core';
import type { ComponentFunctions } from './types.js';
import { appThemes, appThemeWrite, THEME_DRILL_WORDS, THEME_LAYER_WORDS, THEME_LAYERS, themeDrill, themeFacetWrite, themeLayers } from '../shared/views/themeLayers.js';
import { viewRead } from '../shared/views/viewRead.js';
import { LOGIC_WORDS, logicNew, logicSaid, logicView, logicWrite } from '../shared/views/logicView.js';
import { STATENET_WORDS, statenetPick, statenetSaid, statenetView } from '../shared/views/statenetView.js';
import { LOCALE_WORDS, localeAct, localeChange, localeSave, localeSaid, localeView } from '../shared/views/localeView.js';
import { COMPONENT_VIEW_WORDS, componentCards, componentDrill, componentPreviewAsk, componentTrial, componentWrite } from '../shared/views/componentsView.js';

/** The GUID of `screenLayout`, kept for its life whatever its path becomes */
const SCREEN_LAYOUT_ID = '3f0b6c52-8d1e-4a7f-9c25-6e4b1d0a7c93';

const VIEW_READ_ID = 'b6d4f1a2-3c8e-4b7d-9a05-2e6f8c1d7b34';
const THEME_LAYERS_ID = '9d3e7b1c-5a2f-4c86-b0e4-1f7a6c3d8e52';
const THEME_DRILL_ID = '2c8f4a6e-1b7d-4e39-a5c2-8d0f3b6e9a14';
const THEME_FACET_WRITE_ID = 'f6a1d3c8-4e2b-4a97-8c5d-0b7e2f9a4c61';
const APP_THEMES_ID = '7b2e9d4a-6c1f-4f83-9a5e-3d8c0b1f7e26';
const APP_THEME_WRITE_ID = 'c4f8a2e6-9d3b-4c71-8e5a-2f6b0d9c3a18';
const COMPONENT_LAYERS_ID = 'e3b7c1d9-2f4a-4e68-9b0c-5a1d7f3e8c42';
const COMPONENT_DRILL_ID = '8a4d2f6c-0e1b-4d93-a7c5-3f9e1b6d2a70';
const COMPONENT_WRITE_ID = '5f1c8e3a-7b2d-4a06-9e4f-1c6a3d8b0e95';
const COMPONENT_PREVIEW_ASK_ID = 'a2c6e0f4-8b3d-4f17-9c6a-5e1b7d3f0a28';
const COMPONENT_TRIAL_ID = 'd9e3b7a1-4c5f-4e82-b6d0-7a2f8c4e1b63';
const LOGIC_VIEW_ID = '4b0f89d7-8840-4c44-91db-3d8b2a353744';
const LOGIC_WRITE_ID = '982fa212-7c13-4a9c-b939-3771fb9e82ae';
const LOGIC_NEW_ID = '38d141fc-cdbb-48be-bd57-395a029edc01';
const LOGIC_SAID_ID = 'd286a327-98f2-4487-aa1e-595c5ff86e98';
const LOCALE_VIEW_ID = '4e9a2c7f-1d6b-4f38-a0e5-8c3b7d1f6a29';
const LOCALE_ACT_ID = 'b1d7f3a9-6c2e-4a85-9f0b-2e8d4c6a1f73';
const LOCALE_CHANGE_ID = '6c3f8b1e-9a4d-4d27-b5e0-7f2a9c1e4b86';
const LOCALE_SAVE_ID = 'e8a5c2f0-3b7d-4e61-8c9a-1d4f6b2e7a05';
const LOCALE_SAID_ID = '0f6b9d3c-2e8a-4b74-a1c5-9e3d7f0b6c12';
const STATENET_VIEW_ID = '7d2c5e91-3f8a-4b06-9e14-6a0d8c3f2b57';
const STATENET_PICK_ID = 'c58e1a3d-0b6f-4e29-8d73-2f9a4c6e1b08';
const STATENET_SAID_ID = '1e9b4f7a-6d2c-4a83-b5f0-8c3e1a7d9f24';

const OBJECT = { type: 'object' } as const;
const ANY = {} as const;
const TEXT = { type: 'string' } as const;
const ARRAY = { type: 'array' } as const;
const FLAG = { type: 'boolean' } as const;
/** An input schema whose properties are all optional: a view's words come as inputs of their own */
const anyInputs = (properties: Record<string, object>) => ({ type: 'object' as const, properties });
/** A compute entry of an editor view's function */
const viewEntry = (id: string, name: string, summary: string, properties: Record<string, object>, outputs: Record<string, object>) => ({
    id,
    path: `$.components.embeddedApp.functions.${name}`,
    kind: 'compute' as const,
    runs: ['browser' as const],
    summary,
    inputs: anyInputs(properties),
    outputs: { type: 'object' as const, properties: outputs }
});
/** Each word an input of text */
const texts = (names: readonly string[]): Record<string, object> => Object.fromEntries(names.map((name) => [name, TEXT]));
const words = (inputs: Readonly<Record<string, unknown>>): Record<string, string> =>
    Object.fromEntries(Object.entries(inputs).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));

/**
 * `embeddedApp`'s functions: `screenLayout`, a screen of the document it shares read as a layout tree, and the reads
 * and writes of the editor's views as pages of their own (docs/design/editor-all-stateui.md, stage 5): `viewRead`,
 * `themeLayers`, `themeDrill`, `themeFacetWrite`, `appThemes` and `appThemeWrite`; the Components view's `componentCards`,
 * `componentDrill` and `componentWrite` (docs/design/components-view.md); the Logic view's `logicView`, `logicWrite`, `logicNew` and `logicSaid`; the Locale view's `localeView`, `localeAct`,
 * `localeChange`, `localeSave` and `localeSaid`; the Statenet view's `statenetView`, `statenetPick` and `statenetSaid`
 */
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
        },
        viewEntry(VIEW_READ_ID, 'viewRead', 'Makes a view read request from the inputs that have a value, or null while app has none; a stamp input reads again', { app: TEXT, stale: { type: 'number' }, theme: TEXT, name: TEXT }, { request: { type: ['object', 'null'] } }),
        viewEntry(
            THEME_LAYERS_ID,
            'themeLayers',
            "Makes the editor's Theme view's layers from the theme read: for each layer (themes and each kind of facet) its cards, each the values it draws and a note of what it names or what names it, and each layer's title with its count",
            { read: ANY, ...texts(THEME_LAYER_WORDS) },
            { ...Object.fromEntries(THEME_LAYERS.map(([layer]) => [layer, OBJECT])), titles: OBJECT }
        ),
        viewEntry(
            THEME_DRILL_ID,
            'themeDrill',
            "Opens one theme of the editor's Theme view from the theme read: its title and note, the card of each of its parts drawn from its own values, and for the part open the facets of that kind to choose from and the one it holds",
            { read: ANY, chosen: TEXT, part: TEXT, ...texts(THEME_DRILL_WORDS) },
            { title: TEXT, note: TEXT, parts: OBJECT, partTitle: TEXT, options: OBJECT, choice: TEXT, noPart: { type: 'boolean' } }
        ),
        viewEntry(
            THEME_FACET_WRITE_ID,
            'themeFacetWrite',
            "Makes the write of a facet chosen in the Theme view's edit panel, at the theme's revision, when it is another than the theme holds; null otherwise",
            { app: TEXT, read: ANY, chosen: TEXT, part: TEXT, choice: TEXT },
            { request: { type: ['object', 'null'] } }
        ),
        viewEntry(
            APP_THEMES_ID,
            'appThemes',
            "Makes the editor rail's Themes panel from the theme read: every theme of the workspace, the app's own first with its default, and the choices of the theme the screens show",
            { read: ANY, shown: TEXT, isDefault: TEXT, include: TEXT, takeOut: TEXT },
            { rows: { type: 'array' }, shownOptions: OBJECT, shownName: TEXT, shownKey: TEXT }
        ),
        viewEntry(
            APP_THEME_WRITE_ID,
            'appThemeWrite',
            "Makes the write of the editor rail's Themes panel: a theme made the default, or taken in or out of the app, when it still applies; null otherwise",
            { app: TEXT, read: ANY, makeDefault: TEXT, toggle: TEXT },
            { request: { type: ['object', 'null'] } }
        ),
        viewEntry(
            COMPONENT_LAYERS_ID,
            'componentCards',
            "Makes the editor's Components view's board from its reads: the chosen category's components, built in, the library's, the universal org's and the workspace's, each marked with where it comes from and placed in a lane and a row (as many lanes as asked), the filter applied, with each category's title and count and the board's size",
            { read: ANY, library: ANY, layer: TEXT, filter: ANY, names: { type: 'boolean' }, lanes: {}, previews: ANY, ...texts(COMPONENT_VIEW_WORDS) },
            { cards: OBJECT, titles: OBJECT, title: TEXT, empty: { type: 'boolean' }, some: { type: 'boolean' }, columns: OBJECT, theme: OBJECT }
        ),
        viewEntry(
            COMPONENT_DRILL_ID,
            'componentDrill',
            "Opens one of the owner's components in the editor's Components view: its tree as JSON, its search fields, its exposed paths, what uses it and whether it can be deleted",
            { read: ANY, chosen: TEXT, library: ANY, ...texts(COMPONENT_VIEW_WORDS) },
            { found: { type: 'boolean' }, own: { type: 'boolean' }, notOwn: { type: 'boolean' }, title: TEXT, note: TEXT, tree: TEXT, summary: TEXT, category: TEXT, purposes: TEXT, scope: TEXT, exposes: OBJECT, used: TEXT, noDelete: { type: 'boolean' } }
        ),
        viewEntry(
            COMPONENT_PREVIEW_ASK_ID,
            'componentPreviewAsk',
            "Makes the read of the previews of the Components view's cards on screen at the board's pan and zoom; null with none, or zoomed out to names",
            { app: TEXT, cards: ANY, view: ANY, names: { type: 'boolean' } },
            { request: { type: ['object', 'null'] } }
        ),
        viewEntry(
            COMPONENT_TRIAL_ID,
            'componentTrial',
            "Draws the component opened in the Components view with the settings as the person set them",
            { focus: ANY, settings: ANY },
            { node: {}, none: { type: 'boolean' }, noSettings: { type: 'boolean' } }
        ),
        viewEntry(
            COMPONENT_WRITE_ID,
            'componentWrite',
            "Makes the Components view's write the person asked for (create, details, tree or delete) at the component's revision as read; null while nothing is asked or the tree typed is not JSON",
            { app: TEXT, read: ANY, chosen: TEXT, go: TEXT, form: ANY, layer: TEXT },
            { request: { type: ['object', 'null'] } }
        )
,
        viewEntry(LOGIC_VIEW_ID, 'logicView', "Makes the editor's Logic view from the logic read: a card per unit in its lane and a line per handler of the screens", { read: ANY, chosen: TEXT, redraw: { type: 'number' }, ...texts(LOGIC_WORDS) }, {
            units: ARRAY, handlers: ARRAY, hasUnits: FLAG, noHandlers: FLAG
        }),
        viewEntry(LOGIC_WRITE_ID, 'logicWrite', "Makes the Logic view's write of a unit moved to the other lane or deleted, with its Undo step, or says why a move is refused", { app: TEXT, read: ANY, cards: ANY, deleting: TEXT, go: TEXT, ...texts(LOGIC_WORDS) }, {
            request: { type: ['object', 'null'] }, refusal: TEXT, question: TEXT
        }),
        viewEntry(LOGIC_NEW_ID, 'logicNew', "Says the group and name of the Logic view's new unit as typed, or why it cannot be made", { read: ANY, kind: TEXT, typed: TEXT, ...texts(LOGIC_WORDS) }, { group: TEXT, name: TEXT, refusal: TEXT }),
        viewEntry(LOGIC_SAID_ID, 'logicSaid', "Says the Logic view's line: saving, saved, or why a write, a move or a new unit was refused", { write: ANY, writeError: ANY, mine: TEXT, mineAt: { type: 'number' }, outside: ANY, ...texts(LOGIC_WORDS) }, {
            status: TEXT, refusal: TEXT, noRefusal: FLAG, refusalOpen: FLAG
        }),
        viewEntry(LOCALE_VIEW_ID, 'localeView', "Makes the editor's Locale view from the locale read and the choice: the languages with their counts, the choices, the rows of texts shown and the choices as they settle", { read: ANY, pick: ANY, board: TEXT, ...texts(LOCALE_WORDS) }, {
            languages: ARRAY, addOptions: OBJECT, noOther: FLAG, defaultOptions: OBJECT, stale: TEXT, noStale: FLAG, languageOptions: OBJECT, whereOptions: OBJECT, rows: ARRAY,
            hasRows: FLAG, noRows: FLAG, empty: TEXT, noMore: FLAG, linked: TEXT, noLinked: FLAG, previewOptions: OBJECT, settled: OBJECT
        }),
        viewEntry(LOCALE_ACT_ID, 'localeAct', "Says what the Locale view's Add and Remove do: the languages held, the one Add adds or why it is refused, and the question that confirms a removal", { read: ANY, pick: ANY, removing: TEXT, ...texts(LOCALE_WORDS) }, {
            held: ARRAY, addCode: { type: ['string', 'null'] }, addRefusal: TEXT, addedWith: ARRAY, removeHeld: FLAG, addedWithout: ARRAY, removeQuestion: TEXT, removeFor: TEXT
        }),
        viewEntry(LOCALE_CHANGE_ID, 'localeChange', "Makes the Locale view's change of the app the person asked for (remove a language, make one the default, remove the stale translations); null while none is asked", { app: TEXT, read: ANY, pick: ANY, go: TEXT, removing: TEXT }, { request: { type: ['object', 'null'] } }),
        viewEntry(LOCALE_SAVE_ID, 'localeSave', "Makes the Locale view's save of the translations typed that differ from the app's; null while none differs", { app: TEXT, read: ANY, typed: ANY, language: TEXT, retry: { type: 'number' } }, { request: { type: ['object', 'null'] } }),
        viewEntry(LOCALE_SAID_ID, 'localeSaid', "Says the Locale view's line: saving, saved, or why a change or an added language was refused, in the person's words", { save: ANY, saveError: ANY, change: ANY, changeError: ANY, addRefusal: TEXT, addAt: { type: 'number' }, pick: ANY, read: ANY, ...texts(LOCALE_WORDS) }, { status: TEXT, refusal: TEXT, noRefusal: FLAG, refusalOpen: FLAG }),
        viewEntry(STATENET_VIEW_ID, 'statenetView', "Makes the editor's Statenet view from the graph read: the tree's cards shown, a pill per branch with parts left out, and the links between them", { read: ANY, opened: TEXT, made: ARRAY, ...texts(STATENET_WORDS) }, { nodes: ARRAY, links: ARRAY }),
        viewEntry(STATENET_PICK_ID, 'statenetPick', "Says what the Statenet view's card chosen asks: open it at the side, close the side, or show a branch's parts", { selected: TEXT, opened: TEXT }, { open: { type: ['string', 'null'] }, toggle: { type: ['string', 'null'] } }),
        viewEntry(STATENET_SAID_ID, 'statenetSaid', "Says the Statenet view's line: what the editor said last of a change at the side, or why the tree could not be read", { outside: ANY, readStatus: ANY, readError: ANY, ...texts(STATENET_WORDS) }, { status: TEXT, noStatus: FLAG, refusal: TEXT, noRefusal: FLAG, refusalOpen: FLAG })
    ],
    code: {
        [STATENET_VIEW_ID]: ((inputs) => statenetView(inputs['read'], inputs['opened'], inputs['made'], words(inputs)) as never) satisfies LogicComputeFunction,
        [STATENET_PICK_ID]: ((inputs) => statenetPick(inputs['selected'], inputs['opened'])) satisfies LogicComputeFunction,
        [STATENET_SAID_ID]: ((inputs) => statenetSaid(inputs['outside'], inputs['readStatus'], inputs['readError'], words(inputs))) satisfies LogicComputeFunction,
        [LOGIC_VIEW_ID]: ((inputs) => logicView(inputs['read'], inputs['chosen'], inputs['redraw'], words(inputs))) satisfies LogicComputeFunction,
        [LOGIC_WRITE_ID]: ((inputs) => logicWrite(inputs['app'], inputs['read'], inputs['cards'], inputs['deleting'], inputs['go'], words(inputs))) satisfies LogicComputeFunction,
        [LOGIC_NEW_ID]: ((inputs) => logicNew(inputs['read'], inputs['kind'], inputs['typed'], words(inputs))) satisfies LogicComputeFunction,
        [LOGIC_SAID_ID]: ((inputs) => logicSaid(inputs['write'], inputs['writeError'], inputs['mine'], inputs['mineAt'], inputs['outside'], words(inputs))) satisfies LogicComputeFunction,
        [LOCALE_VIEW_ID]: ((inputs) => localeView(inputs['read'], inputs['pick'], inputs['board'], words(inputs)) as never) satisfies LogicComputeFunction,
        [LOCALE_ACT_ID]: ((inputs) => localeAct(inputs['read'], inputs['pick'], inputs['removing'], words(inputs)) as never) satisfies LogicComputeFunction,
        [LOCALE_CHANGE_ID]: ((inputs) => ({ request: localeChange(inputs['app'], inputs['read'], inputs['pick'], inputs['go'], inputs['removing']) })) satisfies LogicComputeFunction,
        [LOCALE_SAVE_ID]: ((inputs) => ({ request: localeSave(inputs['app'], inputs['read'], inputs['typed'], inputs['language'], inputs['retry']) })) satisfies LogicComputeFunction,
        [LOCALE_SAID_ID]: ((inputs) => localeSaid(inputs['save'], inputs['saveError'], inputs['change'], inputs['changeError'], inputs['addRefusal'], inputs['addAt'], inputs['pick'], inputs['read'], words(inputs))) satisfies LogicComputeFunction,
        [VIEW_READ_ID]: ((inputs) => ({ request: viewRead(inputs) as never })) satisfies LogicComputeFunction,
        [THEME_LAYERS_ID]: ((inputs) => themeLayers(inputs['read'], words(inputs))) satisfies LogicComputeFunction,
        [THEME_DRILL_ID]: ((inputs) => themeDrill(inputs['read'], inputs['chosen'], inputs['part'], words(inputs))) satisfies LogicComputeFunction,
        [APP_THEMES_ID]: ((inputs) => appThemes(inputs['read'], inputs['shown'], words(inputs))) satisfies LogicComputeFunction,
        [APP_THEME_WRITE_ID]: ((inputs) => ({ request: appThemeWrite(inputs['app'], inputs['read'], inputs['makeDefault'], inputs['toggle']) })) satisfies LogicComputeFunction,
        [COMPONENT_LAYERS_ID]: ((inputs) => componentCards(inputs['read'], inputs['library'], inputs['layer'], inputs['filter'], words(inputs), inputs['names'], inputs['lanes'], inputs['previews'])) satisfies LogicComputeFunction,
        [COMPONENT_DRILL_ID]: ((inputs) => componentDrill(inputs['read'], inputs['chosen'], words(inputs), inputs['library'])) satisfies LogicComputeFunction,
        [COMPONENT_PREVIEW_ASK_ID]: ((inputs) => ({ request: componentPreviewAsk(inputs['app'], inputs['cards'], inputs['view'], inputs['names']) })) satisfies LogicComputeFunction,
        [COMPONENT_TRIAL_ID]: ((inputs) => componentTrial(inputs['focus'], inputs['settings'])) satisfies LogicComputeFunction,
        [COMPONENT_WRITE_ID]: ((inputs) => ({ request: componentWrite(inputs['app'], inputs['read'], inputs['chosen'], inputs['go'], inputs['form'], inputs['layer']) })) satisfies LogicComputeFunction,
        [THEME_FACET_WRITE_ID]: ((inputs) => ({ request: themeFacetWrite(inputs['app'], inputs['read'], inputs['chosen'], inputs['part'], inputs['choice']) })) satisfies LogicComputeFunction,
        [SCREEN_LAYOUT_ID]: ((inputs) => {
            const shapes = (typeof inputs['shapes'] === 'object' && inputs['shapes'] !== null ? inputs['shapes'] : {}) as ComponentShapes;
            const layout = typeof inputs['screen'] === 'string' ? screenLayout(inputs['document'], inputs['screen'], shapes) : undefined;
            return { layout: (layout ?? null) as never, paths: layout === undefined ? [] : layoutPaths(layout) };
        }) satisfies LogicComputeFunction
    }
};
