type Record_ = Record<string, unknown>;
type Words = Readonly<Record<string, string>>;

/*
 * The editor's sheets as its own logic (docs/design/editor-all-stateui.md, 6b): the Share sheet (its links, whether the
 * org may open the app, and the branches shared with people of the org), the Mounts sheet, the feedback sheet, and the
 * Connections and Shared data panels beside the rail. What each shows of what its route answered (`shareRows`,
 * `branchRows`, `mountRows`, `askRows`), what a press asks for (`sheetAct`) and the line a sheet says once it is
 * answered (`sheetSaid`). A word is the text of its key, `share.made` read as the page's word `share_made`
 */

/** The keys of the words the sheets' functions say */
export const SHEET_WORDS: readonly string[] = [
    'share.use', 'share.view', 'share.remix', 'share.openedOne', 'share.opened', 'share.revokedLine', 'share.made', 'share.orgOpened', 'share.orgClosed',
    'share.revokeConfirm', 'share.revokedDone', 'share.loadFailed', 'branch.shared', 'branch.revoked', 'branch.revokeConfirm', 'branch.loadFailed',
    'mounts.someone', 'mounts.write', 'mounts.read', 'mounts.from', 'mounts.ended', 'mounts.definition', 'mounts.defaults', 'mounts.settings', 'mounts.own',
    'mounts.definitionNote', 'mounts.defaultsNote', 'mounts.settingsNote', 'mounts.ownNote', 'mounts.added', 'mounts.removed', 'mounts.moved', 'mounts.loadFailed',
    'feedback.empty', 'feedback.sending', 'feedback.thanks', 'feedback.failed', 'chat.requestRefused',
    'connectionsPanel.askText', 'connectionsPanel.off', 'connectionsPanel.none', 'sharedPanel.askText', 'sharedPanel.none', 'sharedPanel.by'
];

/** The request effects a press of a sheet asks for, each by its name */
export const SHEET_WRITES: readonly string[] = ['shareMake', 'orgOpen', 'linkRevoke', 'branchShare', 'branchRevoke', 'mountAdd', 'mountRemove', 'mountOrder', 'feedback'];

const isRecord = (value: unknown): value is Record_ => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const records = (value: unknown): Record_[] => (Array.isArray(value) ? value.filter(isRecord) : []);
const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((each): each is string => typeof each === 'string') : []);
const stamp = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
/** A word by its key: the page's word is the key with `_` for each `.` */
const say = (words: Words, key: string): string => text(words[key.replace(/[.-]/g, '_')]);
/** A word with its `{name}` places filled */
const fill = (word: string, values: Readonly<Record<string, string | number>>): string => word.replace(/\{(\w+)\}/g, (whole, name: string) => (name in values ? String(values[name]) : whole));
/** Records by their ids, in order */
const byId = <T extends { id: string }>(rows: readonly T[]): Record<string, T> => Object.fromEntries(rows.map((row) => [row.id, row]));

/** A link of the Share sheet */
export interface LinkRow {
    readonly id: string;
    readonly title: string;
    readonly note: string;
    readonly url: string;
    readonly revoked: boolean;
}

/**
 * The Share sheet's links from `GET /edit/<id>/share` (`{ grants, org }`): each with what it gives, how many opened it and
 * its address, or that it was revoked; whether the app is in an org, and whether the org may open it
 */
export function shareRows(read: unknown, words: Words): { links: Record<string, LinkRow>; notInOrg: boolean; orgOpen: boolean } {
    const body = isRecord(read) ? read : {};
    const T = (key: string): string => say(words, key);
    const rows = records(body['grants']).map((grant): LinkRow => {
        const members = typeof grant['members'] === 'number' ? grant['members'] : 0;
        const opened = members === 1 ? T('share.openedOne') : fill(T('share.opened'), { count: members });
        const right = text(grant['right']);
        const revoked = grant['revoked'] === true;
        const url = text(grant['url']);
        return { id: text(grant['id']), title: T(`share.${right}`) || right, note: revoked ? fill(T('share.revokedLine'), { opened }) : `${opened} · ${url}`, url, revoked };
    });
    const org = body['org'];
    return { links: byId(rows.filter((row) => row.id !== '')), notInOrg: !isRecord(org), orgOpen: isRecord(org) && org['open'] === true };
}

/** A branch of the person's own state shared with a person of the org */
export interface BranchRow {
    readonly id: string;
    readonly title: string;
    readonly note: string;
}

/**
 * The Share sheet's people tab from `GET /edit/<id>/branches` or a change of it (`{ people, branches }`): the shares
 * now, the people of the org to choose from as options, and the first of them, chosen while none is
 */
export function branchRows(read: unknown, words: Words): { branches: Record<string, BranchRow>; people: Record<string, { _label: string }>; first: string; noPeople: boolean; hasPeople: boolean } {
    const body = isRecord(read) ? read : {};
    const T = (key: string): string => say(words, key);
    const people = records(body['people']).filter((person) => text(person['id']) !== '');
    const rows = records(body['branches']).map((share): BranchRow => ({
        id: text(share['id']),
        title: text(share['personName']) || T('mounts.someone'),
        note: `${text(share['path'])} · ${share['write'] === true ? T('mounts.write') : T('mounts.read')}`
    }));
    return {
        branches: byId(rows.filter((row) => row.id !== '')),
        people: Object.fromEntries(people.map((person) => [text(person['id']), { _label: text(person['name']) || text(person['id']) }])),
        first: people.length > 0 ? text(people[0]?.['id']) : '',
        noPeople: people.length === 0,
        hasPeople: people.length > 0
    };
}

/** A layer of the Mounts sheet, and which way it may move */
export interface MountRow {
    readonly id: string;
    readonly title: string;
    readonly note: string;
    readonly noUp: boolean;
    readonly noDown: boolean;
    readonly noRemove: boolean;
}

const LAYER_KINDS = ['definition', 'defaults', 'settings', 'own'];

/**
 * The Mounts sheet from `GET /edit/<id>/mounts` or a change of it (`{ layers, mountable }`): the layers, lowest first,
 * the shares of the app that may be mounted, and the order of those that move (the person's own state and the mounts)
 */
export function mountRows(read: unknown, words: Words): { layers: Record<string, MountRow>; mountable: Record<string, BranchRow>; order: string[] } {
    const body = isRecord(read) ? read : {};
    const T = (key: string): string => say(words, key);
    const layers = records(body['layers']);
    const order = layers.filter((layer) => layer['kind'] === 'own' || layer['kind'] === 'mount').map((layer) => text(layer['id']));
    const rows = layers.map((layer): MountRow => {
        const id = text(layer['id']);
        const kind = text(layer['kind']);
        const at = order.indexOf(id);
        const mount = kind === 'mount';
        const right = layer['ended'] === true ? T('mounts.ended') : layer['write'] === true ? T('mounts.write') : T('mounts.read');
        const known = LAYER_KINDS.includes(kind);
        return {
            id,
            title: mount ? fill(T('mounts.from'), { name: text(layer['ownerName']) || T('mounts.someone') }) : known ? T(`mounts.${kind}`) : kind,
            note: mount ? `${text(layer['path'])} · ${right}` : known ? T(`mounts.${kind}Note`) : '',
            noUp: at <= 0,
            noDown: at < 0 || at === order.length - 1,
            noRemove: !mount
        };
    });
    const mountable = records(body['mountable']).map((share): BranchRow => ({
        id: text(share['grant']),
        title: fill(T('mounts.from'), { name: text(share['ownerName']) || T('mounts.someone') }),
        note: `${text(share['path'])} · ${share['write'] === true ? T('mounts.write') : T('mounts.read')}`
    }));
    return { layers: byId(rows.filter((row) => row.id !== '')), mountable: byId(mountable.filter((row) => row.id !== '')), order };
}

/** A row of the Connections or Shared data panel, with what pressing it asks the agent */
export interface AskRow {
    readonly id: string;
    readonly title: string;
    readonly subtitle: string;
    readonly ask: string;
}

/**
 * The Connections panel from `GET /edit/<id>/connections` (an endpoint of each connection a row) or the Shared data panel
 * from `GET /edit/<id>/shared-data` (`datasets`: a dataset a row): the rows, each with what pressing it asks the
 * agent, what the panel says once it is read, and the page that manages them, '' for those who may not
 */
export function askRows(read: unknown, words: Words): { rows: Record<string, AskRow>; status: string; noStatus: boolean; manage: string; cannotManage: boolean } {
    const body = isRecord(read) ? read : {};
    const T = (key: string): string => say(words, key);
    const rows: AskRow[] = [];
    let status = '';
    if (!Array.isArray(body['datasets'])) {
        const connections = records(body['connections']);
        for (const connection of connections) {
            const name = text(connection['name']);
            for (const endpoint of records(connection['endpoints'])) {
                const endpointName = text(endpoint['name']);
                const params = strings(endpoint['params']);
                rows.push({
                    id: `${name}_${endpointName}`,
                    title: `${name} · ${endpointName}`,
                    subtitle: `${text(endpoint['method'])} ${text(connection['host'])}${text(endpoint['path'])}${params.length > 0 ? ` · ${params.join(', ')}` : ''}`,
                    ask: fill(T('connectionsPanel.askText'), { connection: name, endpoint: endpointName })
                });
            }
        }
        status = body['off'] === true ? T('connectionsPanel.off') : connections.length === 0 && isRecord(read) ? T('connectionsPanel.none') : '';
    } else {
        for (const [index, shared] of records(body['datasets']).entries()) {
            const dataset = text(shared['dataset']);
            const name = text(shared['ownerName']);
            const fields = strings(shared['fields']);
            rows.push({ id: `shared${index}`, title: dataset, subtitle: fill(T('sharedPanel.by'), { name }) + (fields.length > 0 ? ` · ${fields.join(', ')}` : ''), ask: fill(T('sharedPanel.askText'), { dataset, name }) });
        }
        status = rows.length === 0 && isRecord(read) ? T('sharedPanel.none') : '';
    }
    const manage = text(body['manage']);
    return { rows: byId(rows), status, noStatus: status === '', manage, cannotManage: manage === '' };
}

/** What a press of a sheet asks for: a request of one of `SHEET_WRITES`, a question first, somewhere to go or a line */
export interface SheetAsked {
    readonly [write: string]: Record_ | null;
    readonly ask: { readonly question: string; readonly at: number } | null;
    readonly go: { readonly go: string; readonly value: string; readonly at: number } | null;
    readonly note: { readonly sheet: string; readonly text: string; readonly at: number } | null;
}

/**
 * What a press of a sheet asks for, from what the sheet held when it was pressed (`act`: `{ do, app, at }` and what the
 * press needs: the row, the right chosen, the person, the path, the feedback with the frame's size, the mounts' order): the request of the
 * route it calls, the question a revoke asks first (asked again with `confirmed` the act's stamp, it is sent), where the
 * editor goes (`copy` a link, `open` a page in a new tab, `leave` for another, `ask` the agent) or a line to say
 */
export function sheetAct(act: unknown, confirmed: unknown, words: Words): SheetAsked {
    const none: SheetAsked = { ...Object.fromEntries(SHEET_WRITES.map((name) => [name, null])), ask: null, go: null, note: null };
    if (!isRecord(act) || typeof act['do'] !== 'string' || stamp(act['at']) === 0) return none;
    const T = (key: string): string => say(words, key);
    const at = stamp(act['at']);
    const app = text(act['app']);
    const row = text(act['row']);
    const sure = stamp(confirmed) === at;
    const write = (name: string, body: Record_ = {}): SheetAsked => (app === '' ? none : { ...none, [name]: { app, ...body, at } });
    const go = (to: string, value: string): SheetAsked => (value === '' ? none : { ...none, go: { go: to, value, at } });
    const question = (key: string): SheetAsked => ({ ...none, ask: { question: T(key), at } });
    switch (act['do']) {
        case 'shareMake': return write('shareMake', { right: text(act['right']) || 'use' });
        case 'orgOpen': return write('orgOpen', { open: act['open'] === true });
        case 'linkCopy': return go('copy', row);
        case 'linkRevoke': return row === '' ? none : sure ? write('linkRevoke', { id: row }) : question('share.revokeConfirm');
        case 'teamDefaults': return app === '' ? none : go('leave', `/edit/${encodeURIComponent(app)}${act['on'] === true ? '?defaults=1' : ''}`);
        case 'branchShare': return write('branchShare', { person: text(act['person']), path: text(act['path']), right: act['branchRight'] === 'write' ? 'write' : 'read' });
        case 'branchRevoke': return row === '' ? none : sure ? write('branchRevoke', { id: row }) : question('branch.revokeConfirm');
        case 'mountAdd': return row === '' ? none : write('mountAdd', { grant: row });
        case 'mountRemove': return row === '' ? none : write('mountRemove', { id: row });
        case 'mountUp':
        case 'mountDown': {
            const order = strings(act['order']);
            const from = order.indexOf(row);
            const to = act['do'] === 'mountUp' ? from - 1 : from + 1;
            if (from < 0 || to < 0 || to >= order.length) return none;
            const keys = order.slice();
            keys[from] = order[to] as string;
            keys[to] = order[from] as string;
            return write('mountOrder', { keys });
        }
        case 'feedback': {
            const typed = text(act['text']).trim();
            if (typed === '') return { ...none, note: { sheet: 'feedback', text: T('feedback.empty'), at } };
            const context = { size: [text(act['size']), text(act['frame'])].filter((part) => part !== '').join(' '), language: text(act['language']) };
            return write('feedback', { kind: text(act['kind']) || 'bug', text: typed, context });
        }
        case 'ask': return go('ask', row);
        case 'manage': return go('open', row);
        default: return none;
    }
}

/** The sheet each write is said on, and the word it says once answered */
const SAID: Readonly<Record<string, { readonly sheet: string; readonly done: string }>> = {
    shareMake: { sheet: 'share', done: 'share.made' },
    linkRevoke: { sheet: 'share', done: 'share.revokedDone' },
    orgOpen: { sheet: 'share', done: '' },
    branchShare: { sheet: 'share', done: 'branch.shared' },
    branchRevoke: { sheet: 'share', done: 'branch.revoked' },
    mountAdd: { sheet: 'mounts', done: 'mounts.added' },
    mountRemove: { sheet: 'mounts', done: 'mounts.removed' },
    mountOrder: { sheet: 'mounts', done: 'mounts.moved' },
    feedback: { sheet: 'feedback', done: 'feedback.thanks' },
    shareRead: { sheet: 'share', done: '' },
    branchesRead: { sheet: 'share', done: '' },
    mountsRead: { sheet: 'mounts', done: '' }
};
/** What a read that failed says */
const READ_FAILED: Readonly<Record<string, string>> = { shareRead: 'share.loadFailed', branchesRead: 'branch.loadFailed', mountsRead: 'mounts.loadFailed' };

/**
 * The line a sheet says once a request is answered (`answered`: `{ name, state, error, request, at }`): what was done,
 * the route's own reason for a refusal, or that a read failed. Feedback says it is sending while it is; the org's
 * switch says whether the app is now open to the org. Null says nothing
 */
export function sheetSaid(answered: unknown, words: Words): { said: { sheet: string; text: string; at: number } | null } {
    if (!isRecord(answered)) return { said: null };
    const name = text(answered['name']);
    const kind = SAID[name];
    const at = stamp(answered['at']);
    if (kind === undefined || at === 0) return { said: null };
    const T = (key: string): string => say(words, key);
    const said = (line: string): { said: { sheet: string; text: string; at: number } | null } => ({ said: { sheet: kind.sheet, text: line, at } });
    const state = answered['state'];
    if (state === 'loading') return name === 'feedback' ? said(T('feedback.sending')) : { said: null };
    if (state === 'error') {
        if (READ_FAILED[name] !== undefined) return said(T(READ_FAILED[name]));
        const error = isRecord(answered['error']) ? answered['error'] : {};
        const reason = isRecord(error['value']) ? text(error['value']['message']) : '';
        return said(reason || (name === 'feedback' ? T('feedback.failed') : T('chat.requestRefused')));
    }
    if (state !== 'ready') return { said: null };
    if (name === 'orgOpen') {
        const request = isRecord(answered['request']) ? answered['request'] : {};
        return said(request['open'] === true ? T('share.orgOpened') : T('share.orgClosed'));
    }
    return kind.done === '' ? { said: null } : said(T(kind.done));
}
