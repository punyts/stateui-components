import type { ControllerContext } from '@punyts/stateui';
import { resolveNode, runtimePath, storeLibrary } from '@punyts/stateui-app/core';
import type { Node } from '@punyts/stateui-app/core';
import { withStyle } from '@punyts/stateui-app/document';
import { GROUPS_OPEN, INSPECTOR_GROUPS, UNSET, inspectorView, valueFrom } from '../shared/inspector/fields.js';
import type { FieldWatch, InspectorGroup } from '../shared/inspector/fields.js';

/** How long typing pauses before a typed value is raised */
const TYPED_MS = 600;

const GROUP_WORDS: Readonly<Record<InspectorGroup, string>> = { values: '_groupValues', text: '_groupText', settings: '_groupSettings', options: '_groupOptions', look: '_groupLook', motion: '_groupMotion', wording: '_groupWording', style: '_groupStyle' };

/**
 * Shows a node of an app as fields in groups that open and close. `show` picks what: its properties (texts, settings,
 * options, look, motion and wording), the values its events write, or its style. A property that does not apply to the
 * node as it is set is left out; an empty optional part is offered in the Add menu, and choosing one draws its field. A
 * value its events write, which `live` names, shows the running app's value: changing it raises `state` with
 * `{ name, value }` and writes nothing, and Start like this, shown while it differs from the node's own, raises
 * `change` with that value. The style draws a choice for each of `tokens`; a change writes `overrides` (the node's theme) and raises
 * `style` with `{ theme }`, the node's new theme. Each property of `shapes` (a component's property shapes) is drawn by its shape (a switch, a choice, a
 * number, a text) with its value in `values` or its default. A change of a field writes `values.<name>` and raises
 * `change` with `{ name, value }`, a typed one once typing pauses; a press of a link button raises `link` with
 * `{ name }`; a node `replace` gives a property is shown in place of its field; a group opened or closed writes `open` and
 * raises `toggle` with `{ group, open }`. The fields are drawn again only when what they are changes, not when `values`
 * alone does, so a field keeps the focus while its value is saved. A text typed into a field is kept, as typed, over a
 * later `values` (a revision read, a write's answer) until the focus leaves the field, which then shows what `values`
 * holds; the `drop` command lets go of it at once (the host's write of it was not made)
 */
export default function controller({ element, store, basePath }: ControllerContext) {
    const read = (name: string): unknown => store.get<unknown>(`${basePath}.${name}`);
    const text = (name: string): string => {
        const value = read(name);
        return typeof value === 'string' ? value : '';
    };
    const raise = (name: string, detail: unknown): void => {
        element.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
    };
    const nodesPath = `${runtimePath(basePath)}.nodes`;
    let signature = '';
    let fields: readonly FieldWatch[] = [];
    let watched: [string[], () => void][] = [];
    /** True while the inspector writes its own fields, whose changes are then not the person's */
    let writing = false;
    const timers = new Map<string, { timer: ReturnType<typeof setTimeout>; send: () => void }>();
    /** The fields typed into since the focus came to them, by name: `values` does not overwrite what they show */
    const typing = new Set<string>();
    /** The nodes last drawn, as drawn: what a field of a node `replace` gives shows once the person lets go of it */
    let lastDrawn: unknown = {};

    /** The state path of the drawn field an event passed through (the innermost node with state), or of the one with the focus */
    const fieldAt = (path: readonly EventTarget[]): string | undefined => {
        for (const each of path) {
            if (!(each instanceof Element) || each === element) continue;
            const state = each.getAttribute('state');
            if (state === null) continue;
            const at = store.resolve(state);
            return at.startsWith(`${nodesPath}.`) ? at : undefined;
        }
        return undefined;
    };
    const focusedField = (): string | undefined => {
        const chain: Element[] = [];
        let active = element.shadowRoot?.activeElement ?? null;
        while (active !== null) {
            chain.unshift(active);
            active = active.shadowRoot?.activeElement ?? null;
        }
        return fieldAt(chain);
    };
    /** What a field at a state path below the drawn nodes was drawn with */
    const drawnAt = (at: string): unknown => {
        let holder: unknown = lastDrawn;
        for (const segment of at.slice(nodesPath.length + 1).split('.')) holder = holder !== null && typeof holder === 'object' ? (holder as Record<string, unknown>)[segment] : undefined;
        return holder;
    };
    /** Shows in a field of a node `replace` gives, at a state path, what it was drawn with, when it shows a text other than that */
    const showDrawn = (at: string | undefined): void => {
        // The inspector's own fields show values (fillValues); only a node replace gives shows what it was drawn with
        if (at === undefined || fields.some((field) => field.field !== '' && at === `${nodesPath}.${field.field}`)) return;
        const shown = store.get<unknown>(`${at}.value`);
        const wanted = drawnAt(`${at}.value`);
        if (typeof shown !== 'string' || typeof wanted !== 'string' || shown === wanted) return;
        writing = true;
        try {
            store.set(`${at}.value`, wanted as never);
        } finally {
            writing = false;
        }
    };
    /** The optional parts chosen in the Add menu while still empty */
    const added = new Set<string>();

    const ensure = (path: string): void => {
        const segments = path.split('.');
        for (let length = 3; length <= segments.length; length++) {
            const prefix = segments.slice(0, length).join('.');
            if (store.get<unknown>(prefix) === undefined) store.set(prefix, {});
        }
    };

    const input = () => ({
        shapes: read('shapes'),
        groups: read('groups'),
        values: read('values'),
        hide: read('hide'),
        choices: read('choices'),
        notes: read('notes'),
        replace: read('replace'),
        linkable: read('linkable') === true,
        open: read('open'),
        show: (['properties', 'events', 'style'] as const).find((each) => each === read('show')) ?? 'properties',
        tokens: read('tokens'),
        theme: read('overrides'),
        live: read('live'),
        added: [...added],
        words: {
            groups: Object.fromEntries(INSPECTOR_GROUPS.map((group) => [group, text(GROUP_WORDS[group])])) as Record<InspectorGroup, string>,
            link: text('_link'),
            pluralForms: text('_pluralForms'),
            appliesWhen: text('_appliesWhen'),
            add: text('_add'),
            startLike: text('_startLike'),
            writtenOn: text('_writtenOn'),
            styleDefault: text('_styleDefault'),
            chosen: { theme: text('_chosenTheme'), ancestor: text('_chosenAncestor'), narrow: text('_chosenNarrow'), suggested: text('_chosenSuggested') }
        }
    });
    const entry = (value: unknown): Record<string, unknown> => (value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

    /** Each group's node merged over its components' defaults, as a document's nodes are when the app is mounted */
    const resolved = (nodes: Record<string, Record<string, unknown>>): Record<string, unknown> => {
        const library = storeLibrary(store);
        if (library === undefined) return nodes;
        return Object.fromEntries(Object.entries(nodes).map(([group, node]) => [group, resolveNode(node as unknown as Node, library, {}, { path: `${nodesPath}.${group}`, checkNames: false }).node]));
    };

    const send = (field: FieldWatch, raw: unknown): void => {
        const value = valueFrom(raw, field.as);
        if (field.token === true) {
            const theme = withStyle(read('overrides'), field.name, typeof value === 'string' && value !== '' ? value : undefined);
            if (JSON.stringify(theme) === JSON.stringify(entry(read('overrides')))) return;
            writing = true;
            try {
                store.set(`${basePath}.overrides`, theme as never);
            } finally {
                writing = false;
            }
            raise('style', { theme });
            return;
        }
        if (field.live === true) {
            if (value !== undefined && JSON.stringify(entry(read('live'))[field.name]) !== JSON.stringify(value)) raise('state', { name: field.name, value });
            return;
        }
        const values = read('values');
        const held = values !== null && typeof values === 'object' && !Array.isArray(values) ? (values as Record<string, unknown>) : {};
        if (JSON.stringify(held[field.name]) === JSON.stringify(value)) return;
        if (value === undefined) return;
        writing = true;
        try {
            store.set(`${basePath}.values`, { ...held, [field.name]: value } as never);
        } finally {
            writing = false;
        }
        raise('change', { name: field.name, value });
    };

    const flush = (): void => {
        for (const [name, pending] of Array.from(timers)) {
            clearTimeout(pending.timer);
            timers.delete(name);
            pending.send();
        }
    };

    const unwatch = (): void => {
        for (const [paths, handler] of watched) store.off(paths, handler);
        watched = [];
    };
    const watch = (paths: string[], handler: () => void): void => {
        store.on(paths, handler);
        watched.push([paths, handler]);
    };

    /** Writes each field's value from `values`, leaving a field whose value is already that, or that is being typed in */
    const fillValues = (): void => {
        const view = inspectorView(input());
        writing = true;
        try {
            for (const field of view.fields) {
                if (field.field === '' || timers.has(field.name) || typing.has(field.name)) continue;
                const drawn = store.get<Record<string, unknown>>(`${nodesPath}.${field.field}`);
                const wanted = view.nodes[field.group] === undefined ? undefined : fieldValue(view.nodes[field.group], field);
                if (drawn === undefined || wanted === undefined || JSON.stringify(drawn[field.holds]) === JSON.stringify(wanted)) continue;
                store.set(`${nodesPath}.${field.field}.${field.holds}`, wanted as never);
            }
        } finally {
            writing = false;
        }
    };

    const render = (): void => {
        const given = input();
        // What decides the fields drawn: a value set or cleared, an optional part filled or emptied, a condition met,
        // and which state properties the running app holds otherwise than the node
        const held = entry(given.values);
        const live = entry(given.live);
        const shapes = entry(given.shapes);
        const filledNow = Object.keys(held).filter((name) => held[name] !== '' && held[name] !== undefined);
        const conditioned = Object.entries(held).filter(([name]) => Object.values(shapes).some((shape) => JSON.stringify(entry(shape)['appliesWhen'] ?? '').includes(`"${name}"`)));
        const differs = Object.keys(live).filter((name) => JSON.stringify(live[name]) !== JSON.stringify(Object.hasOwn(held, name) ? held[name] : entry(shapes[name])['default']));
        const next = JSON.stringify({ show: given.show, tokens: given.tokens, theme: given.show === 'style' ? given.theme : null, shapes: given.shapes, groups: given.groups, hide: given.hide, choices: given.choices, notes: given.notes, replace: given.replace, linkable: given.linkable, words: given.words, values: Object.keys(held), filledNow, conditioned, live: Object.keys(live), differs, added: given.added });
        if (next === signature) {
            fillValues();
            return;
        }
        flush();
        signature = next;
        // What the fields being typed in show, drawn again as typed
        const typed = fields.filter((field) => typing.has(field.name) && field.field !== '').map((field) => ({ name: field.name, value: store.get<unknown>(`${nodesPath}.${field.field}.${field.holds}`) }));
        // The text of the field with the focus (one of a node `replace` gives included), drawn again as typed
        const focused = focusedField();
        const focusedText = focused === undefined ? undefined : store.get<unknown>(`${focused}.value`);
        unwatch();
        const drawn = inspectorView(given);
        fields = drawn.fields;
        writing = true;
        try {
            const nodes = resolved(drawn.nodes);
            lastDrawn = JSON.parse(JSON.stringify(nodes ?? {})) as unknown;
            store.set(nodesPath, nodes as never);
            if (focused !== undefined && typeof focusedText === 'string' && typeof store.get<unknown>(`${focused}.value`) === 'string') store.set(`${focused}.value`, focusedText as never);
            for (const each of typed) {
                const field = fields.find((one) => one.name === each.name && one.field !== '');
                if (field === undefined || each.value === undefined) typing.delete(each.name);
                else if (store.get<unknown>(`${nodesPath}.${field.field}`) !== undefined) store.set(`${nodesPath}.${field.field}.${field.holds}`, each.value as never);
            }
        } finally {
            writing = false;
        }
        for (const field of fields) {
            if (field.field !== '') {
                const at = `${nodesPath}.${field.field}.${field.holds}`;
                watch([at], () => {
                    if (writing) return;
                    const raw = store.get<unknown>(at);
                    if (!field.typed) {
                        send(field, raw);
                        return;
                    }
                    typing.add(field.name);
                    const pending = timers.get(field.name);
                    if (pending) clearTimeout(pending.timer);
                    const go = (): void => send(field, store.get<unknown>(at));
                    timers.set(field.name, { timer: setTimeout(() => { timers.delete(field.name); go(); }, TYPED_MS), send: go });
                });
            }
            if (field.link !== undefined) {
                const pressed = `${nodesPath}.${field.link}.pressed`;
                watch([pressed], () => raise('link', { name: field.name }));
            }
            if (field.start !== undefined) {
                const pressed = `${nodesPath}.${field.start}.pressed`;
                watch([pressed], () => {
                    const value = entry(read('live'))[field.name];
                    if (value === undefined) return;
                    writing = true;
                    try {
                        store.set(`${basePath}.values`, { ...entry(read('values')), [field.name]: value } as never);
                    } finally {
                        writing = false;
                    }
                    raise('change', { name: field.name, value });
                    render();
                });
            }
        }
        if (drawn.add !== undefined) {
            const at = `${nodesPath}.${drawn.add}.value`;
            watch([at], () => {
                const chosen = store.get<unknown>(at);
                if (writing || typeof chosen !== 'string' || chosen === UNSET || chosen === '') return;
                added.add(chosen);
                queueMicrotask(() => {
                    if (!disposed) render();
                });
            });
        }
        for (const group of Object.keys(drawn.nodes)) {
            const at = `${nodesPath}.${group}.open`;
            watch([at], () => {
                if (writing) return;
                const isOpen = store.get<unknown>(at) === true;
                const now = Array.isArray(read('open')) ? (read('open') as unknown[]).filter((each): each is string => typeof each === 'string') : [...GROUPS_OPEN];
                const next = isOpen ? Array.from(new Set([...now, group])) : now.filter((each) => each !== group);
                writing = true;
                try {
                    store.set(`${basePath}.open`, next as never);
                } finally {
                    writing = false;
                }
                raise('toggle', { group, open: isOpen });
            });
        }
    };

    const slotsPath = `${basePath}.slots`;
    /**
     * Points `slots` at the drawn nodes. A host that writes the node again (an editor's write) keeps what `slots` held
     * as data in place of the alias, so it is pointed again whenever it no longer reaches them
     */
    const keepSlots = (): void => {
        if (store.resolve(slotsPath) === nodesPath) return;
        if (store.get<unknown>(slotsPath) !== undefined) store.delete(slotsPath);
        store.link(slotsPath, nodesPath);
    };

    ensure(nodesPath);
    keepSlots();
    const inputs = ['show', 'tokens', 'overrides', 'shapes', 'groups', 'values', 'hide', 'choices', 'notes', 'replace', 'linkable', 'live'].flatMap((name) => [`${basePath}.${name}`, `${basePath}.${name}.$all`]).concat(slotsPath);
    /**
     * Inputs written together (a compute's outputs, one write each) are drawn once, after the last of them: drawing on
     * each would draw every field again for each input
     */
    let due = false;
    let disposed = false;
    const onInput = (): void => {
        keepSlots();
        if (writing || due) return;
        due = true;
        queueMicrotask(() => {
            due = false;
            if (!disposed) render();
        });
    };
    store.on(inputs, onInput);
    /**
     * The drawn nodes taken away under the inspector (a host writing its node again tears the old element down, and
     * with it the runtime state at its path) are drawn again once that write is done
     */
    const onNodes = (): void => {
        if (writing) return;
        queueMicrotask(() => {
            const held = store.get<unknown>(nodesPath);
            if (disposed || (held !== null && typeof held === 'object' && Object.keys(held).length > 0) || signature === '') return;
            signature = '';
            ensure(nodesPath);
            keepSlots();
            render();
        });
    };
    store.on([nodesPath], onNodes);
    /** The fields show what `values` holds and the field with the focus what it was drawn with, the text typed let go of */
    const drop = (): void => {
        typing.clear();
        fillValues();
        showDrawn(focusedField());
    };
    // The focus leaving a field lets go of its text once its value is sent; moving within a field (its own shadow DOM)
    // is not leaving it
    const onFocusOut = (event: FocusEvent): void => {
        const from = event.composedPath()[0];
        const to = event.relatedTarget;
        if (to instanceof globalThis.Node && from instanceof globalThis.Node && from.getRootNode() === to.getRootNode()) return;
        flush();
        typing.clear();
        fillValues();
        showDrawn(fieldAt(event.composedPath()));
    };
    element.addEventListener('focusout', onFocusOut as EventListener);
    const host = element as Element & { commands?: Record<string, () => void> };
    host.commands = { drop };
    render();
    return {
        dispose: () => {
            disposed = true;
            element.removeEventListener('focusout', onFocusOut as EventListener);
            delete host.commands;
            store.off([nodesPath], onNodes);
            flush();
            store.off(inputs, onInput);
            unwatch();
            store.unlink(slotsPath);
        }
    };
}

/** The value a group's node holds for a field, at the field's path below the group */
function fieldValue(group: Record<string, unknown>, field: FieldWatch): unknown {
    let holder: unknown = { [field.group]: group };
    for (const segment of field.field.split('.')) {
        holder = holder !== null && typeof holder === 'object' ? (holder as Record<string, unknown>)[segment] : undefined;
    }
    return holder !== null && typeof holder === 'object' ? (holder as Record<string, unknown>)[field.holds] : undefined;
}
