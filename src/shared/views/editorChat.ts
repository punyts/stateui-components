type Record_ = Record<string, unknown>;
type Words = Readonly<Record<string, string>>;

/*
 * The editor's chat as its own logic (docs/design/editor-all-stateui.md, 6c): the agent's events folded into the
 * conversation (`chatFold`), what the chat shows of it (`chatShown`), the request a send makes of the agent
 * (`chatSend`), the chips of what the next request is about (`chatFocusShown`, `chatFocusOut`) and the person's agent
 * use (`budgetShown`). A word is the text of its key, `chat.done` read as the page's word `chat_done`
 */

/** The keys of the words the chat's functions say */
export const CHAT_WORDS: readonly string[] = [
    'editor.you', 'editor.agent', 'chat.oneStep', 'chat.steps', 'chat.done', 'chat.working', 'chat.stopped', 'chat.limit', 'chat.refused', 'chat.failed',
    'chat.budget', 'chat.spentByHand', 'chat.budgetLine', 'chat.continueRequest', 'shell.idea1', 'shell.idea2', 'shell.idea3'
];

/** At most this much of what the agent notes while it works is kept, its last characters */
const NOTE_KEPT = 400;
/** At most this many things the next request is about */
export const FOCUS_MOST = 5;
/** The layers that tell the agent a context of their own in the Screens view, in order; Boxes tells the Layout context */
const LAYERS = ['layout', 'data', 'logic', 'boxes'] as const;
/** The context each view other than Screens tells the agent */
const VIEW_CONTEXT: Readonly<Record<string, string>> = { theme: 'theme', components: 'layout', statenet: 'data', logic: 'logic', locale: 'locale' };

const isRecord = (value: unknown): value is Record_ => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
/** The hour and minute, in this browser's time, of an event heard at `at` (an ISO time); none when it is not one */
function clockOf(at: unknown): string {
    const when = new Date(text(at));
    if (Number.isNaN(when.getTime())) return '';
    return `${String(when.getHours()).padStart(2, '0')}:${String(when.getMinutes()).padStart(2, '0')}`;
}
const count = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
const records = (value: unknown): Record_[] => (Array.isArray(value) ? value.filter(isRecord) : []);
/** A word by its key: the page's word is the key with `_` for each `.` */
const say = (words: Words, key: string): string => text(words[key.replace(/[.-]/g, '_')]);
/** A word with its `{name}` places filled */
const fill = (word: string, values: Readonly<Record<string, string | number>>): string => word.replace(/\{(\w+)\}/g, (whole, name: string) => (name in values ? String(values[name]) : whole));
const byId = <T extends { id: string }>(rows: readonly T[]): Record<string, T> => Object.fromEntries(rows.map((row) => [row.id, row]));

/** A message of the conversation: the person's, or the agent's, which is done once its turn ended */
export interface ChatMessage {
    readonly id: string;
    readonly who: 'you' | 'agent';
    readonly text: string;
    readonly time: string;
    /** The agent's, once its turn ended: how many steps it took, how it ended and what it said of that */
    readonly done?: { readonly steps: number; readonly outcome: string; readonly message: string };
}

/** A tool call of the agent's turn, its line as the activity drawer shows it */
export interface ChatCall {
    readonly id: string;
    readonly line: string;
}

/** The conversation, as the agent's events left it */
export interface ChatHeld {
    /** The last event folded in, by the number the page gave it */
    readonly seq: number;
    /** Messages made so far, which names the next one */
    readonly made: number;
    readonly messages: readonly ChatMessage[];
    /** The agent's message its words are going into, while it says them */
    readonly streaming: string;
    readonly calls: readonly ChatCall[];
    readonly running: boolean;
    /** How the last turn ended: after a limit, while no turn runs, Continue carries on */
    readonly outcome: string;
    readonly note: string;
    /** Turns ended since the page loaded: the agent use is read again on each */
    readonly done: number;
}

const EMPTY: ChatHeld = { seq: 0, made: 0, messages: [], streaming: '', calls: [], running: false, outcome: '', note: '', done: 0 };

function heldOf(value: unknown): ChatHeld {
    if (!isRecord(value)) return EMPTY;
    return {
        seq: count(value['seq']),
        made: count(value['made']),
        messages: records(value['messages']) as unknown as ChatMessage[],
        streaming: text(value['streaming']),
        calls: records(value['calls']) as unknown as ChatCall[],
        running: value['running'] === true,
        outcome: text(value['outcome']),
        note: text(value['note']),
        done: count(value['done'])
    };
}

/** A conversation being folded: the held one, changed in place */
interface Folding {
    seq: number;
    made: number;
    messages: ChatMessage[];
    streaming: string;
    calls: ChatCall[];
    running: boolean;
    outcome: string;
    note: string;
    done: number;
}

function add(state: Folding, who: ChatMessage['who'], said: string, time: string): ChatMessage {
    state.made += 1;
    const message: ChatMessage = { id: `m${state.made}`, who, text: said, time };
    state.messages.push(message);
    return message;
}

/** The agent's message its words go into: the one it is saying, else a new one */
function agentMessage(state: Folding, time: string): number {
    const index = state.messages.findIndex((message) => message.id === state.streaming);
    if (index >= 0) return index;
    state.streaming = add(state, 'agent', '', time).id;
    return state.messages.length - 1;
}

/** Ends the agent's message: the text of a turn kept in the history when it said none, and how the turn ended */
function finish(state: Folding, entry: Record_, time: string): void {
    state.outcome = text(entry['outcome']);
    const index = agentMessage(state, time);
    const message = state.messages[index] as ChatMessage;
    const said = message.text === '' && typeof entry['text'] === 'string' ? entry['text'] : message.text;
    const steps = Array.isArray(entry['tools']) ? entry['tools'].length : 0;
    state.messages[index] = { ...message, text: said, done: { steps, outcome: state.outcome, message: text(entry['message']) } };
    state.streaming = '';
}

/**
 * Folds the agent's events the editor's streaming read has heard and not yet folded into the conversation. Each event
 * carries the number the read gave it (`seq`) and the time it was heard (`at`); one already folded changes nothing, so
 * the read may hand the same events again. `state` starts the conversation from its history, `person` starts a turn, `say` adds to the
 * agent's words, `note` to what it notes, `tool` and `toolDone` to its calls, and `done` ends the turn
 */
export function chatFold(held: unknown, inbox: unknown): { next: ChatHeld } {
    const before = heldOf(held);
    const state: Folding = { ...before, messages: [...before.messages], calls: [...before.calls] };
    for (const event of records(inbox)) {
        const seq = count(event['seq']);
        if (seq <= state.seq) continue;
        state.seq = seq;
        const time = clockOf(event['at']);
        switch (event['type']) {
            case 'state':
                state.messages = [];
                state.streaming = '';
                for (const entry of records(event['history'])) {
                    if (entry['role'] === 'person') add(state, 'you', text(entry['text']), time);
                    else finish(state, entry, time);
                }
                state.running = event['running'] === true;
                break;
            case 'person':
                add(state, 'you', text(event['text']), time);
                state.streaming = '';
                state.calls = [];
                state.note = '';
                state.running = true;
                break;
            case 'note':
                state.note = (state.note + text(event['delta'])).slice(-NOTE_KEPT);
                break;
            case 'say': {
                const index = agentMessage(state, time);
                const message = state.messages[index] as ChatMessage;
                state.messages[index] = { ...message, text: message.text + text(event['delta']) };
                break;
            }
            case 'tool': {
                const summary = text(event['summary']);
                state.note = '';
                state.calls.push({ id: text(event['id']), line: text(event['name']) + (summary ? ` — ${summary}` : '') });
                break;
            }
            case 'toolDone': {
                const index = state.calls.findIndex((call) => call.id === text(event['id']));
                const call = state.calls[index];
                if (call) state.calls[index] = { id: call.id, line: `${event['ok'] === true ? '✓ ' : '✗ '}${call.line} → ${text(event['result'])}` };
                break;
            }
            case 'done':
                finish(state, { outcome: event['outcome'], message: event['message'], tools: [] }, time);
                state.running = false;
                state.note = '';
                state.done += 1;
                break;
        }
    }
    return { next: state };
}

/** A message as the chat's message list shows it */
export interface ChatRow {
    readonly id: string;
    readonly author: string;
    readonly text: string;
    readonly time: string;
}

const OUTCOME_WORDS: Readonly<Record<string, string>> = { stopped: 'chat.stopped', limit: 'chat.limit', refused: 'chat.refused', failed: 'chat.failed', budget: 'chat.budget' };

/** The text of a message: once the agent's turn ended, with its steps and how it ended when not plainly finished */
function messageText(message: ChatMessage, words: Words): string {
    if (message.done === undefined) return message.text;
    const { steps, outcome, message: said } = message.done;
    const stepsLine = steps === 0 ? '' : steps === 1 ? say(words, 'chat.oneStep') : fill(say(words, 'chat.steps'), { count: steps });
    const outcomeLine = outcome !== 'finished' || said ? said || (OUTCOME_WORDS[outcome] === undefined ? '' : say(words, OUTCOME_WORDS[outcome])) : '';
    const extra = [stepsLine && `_${stepsLine}_`, outcomeLine && `**${outcomeLine}**`].filter(Boolean).join(' · ');
    const full = extra ? (message.text ? `${message.text}\n\n${extra}` : extra) : message.text;
    return full === '' ? say(words, 'chat.done') : full;
}

/**
 * What the chat shows of the conversation: its messages and the agent's calls by id, whether a turn runs and Continue
 * shows (after a turn that reached a limit), what the agent notes, and the line over the chat bar: working while a turn
 * runs, else what was last said of a request (`said`: refused, or the agent's events lost)
 */
export function chatShown(held: unknown, said: unknown, words: Words): {
    messages: Record<string, ChatRow>;
    calls: Record<string, ChatCall>;
    hasMessages: boolean;
    noMessages: boolean;
    working: boolean;
    notWorking: boolean;
    noContinue: boolean;
    note: string;
    status: string;
    noStatus: boolean;
} {
    const state = heldOf(held);
    const rows = state.messages.map((message) => ({ id: message.id, author: say(words, message.who === 'you' ? 'editor.you' : 'editor.agent'), text: messageText(message, words), time: message.time }));
    const status = state.running ? say(words, 'chat.working') : text(said);
    return {
        messages: byId(rows),
        calls: byId(state.calls.filter((call) => call.id !== '')),
        hasMessages: rows.length > 0,
        noMessages: rows.length === 0,
        working: state.running,
        notWorking: !state.running,
        noContinue: state.running || state.outcome !== 'limit',
        note: state.note,
        status,
        noStatus: status === ''
    };
}

/** A thing the next request is about: a path, and the name it was given (a node as its component and key) */
interface Focus {
    readonly path: string;
    readonly label: string;
}

function focusOf(value: unknown): Focus[] {
    return records(value)
        .map((entry) => ({ path: text(entry['path']), label: text(entry['label']) }))
        .filter((entry) => entry.path !== '');
}

/** The chips of what the next request is about, each by its place (`f1`), with its name or else its path */
export function chatFocusShown(focus: unknown): { items: Record<string, { text: string }>; noFocus: boolean } {
    const list = focusOf(focus);
    return { items: Object.fromEntries(list.map((entry, index) => [`f${index + 1}`, { text: entry.label || entry.path }])), noFocus: list.length === 0 };
}

/** What the next request is about without the chip removed (`out`, its key); all of it while none is */
export function chatFocusOut(focus: unknown, out: unknown, added?: unknown): { next: Focus[] } {
    const list = focusOf(focus);
    const match = /^f(\d+)$/.exec(text(out));
    const index = match ? Number(match[1]) - 1 : -1;
    const kept = index < 0 ? list : list.filter((_, at) => at !== index);
    // A part added (`added`, the X-ray's Ask about it): the last five are kept, each path once
    const [add] = focusOf([added]);
    return { next: add === undefined || kept.some((entry) => entry.path === add.path) ? kept : [...kept, add].slice(-FOCUS_KEPT) };
}

/** How many things the next request can be about */
const FOCUS_KEPT = 5;

/**
 * The request a send makes of the agent (`POST /edit/{app}/turns`), from what the editor held when it was sent: the
 * text, the context the view shown tells (the view, and in Screens each layer that is on), the model when there is a
 * choice, what the request is about, and in the Locale view the language translated into. None while a turn runs or the
 * text is empty
 */
export function chatSend(ask: unknown): { request: Record_ | undefined } {
    if (!isRecord(ask) || ask['running'] === true) return { request: undefined };
    const said = text(ask['text']).trim();
    const app = text(ask['app']);
    if (said === '' || app === '') return { request: undefined };
    const view = text(ask['view']);
    const layers = isRecord(ask['layers']) ? ask['layers'] : {};
    const context = view in VIEW_CONTEXT
        ? [VIEW_CONTEXT[view] as string]
        : ['screens', ...new Set(LAYERS.filter((name) => layers[name] === true).map((name) => (name === 'boxes' ? 'layout' : name)))];
    const model = text(ask['model']);
    const models = isRecord(ask['models']) ? Object.keys(ask['models']).length : 0;
    const focus = focusOf(ask['focus']).map((entry) => entry.path);
    const translating = view === 'locale' ? text(ask['translating']) : '';
    return {
        request: {
            app,
            text: said,
            context,
            ...(model !== '' && models > 1 && { model }),
            ...(focus.length > 0 && { focus }),
            ...(translating !== '' && { translating }),
            at: count(ask['at'])
        }
    };
}

const money = (dollars: number): string => `$${dollars.toFixed(2)}`;

/**
 * The person's agent use from what `GET /edit/{app}/budget` answered (`{ used, total?, refusal? }`): the line in the
 * ring's tip, whether they may not ask now (the request and Send are off), and the ring: used against the whole budget
 * in cents, its tone warning from four fifths and danger once spent or refused. Nothing to show without a budget
 */
export function budgetShown(read: unknown, words: Words): { line: string; noBudget: boolean; chatOff: boolean; used: number; total: number; tone: string } {
    const budget = isRecord(read) ? read : {};
    const used = count(budget['used']);
    const limited = typeof budget['total'] === 'number' && Number.isFinite(budget['total']);
    const total = limited ? (budget['total'] as number) : 0;
    const spent = limited && used >= total;
    const refusal = text(budget['refusal']);
    const line = refusal
        ? (spent ? fill(say(words, 'chat.spentByHand'), { total: money(total) }) : refusal)
        : limited ? fill(say(words, 'chat.budgetLine'), { used: money(used), total: money(total), left: money(Math.max(0, total - used)) }) : '';
    const cents = limited ? Math.round(Math.min(used, total) * 100) : 0;
    const whole = limited ? Math.max(1, Math.round(total * 100)) : 1;
    const tone = refusal || spent ? 'danger' : cents >= whole * 0.8 ? 'warning' : 'accent';
    return { line, noBudget: line === '', chatOff: refusal !== '', used: cents, total: whole, tone };
}
