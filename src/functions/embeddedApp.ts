import { layoutPaths, screenLayout } from '@punyts/stateui-app/document';
import type { ComponentShapes } from '@punyts/stateui-app/document';
import type { LogicComputeFunction } from '@punyts/stateui-app/core';
import type { ComponentFunctions } from './types.js';
import { appThemes, appThemeWrite, THEME_DRILL_WORDS, THEME_LAYER_WORDS, THEME_LAYERS, themeDrill, themeFacetWrite, themeLayers } from '../shared/views/themeLayers.js';
import { viewRead } from '../shared/views/viewRead.js';
import { LOGIC_WORDS, logicNew, logicSaid, logicView, logicWrite } from '../shared/views/logicView.js';
import { STATENET_WORDS, statenetPick, statenetSaid, statenetView } from '../shared/views/statenetView.js';
import { sideAct, sideMade, sideReads, sideSaid, sideShow } from '../shared/views/sidePanel.js';
import { sideUnit } from '../shared/views/sideUnit.js';
import { budgetShown, chatFocusOut, chatFocusShown, chatFold, chatSend, chatShown } from '../shared/views/editorChat.js';
import { frameShown, hintShown } from '../shared/views/editorFrame.js';
import { keptModel, keptReads, openShown } from '../shared/views/editorPlace.js';
import { addressShown, addressStep } from '../shared/views/editorAddress.js';
import { canvasShown } from '../shared/views/editorCanvas.js';
import { liveFollow, liveNodeShown, livePartData, liveShown, liveUnitAsk } from '../shared/views/editorLive.js';
import { codeShown, codeStep } from '../shared/views/editorCode.js';
import { boardShown, boardStep } from '../shared/views/boardView.js';
import { INSPECT_WORDS, inspectCrumb, inspectRead } from '../shared/views/inspectView.js';
import { codeAnswers, localeRead, logicRead } from '../shared/views/viewReads.js';
import { WRITE_WORDS, inspectShown, inspectStep } from '../shared/views/inspectWrites.js';
import { blocksShown, blocksStep } from '../shared/views/blocksView.js';
import { askRows, branchRows, mountRows, shareRows, sheetAct, sheetSaid, SHEET_WRITES } from '../shared/views/editorSheets.js';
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
const SIDE_WORDS_ID = '3a7e1c95-4d2b-4f60-8b19-6e5c0a2d7f43';
const SIDE_READS_ID = 'b8d2f604-7a1e-4c39-95b7-1f4e8a3c6d20';
const SIDE_SHOW_ID = '5e0c7a3b-9f14-4d86-a2e5-8b6d1c4f0e97';
const SIDE_ACT_ID = 'd47a1e9c-2b6f-4083-9c5d-3a8e7f1b0c64';
const SIDE_SAID_ID = '0c9f3e6a-5d71-4b2e-8f04-7a1d9c5e3b82';
const SIDE_MADE_ID = '9a5b2d70-e3c8-4f16-b4a9-2d7e0c8f1a35';
const SIDE_UNIT_ID = '6f3d8b1a-c0e4-4a57-9d26-5b1e7c3a9f08';
const SHARE_ROWS_ID = '2d8e5b17-4c9a-4f03-b6e1-7a3c0d9f5e28';
const BRANCH_ROWS_ID = 'a6f0c3e9-1b5d-4a72-8e4c-9d2b7f1a0c56';
const MOUNT_ROWS_ID = '5c1a9e7d-3f6b-4d28-a0e5-2b8d4c7f9a13';
const ASK_ROWS_ID = 'e7b3d0a5-8c2f-4e19-9b6d-4a1f3c8e2d70';
const SHEET_ACT_ID = '1f6c4a8e-d2b9-4c57-a3e0-6b9d5f2c8a41';
const SHEET_SAID_ID = '8d2a6f0c-5e3b-4b91-9c7a-0f4e1d6b3a85';
const CHAT_FOLD_ID = '4b7e2c90-6a1d-4f38-b5c2-e9d03a8f1b64';
const CHAT_SHOWN_ID = 'c3f81a5d-0e7b-4269-8d4a-17b6e2c9f053';
const CHAT_SEND_ID = '9a05d6e2-b84c-4f17-a3e9-5c2d1b7f6084';
const CHAT_FOCUS_SHOWN_ID = '61e4b8a3-2d9f-4c05-97b1-ad3e5f0c8247';
const CHAT_FOCUS_OUT_ID = 'f2a9c047-7b3e-41d6-8e52-3c6d9b0a1f75';
const BUDGET_SHOWN_ID = '0d8b3e6f-4a12-49c7-b6e0-8f5a2c1d9e36';
const FRAME_SHOWN_ID = '5e2c8a17-9d4b-4f60-a3e8-b1c7d6f0e942';
const HINT_SHOWN_ID = 'a7d03f5b-2e6c-48a1-9f74-c5b8e1d2063a';
const OPEN_SHOWN_ID = 'c41f6e2a-8b3d-4a95-b07c-2d9e5f1a8c36';
const KEPT_MODEL_ID = '9b6e1d4c-3a7f-4e82-b5d0-f8c2a6e17b93';
const KEPT_READS_ID = '2f8a5c3e-6d1b-4c79-a0e4-b3d7f9e2c158';
const ADDRESS_STEP_ID = '82055102-8c68-4223-893b-fb7038cbe9fa';
const ADDRESS_SHOWN_ID = '6f170d33-e3aa-4451-8f26-d2ecf27f964e';
const CANVAS_SHOWN_ID = 'b3d5f0a2-7c41-4e8e-9a6d-2f18c0e95b47';
const LIVE_SHOWN_ID = 'a85bf88b-1069-4d88-9bba-002e1905e3ce';
const LIVE_FOLLOW_ID = '4ffcd39e-d77e-4ee3-80f8-d4e5b901bf5c';
const LIVE_NODE_SHOWN_ID = 'cd140193-c38a-4d89-9d66-f6ce51b7674a';
const LIVE_PART_DATA_ID = '11dfa770-325c-4ed3-8143-1ba972dd6d8f';
const LIVE_UNIT_ASK_ID = '27dbbfc0-ff34-4ef2-a9b1-f8d79c22c5c0';
const CODE_STEP_ID = '730bf111-922c-4b68-8f9f-c37e1f85a1d3';
const CODE_SHOWN_ID = 'f48ca800-dabd-4f78-a6b9-7e49d2b45fc9';
const BOARD_STEP_ID = '57e7d776-890c-4428-89ea-c2a52ffa5699';
const BOARD_SHOWN_ID = '8bd92c62-11c2-4d8a-a09f-5ab10773033a';
const INSPECT_READ_ID = '205bb547-6078-48e0-8a8a-b34ec2189fbe';
const LOCALE_READ_ID = '98313424-a33f-4351-865c-423828ec1bb1';
const LOGIC_READ_ID = '90a0879f-55c0-4154-be34-d7a0c8c6ca9e';
const CODE_ANSWERS_ID = '119d0fd4-6ea8-4a9b-b6ac-e872d2bce3ee';
const INSPECT_CRUMB_ID = '6ef32692-1783-4025-bb40-6e9d0c85081b';
const INSPECT_STEP_ID = 'b3c8e1f4-5a27-4d90-8e6b-1f2a7c9d4e05';
const INSPECT_SHOWN_ID = '4e9a2d7c-8b15-4f63-a0d8-c5e1b3f7a296';
const BLOCKS_STEP_ID = 'd71c4a92-3e58-4b06-9f2d-8a5c1e7b3f40';
const BLOCKS_SHOWN_ID = '5a0e8c3d-7f14-4b92-a6c1-e2d9b4f8073a';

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

/** The words gathered by `sideWords`, as one input */
const wordsOf = (inputs: Readonly<Record<string, unknown>>): Record<string, string> =>
    typeof inputs['words'] === 'object' && inputs['words'] !== null ? words(inputs['words'] as Record<string, unknown>) : {};

/**
 * `embeddedApp`'s functions: `screenLayout`, a screen of the document it shares read as a layout tree, and the reads
 * and writes of the editor's views as pages of their own (docs/design/editor-all-stateui.md, stage 5): `viewRead`,
 * `themeLayers`, `themeDrill`, `themeFacetWrite`, `appThemes` and `appThemeWrite`; the Components view's `componentCards`,
 * `componentDrill` and `componentWrite` (docs/design/components-view.md); the Logic view's `logicView`, `logicWrite`, `logicNew` and `logicSaid`; the Locale view's `localeView`, `localeAct`,
 * `localeChange`, `localeSave` and `localeSaid`; the Statenet view's `statenetView`, `statenetPick` and `statenetSaid`; the side panel's `sideWords`,
 * `sideReads`, `sideShow`, `sideAct`, `sideSaid`, `sideMade` and `sideUnit`; the editor's sheets' `shareRows`, `branchRows`,
 * `mountRows`, `askRows`, `sheetAct` and `sheetSaid`; the chat's `chatFold`, `chatShown`, `chatSend`,
 * `chatFocusShown`, `chatFocusOut` and `budgetShown`; the frame's `frameShown` and `hintShown`; the address's `openShown`, `addressStep` and `addressShown`; the canvas's `canvasShown`; the live app's `liveShown`, `liveFollow`, `liveNodeShown`, `livePartData` and `liveUnitAsk`; the screens board's `boardStep` and `boardShown`; the inspector's `inspectRead`, `inspectCrumb`, `inspectStep` and `inspectShown`; the Blocks modal's and placing's `blocksStep` and `blocksShown`; the views' reads in the page, `localeRead`, `logicRead` and `codeAnswers`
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
        viewEntry(LOGIC_SAID_ID, 'logicSaid', "Says the Logic view's line: saving, saved, or why a write, a move or a new unit was refused", { write: ANY, writeError: ANY, mine: TEXT, mineAt: { type: 'number' }, ...texts(LOGIC_WORDS) }, {
            status: TEXT, refusal: TEXT, noRefusal: FLAG, refusalOpen: FLAG
        }),
        viewEntry(LOCALE_VIEW_ID, 'localeView', "Makes the editor's Locale view from the locale read and the choice: the languages with their counts, the choices, the rows of texts shown and the choices as they settle", { read: ANY, pick: ANY, board: TEXT, ...texts(LOCALE_WORDS) }, {
            languages: ARRAY, addOptions: OBJECT, noOther: FLAG, defaultOptions: OBJECT, stale: TEXT, noStale: FLAG, languageOptions: OBJECT, whereOptions: OBJECT, rows: ARRAY,
            hasRows: FLAG, noRows: FLAG, empty: TEXT, noMore: FLAG, linked: TEXT, noLinked: FLAG, previewOptions: OBJECT, settled: OBJECT
        }),
        viewEntry(LOCALE_ACT_ID, 'localeAct', "Says what the Locale view's Add and Remove do: the languages held, the one Add adds or why it is refused, and the question that confirms a removal", { read: ANY, pick: ANY, removing: TEXT, ...texts(LOCALE_WORDS) }, {
            held: ARRAY, addCode: { type: ['string', 'null'] }, addRefusal: TEXT, addedWith: ARRAY, removeHeld: FLAG, addedWithout: ARRAY, removeQuestion: TEXT, removeFor: TEXT
        }),
        viewEntry(LOCALE_CHANGE_ID, 'localeChange', "Makes the Locale view's change of the app the person asked for (remove a language, make one the default, remove the stale translations); null while none is asked; one asked again after a conflict carries the stamp `retry`", { app: TEXT, read: ANY, pick: ANY, go: TEXT, removing: TEXT, retry: { type: 'number' } }, { request: { type: ['object', 'null'] } }),
        viewEntry(LOCALE_SAVE_ID, 'localeSave', "Makes the Locale view's save of the translations typed that differ from the app's; null while none differs", { app: TEXT, read: ANY, typed: ANY, language: TEXT, retry: { type: 'number' }, removing: TEXT }, { request: { type: ['object', 'null'] } }),
        viewEntry(LOCALE_SAID_ID, 'localeSaid', "Says the Locale view's line: saving, saved, or why a change or an added language was refused, in the person's words", { save: ANY, saveError: ANY, change: ANY, changeError: ANY, addRefusal: TEXT, addAt: { type: 'number' }, pick: ANY, read: ANY, ...texts(LOCALE_WORDS) }, { status: TEXT, refusal: TEXT, noRefusal: FLAG, refusalOpen: FLAG }),
        viewEntry(STATENET_VIEW_ID, 'statenetView', "Makes the editor's Statenet view from the graph read: the tree's cards shown, a pill per branch with parts left out, and the links between them", { read: ANY, opened: TEXT, made: ARRAY, ...texts(STATENET_WORDS) }, { nodes: ARRAY, links: ARRAY }),
        viewEntry(STATENET_PICK_ID, 'statenetPick', "Says what the Statenet view's card chosen asks: open it at the side, close the side, or show a branch's parts", { selected: TEXT, opened: TEXT }, { open: { type: ['string', 'null'] }, toggle: { type: ['string', 'null'] } }),
        viewEntry(STATENET_SAID_ID, 'statenetSaid', "Says the Statenet view's line: why the tree could not be read", { readStatus: ANY, readError: ANY, ...texts(STATENET_WORDS) }, { status: TEXT, noStatus: FLAG, refusal: TEXT, noRefusal: FLAG, refusalOpen: FLAG }),
        // Its inputs are the side's words, as many as it says: a schema without properties takes any input
        { ...viewEntry(SIDE_WORDS_ID, 'sideWords', "Gathers the side panel's words, each an input named for its key, into one object the side's other functions read", {}, { words: OBJECT }), inputs: OBJECT },
        viewEntry(SIDE_READS_ID, 'sideReads', "Says what the side panel reads for the node of Statenet's tree it opened: the part or the running state it shows, or the screen it goes to", { app: TEXT, open: ANY, graph: ANY, again: { type: 'number' } }, {
            part: { type: ['object', 'null'] }, state: { type: ['object', 'null'] }, go: { type: ['object', 'null'] }
        }),
        viewEntry(SIDE_SHOW_ID, 'sideShow', "Makes what the side panel shows, by namespace: the editor of the node of Statenet's tree opened or added to, or the logic unit open", {
            open: ANY, graph: ANY, read: ANY, state: ANY, tried: ANY, chose: ANY, unitState: ANY, words: OBJECT
        }, { part: OBJECT, links: OBJECT, form: OBJECT, unit: OBJECT, code: OBJECT, dataset: OBJECT, model: OBJECT, connection: OBJECT }),
        viewEntry(SIDE_ACT_ID, 'sideAct', "Says what a button of the side panel asks for: a write of the app, a part or the screens, a new app, a question first, somewhere to go or why nothing is sent", { act: ANY, confirmed: { type: 'number' }, words: OBJECT }, {
            appWrite: { type: ['object', 'null'] }, partWrite: { type: ['object', 'null'] }, screenWrite: { type: ['object', 'null'] }, newApp: { type: ['object', 'null'] }, ask: { type: ['object', 'null'] }, go: { type: ['object', 'null'] }, note: { type: ['object', 'null'] }, after: { type: ['object', 'null'] }
        }),
        viewEntry(SIDE_SAID_ID, 'sideSaid', "Says the side panel's line: saving, saved, or why a write was refused or nothing was sent", { event: ANY, note: ANY, words: OBJECT }, { status: TEXT, noStatus: FLAG, refusal: TEXT, noRefusal: FLAG, refusalOpen: FLAG }),
        viewEntry(SIDE_MADE_ID, 'sideMade', "Adds the part a write of the side made to those made this visit, so Statenet draws it", { made: ARRAY, done: ANY }, { next: ARRAY }),
        viewEntry(SIDE_UNIT_ID, 'sideUnit', "Applies an edit of the logic unit open at the side to its state (a line chosen, added, moved or removed, JSON, a save checked and asked for, a refusal) and draws it", { base: ANY, edit: ANY, words: OBJECT }, {
            unit: OBJECT, request: { type: ['object', 'null'] }
        }),
        viewEntry(SHARE_ROWS_ID, 'shareRows', "Makes the Share sheet's links from what its route answered, and whether the app is in an org and open to it", { read: ANY, words: OBJECT }, { links: OBJECT, notInOrg: FLAG, orgOpen: FLAG }),
        viewEntry(BRANCH_ROWS_ID, 'branchRows', "Makes the Share sheet's branch shares and the people of the org to share with from what its route answered", { read: ANY, words: OBJECT }, { branches: OBJECT, people: OBJECT, first: TEXT, noPeople: FLAG, hasPeople: FLAG }),
        viewEntry(MOUNT_ROWS_ID, 'mountRows', "Makes the Mounts sheet's layers, the shares that may be mounted and the order of those that move", { read: ANY, words: OBJECT }, { layers: OBJECT, mountable: OBJECT, order: ARRAY }),
        viewEntry(ASK_ROWS_ID, 'askRows', "Makes the Connections or Shared data panel's rows, each with what pressing it asks the agent, its line and the page that manages them", { read: ANY, words: OBJECT }, { rows: OBJECT, status: TEXT, noStatus: FLAG, manage: TEXT, cannotManage: FLAG }),
        viewEntry(SHEET_ACT_ID, 'sheetAct', "Says what a press of the editor's sheets asks for: a request of its route, a question first, somewhere to go or a line", { act: ANY, confirmed: { type: 'number' }, words: OBJECT }, {
            ...Object.fromEntries(SHEET_WRITES.map((name) => [name, { type: ['object', 'null'] }])), ask: { type: ['object', 'null'] }, go: { type: ['object', 'null'] }, note: { type: ['object', 'null'] }
        }),
        viewEntry(SHEET_SAID_ID, 'sheetSaid', "Says the line a sheet shows once a request is answered: done, the route's reason for a refusal, or that a read failed", { answered: ANY, words: OBJECT }, { said: { type: ['object', 'null'] } }),
        viewEntry(CHAT_FOLD_ID, 'chatFold', "Folds the agent's events the page heard into the editor's conversation: messages, the agent's calls, whether a turn runs and how the last ended", { held: ANY, inbox: ANY }, { next: OBJECT }),
        viewEntry(CHAT_SHOWN_ID, 'chatShown', "Shows the editor's conversation: its messages and calls, whether a turn runs, Continue, what the agent notes and the chat bar's line", { held: ANY, said: ANY, words: OBJECT }, {
            messages: OBJECT, calls: OBJECT, hasMessages: FLAG, noMessages: FLAG, working: FLAG, notWorking: FLAG, noContinue: FLAG, note: TEXT, status: TEXT, noStatus: FLAG
        }),
        viewEntry(CHAT_SEND_ID, 'chatSend', 'Makes the request a send asks of the agent: the text, the context of the view, the model, what it is about and the language translated into', { ask: ANY }, { request: { type: ['object', 'null'] } }),
        viewEntry(CHAT_FOCUS_SHOWN_ID, 'chatFocusShown', 'Shows a chip per thing the next request is about, by its place', { focus: ANY }, { items: OBJECT, noFocus: FLAG }),
        viewEntry(CHAT_FOCUS_OUT_ID, 'chatFocusOut', 'Drops the chip removed from what the next request is about, and adds a part asked about', { focus: ANY, out: ANY, added: ANY }, { next: ARRAY }),
        viewEntry(BUDGET_SHOWN_ID, 'budgetShown', "Shows the person's agent use: the ring's line, value and tone, and whether they may not ask now", { read: ANY, words: OBJECT }, {
            line: TEXT, noBudget: FLAG, chatOff: FLAG, used: { type: 'number' }, total: { type: 'number' }, tone: TEXT
        }),
        viewEntry(FRAME_SHOWN_ID, 'frameShown', "Shows the editor's frame: its device's common sizes as the size picker's options, and the frame among them", { size: ANY, frame: ANY }, { frames: OBJECT, next: TEXT }),
        viewEntry(HINT_SHOWN_ID, 'hintShown', "Says whether the blank app's hint shows: over a blank app with screens, the chat closed, in the Screens view, until closed and while nothing is placed", { closed: ANY, chatHidden: ANY, blank: ANY, noScreens: ANY, appView: ANY, tool: ANY }, { hidden: FLAG }),
        viewEntry(OPEN_SHOWN_ID, 'openShown', "Names what is open in the editor as its address does: the side panel beside the rail, then the sheet shown", { side: ANY, share: ANY, prefs: ANY, mounts: ANY, feedback: ANY }, { open: TEXT }),
        viewEntry(KEPT_MODEL_ID, 'keptModel', "Gives the model of the agent's next request: the one kept in this browser while it is still offered, else the first", { kept: ANY, models: ANY }, { model: TEXT }),
        viewEntry(ADDRESS_STEP_ID, 'addressStep', "Folds what moved the editor's address into what its logic holds: the page's address read, Back and Forward, what is open, the board's asks, a language chosen and the board back on the app's own language", { held: ANY, app: ANY, read: ANY, moved: ANY, open: ANY, go: ANY, language: ANY, pageLanguage: ANY, board: ANY }, { next: OBJECT }),
        viewEntry(ADDRESS_SHOWN_ID, 'addressShown', "Gives what goes out of the editor's address logic: the address effect's request, what to open, the screen shown, the board's address and the running app's query", { held: ANY }, { request: ANY, asked: ANY, screen: TEXT, board: ANY, appQuery: TEXT }),
        viewEntry(KEPT_READS_ID, 'keptReads', 'Asks what the editor kept in this browser for its app: the frame, the layers, the model, the mode of the screens, the board and the view', { app: ANY, narrow: ANY }, { frame: ANY, layers: ANY, model: ANY, mode: ANY, board: ANY, view: ANY }),
        viewEntry(CANVAS_SHOWN_ID, 'canvasShown', "Gives the editor's canvas from the boxes of its stage's children: the board's areas and Statenet's inset, the frame, the zoom, the view's page and chips, the way back and the window's room", { boxes: ANY, sidePanel: ANY, sideHidden: ANY, view: ANY, frame: ANY, turned: ANY, boardZoom: ANY, statenetLook: ANY, componentsLook: ANY, led: ANY, words: ANY, layers: ANY, models: ANY }, { area: OBJECT, inset: OBJECT, statenetInset: OBJECT, boardFrame: OBJECT, zoom: TEXT, boardHidden: FLAG, statenetHidden: FLAG, themeHidden: FLAG, componentsHidden: FLAG, logicHidden: FLAG, localeHidden: FLAG, notScreensView: FLAG, noBoard: FLAG, appView: FLAG, noBack: FLAG, contextItems: OBJECT, isNarrow: FLAG, isShort: FLAG, notShort: FLAG, narrowHidden: FLAG, wideHidden: FLAG, noModels: FLAG }),
        viewEntry(LIVE_SHOWN_ID, 'liveShown', "Gives what the editor shows of the live app from what the page's host says it shows: the board's screens, the revision held, the language the board shows the app in, the languages translated into and whether the selection is let go", { live: ANY, appView: ANY, held: ANY, selected: ANY, language: ANY, words: ANY }, {
            revision: ANY, list: ANY, boardLocale: TEXT, noShownIn: FLAG, shownIn: TEXT, backToDefault: TEXT, languages: OBJECT, letGo: FLAG
        }),
        viewEntry(LIVE_FOLLOW_ID, 'liveFollow', "Asks the live app to follow the selected part's values its events write, and the app's data while the Data tab shows", { selected: ANY, info: ANY, tab: ANY }, { ask: OBJECT }),
        viewEntry(LIVE_NODE_SHOWN_ID, 'liveNodeShown', 'Gives the values of the selected part the running app holds, for the Events tab', { node: ANY, selected: ANY }, { state: OBJECT }),
        viewEntry(LIVE_PART_DATA_ID, 'livePartData', "Gives the Data tab's lines: each property of the selected part linked to the data, its value in the running app and what reads and writes it", { live: ANY, data: ANY, library: ANY, selected: ANY, words: ANY }, { rows: OBJECT }),
        viewEntry(LIVE_UNIT_ASK_ID, 'liveUnitAsk', "Gives the unit the Logic view's side is asked to open, with the app's scope once the source and the library are read", { asking: ANY, live: ANY, source: ANY, sourceStatus: ANY, library: ANY, libraryStatus: ANY }, { asked: ANY }),
        viewEntry(CODE_STEP_ID, 'codeStep', "Folds an event of the editor's Code mode into what it holds: entering and leaving, a part chosen, typing, Save and Reload, the view route's answers and the app's revision moving", { held: ANY, event: ANY, words: ANY }, { next: OBJECT }),
        viewEntry(CODE_SHOWN_ID, 'codeShown', "Shows the editor's Code mode: the parts, the text and its problems, what the pane says, and the requests of the view route", { held: ANY, app: ANY, words: ANY }, {
            parts: OBJECT, part: ANY, shown: ANY, text: ANY, path: ANY, readonly: ANY, problems: OBJECT, status: ANY, noStatus: ANY, list: ANY, read: ANY, write: ANY, revision: ANY, inspect: ANY
        }),
        viewEntry(BOARD_STEP_ID, 'boardStep', "Folds an event of the screens board into what it holds: the screens listed, a card pressed or moved, the view, the menu, the Screens panel's asks and the screens route's answers", { held: ANY, frame: ANY, settings: ANY, area: ANY, address: ANY, kept: ANY, list: ANY, written: ANY, dropping: ANY, tool: ANY, view: ANY, pan: ANY, escape: ANY, ask: ANY, got: ANY, words: ANY }, { next: OBJECT }),
        viewEntry(BOARD_SHOWN_ID, 'boardShown', 'Shows the screens board: its cards, sizes, view and menu, the Screens panel, and the writes, address and kept view it asks for', { held: ANY, app: ANY, editing: ANY, tool: ANY, layers: ANY, mark: ANY, codeMode: ANY, space: ANY, blockZones: ANY, words: ANY }, {
            tiles: ANY, zoneRects: ARRAY, noZones: FLAG, zonesBox: OBJECT, lanes: OBJECT, names: ANY, theme: OBJECT, view: OBJECT, hand: ANY, menu: OBJECT, rows: OBJECT, current: ANY, isHome: ANY, notHome: ANY, status: ANY, noStatus: ANY, noScreens: ANY, columns: ANY, namesBelow: ANY, clearNew: ANY, go: ANY, zoom: ANY, pick: ANY, selected: ANY, places: OBJECT, write: ANY, keep: ANY, unplaced: ANY
        }),
        viewEntry(INSPECT_READ_ID, 'inspectRead', "Reads the part the inspector selects from the live app's document, the app's source and the editor library: the node, what it may name, the breadcrumb, the heading, the Style tab's tokens and the mark on the live card", { asked: ANY, live: ANY, source: ANY, library: ANY, again: ANY, ...texts(INSPECT_WORDS) }, {
            selected: TEXT, info: ANY, scope: ANY, crumbs: OBJECT, noCrumbs: FLAG, noSelection: FLAG, hasSelection: FLAG, heading: TEXT, styleTokens: ARRAY, styleTheme: OBJECT, styleNoteHidden: FLAG, mark: ANY
        }),
        viewEntry(LOCALE_READ_ID, 'localeRead', "Reads the Locale view's texts from the live app's document, the app's source and the editor library: each text with its translations by language and the components' own, the linked texts and the translations whose text is gone", { live: ANY, source: ANY, library: ANY }, { read: ANY }),
        viewEntry(LOGIC_READ_ID, 'logicRead', "Reads the Logic view's units from the live app's document, the app's source and the editor library, with what the server says of them: each unit's place in the run order, value and last failure, the screens' handlers, the connections and the functions", { live: ANY, source: ANY, library: ANY, run: ANY }, { read: ANY }),
        viewEntry(CODE_ANSWERS_ID, 'codeAnswers', "Answers the Code pane's asks from the live app's document and the app's source: the parts it lists, and one part's stored JSON, revision and what the app runs of it", { live: ANY, source: ANY, list: ANY, read: ANY }, { listed: ANY, part: ANY }),
        viewEntry(INSPECT_CRUMB_ID, 'inspectCrumb', 'Turns a crumb of the inspector\'s breadcrumb pressed into the part it selects', { pressed: ANY, crumbs: ANY, at: ANY }, { ask: ANY }),
        viewEntry(INSPECT_STEP_ID, 'inspectStep', "Folds the inspector's writes: a person's ask (a section's write, a property, the theme, a part removed or moved) queued, and each write effect's answer", { held: ANY, app: ANY, selected: ANY, info: ANY, live: ANY, tab: ANY, ask: ANY, nodesStatus: ANY, nodesError: ANY, viewsStatus: ANY, viewsError: ANY, ...texts(WRITE_WORDS) }, { next: OBJECT }),
        viewEntry(INSPECT_SHOWN_ID, 'inspectShown', "Shows the inspector's writes: the request of each write effect, what the inspector says, and the part, view, unit, tab and section state its writes ask for", { held: ANY, app: ANY }, {
            nodes: ANY, views: ANY, said: ANY, again: ANY, select: ANY, view: ANY, unit: ANY, tab: ANY, keep: ANY
        }),
        viewEntry(BLOCKS_STEP_ID, 'blocksStep', "Folds the Blocks modal and placing: the catalog and a layer read, the layer, group and search, a card pressed or dragged, Cancel, Escape, the tool, what the board relays and each placing write's answer", {
            held: ANY, app: ANY, tool: ANY, open: ANY, live: ANY, screen: ANY, library: ANY, catalog: ANY, catalogStatus: ANY, layerValue: ANY, layerStatus: ANY, layer: ANY, group: ANY, search: ANY, heard: ANY, ask: ANY, relay: ANY,
            nodesStatus: ANY, nodesValue: ANY, nodesError: ANY, blocksStatus: ANY, blocksValue: ANY, blocksError: ANY, words: ANY
        }, { next: OBJECT }),
        viewEntry(BLOCKS_SHOWN_ID, 'blocksShown', "Shows the Blocks modal and placing: the cards and their icons, the groups, the hint, the placing line, the drop zones asked of the board, and the tool, modal, part selected, agent request and writes they ask for", { held: ANY, app: ANY, words: ANY }, {
            rows: OBJECT, icons: OBJECT, groups: OBJECT, layer: TEXT, group: TEXT, hint: TEXT, aimed: FLAG, placingHint: TEXT, notPlacing: FLAG, busy: FLAG, dropping: ANY, zones: TEXT, tool: ANY, open: ANY, said: ANY, select: ANY, chat: ANY, nodes: ANY, blocks: ANY, layerRead: ANY
        })
    ],
    code: {
        [STATENET_VIEW_ID]: ((inputs) => statenetView(inputs['read'], inputs['opened'], inputs['made'], words(inputs)) as never) satisfies LogicComputeFunction,
        [STATENET_PICK_ID]: ((inputs) => statenetPick(inputs['selected'], inputs['opened'])) satisfies LogicComputeFunction,
        [STATENET_SAID_ID]: ((inputs) => statenetSaid(inputs['readStatus'], inputs['readError'], words(inputs))) satisfies LogicComputeFunction,
        [SIDE_WORDS_ID]: ((inputs) => ({ words: words(inputs) })) satisfies LogicComputeFunction,
        [SIDE_READS_ID]: ((inputs) => sideReads(inputs['app'], inputs['open'], inputs['graph'], inputs['again']) as never) satisfies LogicComputeFunction,
        [SIDE_SHOW_ID]: ((inputs) => sideShow(inputs['open'], inputs['graph'], inputs['read'], inputs['state'], inputs['tried'], inputs['chose'], inputs['unitState'], wordsOf(inputs)) as never) satisfies LogicComputeFunction,
        [SIDE_ACT_ID]: ((inputs) => sideAct(inputs['act'], inputs['confirmed'], wordsOf(inputs)) as never) satisfies LogicComputeFunction,
        [SIDE_SAID_ID]: ((inputs) => sideSaid(inputs['event'], inputs['note'], wordsOf(inputs))) satisfies LogicComputeFunction,
        [SIDE_MADE_ID]: ((inputs) => sideMade(inputs['made'], inputs['done'])) satisfies LogicComputeFunction,
        [SIDE_UNIT_ID]: ((inputs) => sideUnit(inputs['base'], inputs['edit'], wordsOf(inputs)) as never) satisfies LogicComputeFunction,
        [SHARE_ROWS_ID]: ((inputs) => shareRows(inputs['read'], wordsOf(inputs)) as never) satisfies LogicComputeFunction,
        [BRANCH_ROWS_ID]: ((inputs) => branchRows(inputs['read'], wordsOf(inputs)) as never) satisfies LogicComputeFunction,
        [MOUNT_ROWS_ID]: ((inputs) => mountRows(inputs['read'], wordsOf(inputs)) as never) satisfies LogicComputeFunction,
        [ASK_ROWS_ID]: ((inputs) => askRows(inputs['read'], wordsOf(inputs)) as never) satisfies LogicComputeFunction,
        [SHEET_ACT_ID]: ((inputs) => sheetAct(inputs['act'], inputs['confirmed'], wordsOf(inputs)) as never) satisfies LogicComputeFunction,
        [SHEET_SAID_ID]: ((inputs) => sheetSaid(inputs['answered'], wordsOf(inputs)) as never) satisfies LogicComputeFunction,
        [CHAT_FOLD_ID]: ((inputs) => chatFold(inputs['held'], inputs['inbox']) as never) satisfies LogicComputeFunction,
        [CHAT_SHOWN_ID]: ((inputs) => chatShown(inputs['held'], inputs['said'], wordsOf(inputs)) as never) satisfies LogicComputeFunction,
        [CHAT_SEND_ID]: ((inputs) => chatSend(inputs['ask']) as never) satisfies LogicComputeFunction,
        [CHAT_FOCUS_SHOWN_ID]: ((inputs) => chatFocusShown(inputs['focus'])) satisfies LogicComputeFunction,
        [CHAT_FOCUS_OUT_ID]: ((inputs) => chatFocusOut(inputs['focus'], inputs['out'], inputs['added']) as never) satisfies LogicComputeFunction,
        [BUDGET_SHOWN_ID]: ((inputs) => budgetShown(inputs['read'], wordsOf(inputs))) satisfies LogicComputeFunction,
        [FRAME_SHOWN_ID]: ((inputs) => frameShown(inputs['size'], inputs['frame'])) satisfies LogicComputeFunction,
        [HINT_SHOWN_ID]: ((inputs) => hintShown(inputs)) satisfies LogicComputeFunction,
        [OPEN_SHOWN_ID]: ((inputs) => openShown(inputs.side, inputs)) satisfies LogicComputeFunction,
        [KEPT_MODEL_ID]: ((inputs) => keptModel(inputs['kept'], inputs['models'])) satisfies LogicComputeFunction,
        [KEPT_READS_ID]: ((inputs) => keptReads(inputs['app'], inputs['narrow']) as never) satisfies LogicComputeFunction,
        [ADDRESS_STEP_ID]: ((inputs) => ({ next: addressStep(inputs['held'], inputs) as never })) satisfies LogicComputeFunction,
        [ADDRESS_SHOWN_ID]: ((inputs) => addressShown(inputs['held']) as never) satisfies LogicComputeFunction,
        [CANVAS_SHOWN_ID]: ((inputs) => canvasShown(inputs) as never) satisfies LogicComputeFunction,
        [LIVE_SHOWN_ID]: ((inputs) => liveShown(inputs) as never) satisfies LogicComputeFunction,
        [LIVE_FOLLOW_ID]: ((inputs) => liveFollow(inputs) as never) satisfies LogicComputeFunction,
        [LIVE_NODE_SHOWN_ID]: ((inputs) => liveNodeShown(inputs) as never) satisfies LogicComputeFunction,
        [LIVE_PART_DATA_ID]: ((inputs) => livePartData(inputs) as never) satisfies LogicComputeFunction,
        [LIVE_UNIT_ASK_ID]: ((inputs) => liveUnitAsk(inputs) as never) satisfies LogicComputeFunction,
        [CODE_STEP_ID]: ((inputs) => codeStep(inputs['held'], inputs['event'], wordsOf(inputs)) as never) satisfies LogicComputeFunction,
        [CODE_SHOWN_ID]: ((inputs) => codeShown(inputs['held'], inputs['app'], wordsOf(inputs)) as never) satisfies LogicComputeFunction,
        [BOARD_STEP_ID]: ((inputs) => boardStep(inputs['held'], inputs, wordsOf(inputs)) as never) satisfies LogicComputeFunction,
        [BOARD_SHOWN_ID]: ((inputs) => boardShown(inputs['held'], inputs, wordsOf(inputs)) as never) satisfies LogicComputeFunction,
        [LOCALE_READ_ID]: ((inputs) => localeRead(inputs['live'], inputs['source'], inputs['library']) as never) satisfies LogicComputeFunction,
        [LOGIC_READ_ID]: ((inputs) => logicRead(inputs['live'], inputs['source'], inputs['library'], inputs['run']) as never) satisfies LogicComputeFunction,
        [CODE_ANSWERS_ID]: ((inputs) => codeAnswers(inputs['live'], inputs['source'], inputs['list'], inputs['read']) as never) satisfies LogicComputeFunction,
        [INSPECT_READ_ID]: ((inputs) => inspectRead(inputs['asked'], inputs['live'], inputs['source'], inputs['library'], inputs['again'], words(inputs)) as never) satisfies LogicComputeFunction,
        [INSPECT_CRUMB_ID]: ((inputs) => ({ ask: inspectCrumb(inputs['pressed'], inputs['crumbs'], inputs['at']) })) satisfies LogicComputeFunction,
        [INSPECT_STEP_ID]: ((inputs) => inspectStep(inputs['held'], inputs, Object.fromEntries(WRITE_WORDS.map((word) => [word, typeof inputs[word] === 'string' ? inputs[word] : '']))) as never) satisfies LogicComputeFunction,
        [INSPECT_SHOWN_ID]: ((inputs) => inspectShown(inputs['held'], inputs['app']) as never) satisfies LogicComputeFunction,
        [BLOCKS_STEP_ID]: ((inputs) => blocksStep(inputs['held'], inputs, wordsOf(inputs)) as never) satisfies LogicComputeFunction,
        [BLOCKS_SHOWN_ID]: ((inputs) => blocksShown(inputs['held'], inputs['app'], wordsOf(inputs)) as never) satisfies LogicComputeFunction,
        [LOGIC_VIEW_ID]: ((inputs) => logicView(inputs['read'], inputs['chosen'], inputs['redraw'], words(inputs))) satisfies LogicComputeFunction,
        [LOGIC_WRITE_ID]: ((inputs) => logicWrite(inputs['app'], inputs['read'], inputs['cards'], inputs['deleting'], inputs['go'], words(inputs))) satisfies LogicComputeFunction,
        [LOGIC_NEW_ID]: ((inputs) => logicNew(inputs['read'], inputs['kind'], inputs['typed'], words(inputs))) satisfies LogicComputeFunction,
        [LOGIC_SAID_ID]: ((inputs) => logicSaid(inputs['write'], inputs['writeError'], inputs['mine'], inputs['mineAt'], words(inputs))) satisfies LogicComputeFunction,
        [LOCALE_VIEW_ID]: ((inputs) => localeView(inputs['read'], inputs['pick'], inputs['board'], words(inputs)) as never) satisfies LogicComputeFunction,
        [LOCALE_ACT_ID]: ((inputs) => localeAct(inputs['read'], inputs['pick'], inputs['removing'], words(inputs)) as never) satisfies LogicComputeFunction,
        [LOCALE_CHANGE_ID]: ((inputs) => ({ request: localeChange(inputs['app'], inputs['read'], inputs['pick'], inputs['go'], inputs['removing'], inputs['retry']) })) satisfies LogicComputeFunction,
        [LOCALE_SAVE_ID]: ((inputs) => ({ request: localeSave(inputs['app'], inputs['read'], inputs['typed'], inputs['language'], inputs['retry'], inputs['removing']) })) satisfies LogicComputeFunction,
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
