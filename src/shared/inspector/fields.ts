import { INSPECTOR_GROUPS, LINKED, filled, inspectorFieldKey, inspectorGroup, propertyApplies, styleLines, waitsFor } from '@punyts/stateui-app/document';
import type { InspectorGroup } from '@punyts/stateui-app/document';

export { INSPECTOR_GROUPS };
export type { InspectorGroup };

/** The groups open while `open` names none */
export const GROUPS_OPEN: readonly InspectorGroup[] = ['values', 'text', 'style'];

/**
 * What an inspector shows of a node: its properties (what is set), the values its events write (`writtenOn`, as the
 * running app holds them), or its style (its component's tokens, overridden in the node's `theme`)
 */
export type InspectorShow = 'properties' | 'events' | 'style';

/** The key of the choice that sets nothing, in `choices` and a select's options */
export const UNSET = '_unset';

type Entry = Record<string, unknown>;
const isEntry = (value: unknown): value is Entry => value !== null && typeof value === 'object' && !Array.isArray(value);

/** What a property inspector reads, as its properties hold it */
export interface InspectorInput {
    readonly shapes: unknown;
    readonly groups: unknown;
    readonly values: unknown;
    readonly hide: unknown;
    readonly choices: unknown;
    readonly notes: unknown;
    readonly replace: unknown;
    readonly linkable: boolean;
    readonly open: unknown;
    /** What is shown; properties when absent */
    readonly show?: InspectorShow;
    /** The component's tokens (`{ path, type, default }`), for the style */
    readonly tokens?: unknown;
    /** The node's `theme`, whose values override the tokens */
    readonly theme?: unknown;
    /** The node's state as the running app holds it, by property name: a state property named here shows this value */
    readonly live?: unknown;
    /** The optional parts added while they are still empty, so their fields are drawn */
    readonly added?: readonly string[];
    /**
     * The words: a group's title by group, the link button's title (`{label}`), the plural forms' note, the note under a
     * property set while it does not apply (`{names}`), the Add menu's label and Start like this
     */
    readonly words: {
        readonly groups: Readonly<Record<InspectorGroup, string>>;
        readonly link: string;
        readonly pluralForms: string;
        readonly appliesWhen?: string;
        readonly add?: string;
        readonly startLike?: string;
        /** The line under a value its events write, with `{events}` */
        readonly writtenOn?: string;
        /** A token's choice that leaves it to the theme, with `{value}` the component's default */
        readonly styleDefault?: string;
        /** The line under a look property the node leaves unset, by where its value comes from (a shape's `chosenFrom`) */
        readonly chosen?: Readonly<Record<string, string>>;
    };
}

/** How a property's field is read back: the field's state property that holds the value, and how it becomes a value */
export interface FieldWatch {
    readonly name: string;
    readonly group: InspectorGroup;
    /** The field's path below the inspector's nodes (`settings.children.f_size`), empty for a property shown without a field */
    readonly field: string;
    /** The field's property the value is in: value, or checked for a switch */
    readonly holds: 'value' | 'checked';
    /** How a field's value becomes the property's: as it is, a number, a text or number, or a choice (UNSET is empty) */
    readonly as: 'same' | 'number' | 'textOrNumber' | 'choice';
    /** Whether the value is typed, so it is raised once typing pauses */
    readonly typed: boolean;
    /** The link button's path below the inspector's nodes, when it has one */
    readonly link?: string;
    /** True for a state property shown as the running app holds it: a change goes to the app, not the node */
    readonly live?: boolean;
    /** The Start like this button's path below the inspector's nodes, when the running app holds another value */
    readonly start?: string;
    /** True for a token of the style: `name` is its path, and a change sets the node's `theme` */
    readonly token?: boolean;
}

export interface InspectorView {
    /** By group, in order: a disclosure node holding the group's fields; groups with none are left out */
    readonly nodes: Record<string, Entry>;
    readonly fields: readonly FieldWatch[];
    /** The Add menu's path below the inspector's nodes, while an optional part is empty */
    readonly add?: string;
}

/** A property's name in words: Font size for fontSize, Text for _text */
export function labelFor(name: string): string {
    const words = name.replace(/^_/, '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
    return words.charAt(0).toUpperCase() + words.slice(1);
}

const types = (shape: Entry): string[] => (Array.isArray(shape['type']) ? shape['type'].filter((each): each is string => typeof each === 'string') : typeof shape['type'] === 'string' ? [shape['type']] : []);

/** Whether a property takes a text or a number and nothing else, such as a stat's value */
export function textOrNumber(shape: Entry): boolean {
    const type = types(shape);
    return Array.isArray(shape['type']) && type.includes('string') && type.some((each) => each === 'number' || each === 'integer') && type.every((each) => each === 'string' || each === 'number' || each === 'integer');
}

/**
 * How a property is shown: a field for what one field edits (a text, number, switch, icon, a text with plural forms,
 * a text or a number), a line for a value no field edits (an object, a list, a url) that can only be linked, nothing
 * for what the component keeps while it runs and for nodes, maps and any
 */
export function shownAs(shape: Entry): 'field' | 'line' | null {
    if (shape['runtime'] === true) return null;
    if (shape['written'] === true) return 'line';
    const type = types(shape);
    if (!Array.isArray(shape['type'])) {
        const one = type[0];
        if (one === 'string' || one === 'number' || one === 'integer' || one === 'boolean' || one === 'icon') return 'field';
        return one === 'object' || one === 'array' || one === 'url' ? 'line' : null;
    }
    if (type.includes('string') && type.every((each) => each === 'string' || each === 'map')) return 'field';
    if (textOrNumber(shape)) return 'field';
    return type.length > 0 && !type.some((each) => each === 'node' || each === 'map' || each === 'any') ? 'line' : null;
}


/** A text's plural forms in one line (`one: 1 item · other: {n} items`), or undefined when the value is not that */
export function pluralForms(value: unknown): string | undefined {
    if (!isEntry(value)) return undefined;
    const forms = Object.entries(value);
    const known = ['zero', 'one', 'two', 'few', 'many', 'other'];
    if (forms.length === 0 || !forms.every(([form, text]) => known.includes(form) && typeof text === 'string')) return undefined;
    return forms.map(([form, text]) => `${form}: ${String(text)}`).join(' · ');
}

/** What a field's value saves as the property's value */
export function valueFrom(raw: unknown, as: FieldWatch['as']): unknown {
    if (as === 'choice') return raw === UNSET ? '' : raw;
    if (as === 'number') return typeof raw === 'number' ? raw : raw === '' || raw === null || raw === undefined ? undefined : Number(raw);
    if (as === 'textOrNumber') {
        const text = raw === null || raw === undefined ? '' : String(raw);
        return text.trim() !== '' && Number.isFinite(Number(text)) ? Number(text) : text;
    }
    return raw;
}

const fill = (text: string, label: string): string => text.split('{label}').join(label);

/**
 * The inspector's groups of fields for a node: each property `shapes` holds and `hide` does not name, grouped (texts,
 * settings, options, look, motion) and each drawn by its shape with the value `values` holds, or its default. A property
 * `choices` names is a choice of those options; one `notes` names shows that text in place of a field; one `replace`
 * names shows that node in place of its field, with no link button; with `linkable`
 * every property gets a link button. A group is open as `open` says, or by default the state and the texts.
 * A property whose `appliesWhen` does not hold for the node is left out, unless the node sets it: then it is drawn
 * with a note naming what it waits for. An empty optional part (`part`) is not drawn but offered in the Text group's
 * Add menu, until `added` names it. `show` says what is drawn: the properties, leaving out the values the events
 * write; those values alone (events), each with the events it is written on and its value in `live` when that names
 * it, with Start like this while that differs from the node's own; or the style (styleView)
 */
export function inspectorView(input: InspectorInput): InspectorView {
    const show = input.show ?? 'properties';
    if (show === 'style') return styleView(input);
    const shapes = isEntry(input.shapes) ? input.shapes : {};
    const groups = isEntry(input.groups) ? input.groups : {};
    const values = isEntry(input.values) ? input.values : {};
    const hide = new Set(Array.isArray(input.hide) ? input.hide.filter((each): each is string => typeof each === 'string') : []);
    const choices = isEntry(input.choices) ? input.choices : {};
    const notes = isEntry(input.notes) ? input.notes : {};
    const replace = isEntry(input.replace) ? input.replace : {};
    const open = Array.isArray(input.open) ? input.open.filter((each): each is string => typeof each === 'string') : [...GROUPS_OPEN];
    const live = isEntry(input.live) ? input.live : {};
    const added = new Set(Array.isArray(input.added) ? input.added : []);
    const children: Partial<Record<InspectorGroup, Entry>> = {};
    const fields: FieldWatch[] = [];
    /** What a condition reads of a property: the node's value, a linked one's LINKED, or the default */
    const valueOf = (name: string): unknown => {
        if (Object.hasOwn(values, name)) return values[name];
        if (isEntry(replace[name]) || typeof notes[name] === 'string') return LINKED;
        const shape = shapes[name];
        return isEntry(shape) ? shape['default'] : undefined;
    };
    const parts: string[] = [];
    for (const [name, raw] of Object.entries(shapes)) {
        if (!isEntry(raw) || hide.has(name)) continue;
        const shape = raw;
        const events = Array.isArray(shape['writtenOn']) ? shape['writtenOn'].filter((each): each is string => typeof each === 'string') : undefined;
        if ((show === 'events') !== (events !== undefined)) continue;
        const note = notes[name];
        const given = isEntry(replace[name]) ? replace[name] : undefined;
        const own = Object.hasOwn(values, name);
        const applies = propertyApplies(name, shapes, valueOf);
        if (!applies && !own) continue;
        if (shape['part'] === true && given === undefined && typeof note !== 'string' && !filled(values[name]) && !added.has(name)) {
            parts.push(name);
            continue;
        }
        const shown = given !== undefined ? 'replaced' : typeof note === 'string' ? 'note' : shownAs(shape);
        if (shown === null) continue;
        const group = inspectorGroup(name, shape, groups);
        const key = inspectorFieldKey(name);
        const label = labelFor(name);
        const isLive = events !== undefined && Object.hasOwn(live, name);
        const value = isLive ? live[name] : own ? values[name] : shape['default'];
        const at = `${group}.children.${key}`;
        let field: Entry;
        let watch: Omit<FieldWatch, 'name' | 'group' | 'link'> = { field: '', holds: 'value', as: 'same', typed: false };
        const plural = pluralForms(value);
        const options = isEntry(choices[name]) ? choices[name] : undefined;
        const listed = Array.isArray(shape['values']) && shape['values'].every((each) => typeof each === 'string' && each !== '') ? (shape['values'] as string[]) : undefined;
        if (shown === 'replaced') field = given as Entry;
        else if (shown === 'note') field = { component: 'text', muted: true, _text: `${label}: ${String(note)}` };
        else if (shown === 'line') field = { component: 'text', muted: true, _text: label };
        else if (plural !== undefined) field = { component: 'panel', padding: 'none', layout: { type: 'column', gap: 'xs' }, children: { field: { component: 'textField', size: 'sm', _label: label, value: plural, disabled: true }, note: { component: 'text', muted: true, _text: input.words.pluralForms } } };
        else if (options !== undefined) {
            const held = typeof value === 'string' && value !== '' ? value : UNSET;
            const all = Object.hasOwn(options, held) ? options : { ...options, [held]: { _label: held } };
            field = { component: 'selectField', size: 'sm', _label: label, options: all, value: held };
            watch = { field: at, holds: 'value', as: 'choice', typed: false };
        } else if (types(shape).length === 1 && types(shape)[0] === 'boolean') {
            field = { component: 'switchField', size: 'sm', _label: label, checked: value === true };
            watch = { field: at, holds: 'checked', as: 'same', typed: false };
        } else if (listed !== undefined) {
            field = { component: 'selectField', size: 'sm', _label: label, options: Object.fromEntries(listed.map((option) => [option, { _label: option }])), value: typeof value === 'string' ? value : '' };
            watch = { field: at, holds: 'value', as: 'same', typed: false };
        } else if (types(shape).length === 1 && (types(shape)[0] === 'number' || types(shape)[0] === 'integer')) {
            field = { component: 'numberField', size: 'sm', _label: label, value: typeof value === 'number' ? value : '' };
            watch = { field: at, holds: 'value', as: 'number', typed: true };
        } else {
            const either = textOrNumber(shape);
            field = { component: 'textField', size: 'sm', _label: label, value: typeof value === 'string' || (either && typeof value === 'number') ? String(value) : '' };
            watch = { field: at, holds: 'value', as: either ? 'textOrNumber' : 'same', typed: true };
        }
        const linked = shown !== 'replaced' && (input.linkable || shown === 'note' || shown === 'line') && !isLive;
        const group_ = (children[group] ??= {});
        // The field's own node sits below these wrappers: the link button's row, then the lines under it
        let inner = '';
        let link: string | undefined;
        if (linked) {
            const button = { component: 'button', variant: 'soft', icon: 'link', iconPosition: 'only', size: 'sm', _title: fill(input.words.link, label) };
            field = { component: 'panel', padding: 'none', layout: { type: 'row', gap: 'sm', align: 'end' }, children: { field: { ...field, placement: { grow: 1 } }, link: button } };
            inner = '.children.field';
            link = '.children.link';
        }
        const nodeValue = own ? values[name] : shape['default'];
        const differs = isLive && JSON.stringify(live[name]) !== JSON.stringify(nodeValue);
        const lines: Entry = {};
        if (events !== undefined && input.words.writtenOn) lines['on'] = { component: 'text', muted: true, textRole: 'caption', _text: input.words.writtenOn.split('{events}').join(events.join(', ')) };
        if (!applies) lines['waits'] = { component: 'text', muted: true, _text: fill((input.words.appliesWhen ?? '').split('{names}').join(waitsFor(name, shapes, valueOf).map(labelFor).join(', ')), label) };
        // A look property the node leaves unset shows the value it is given and says where it comes from
        const chosenFrom = !own && !isLive && typeof shape['chosenFrom'] === 'string' ? input.words.chosen?.[shape['chosenFrom']] : undefined;
        if (chosenFrom !== undefined && chosenFrom !== '' && shown !== 'replaced') lines['chosen'] = { component: 'text', muted: true, textRole: 'caption', _text: chosenFrom };
        if (differs) lines['start'] = { component: 'button', variant: 'link', size: 'sm', _title: input.words.startLike ?? '' };
        // A node `replace` gives stays where it was given: its commands read its own fields by their paths below the inspector
        if (Object.keys(lines).length > 0 && shown !== 'replaced') {
            field = { component: 'panel', padding: 'none', layout: { type: 'column', gap: 'xs' }, children: { field, ...lines } };
            inner = '.children.field' + inner;
            if (link !== undefined) link = '.children.field' + link;
        }
        group_[key] = field;
        fields.push({
            name,
            group,
            ...watch,
            field: watch.field === '' ? '' : at + inner,
            ...(link !== undefined && { link: at + link }),
            ...(isLive && { live: true }),
            ...(differs && { start: `${at}.children.start` })
        });
    }
    let add: string | undefined;
    if (parts.length > 0) {
        const options = { [UNSET]: { _label: input.words.add ?? '' }, ...Object.fromEntries(parts.map((name) => [name, { _label: labelFor(name) }])) };
        (children['text'] ??= {})['addPart'] = { component: 'selectField', size: 'sm', _label: input.words.add ?? '', options, value: UNSET };
        add = 'text.children.addPart';
    }
    const nodes: Record<string, Entry> = {};
    for (const group of INSPECTOR_GROUPS) {
        const held = children[group];
        if (held === undefined) continue;
        nodes[group] = { component: 'disclosure', open: open.includes(group), _title: input.words.groups[group], layout: { type: 'column', gap: 'sm' }, children: held };
    }
    return { nodes, fields, ...(add !== undefined && { add }) };
}

/** A token's name in words, its path below the component's group: Font size for button.font.size */
export function tokenLabel(path: string): string {
    return labelFor(path.split('.').slice(1).join(' ').replace(/ ([a-z])/g, (_, letter: string) => letter.toUpperCase()));
}

/**
 * The style: a choice for each of the component's tokens, of the theme's tokens of its type, set to the node's own
 * value or to the first choice, which leaves it to the theme and names the component's default. The style is the one
 * thing shown, so its choices sit in a plain column, not in a group that opens and closes
 */
function styleView(input: InspectorInput): InspectorView {
    const children: Entry = {};
    const fields: FieldWatch[] = [];
    for (const line of styleLines(input.tokens, input.theme)) {
        const key = inspectorFieldKey(line.path.replace(/\./g, '_'));
        const choices = line.own !== undefined && !line.choices.includes(line.own) ? [...line.choices, line.own] : line.choices;
        // A list, not a keyed map: a token reference ({radius.md}) holds dots, which a key would split as a path
        const options = [{ value: UNSET, label: (input.words.styleDefault ?? '{value}').split('{value}').join(line.default) }, ...choices.map((choice) => ({ value: choice, label: choice }))];
        children[key] = { component: 'selectField', size: 'sm', _label: tokenLabel(line.path), options, value: line.own ?? UNSET };
        fields.push({ name: line.path, group: 'style', field: `style.children.${key}`, holds: 'value', as: 'choice', typed: false, token: true });
    }
    if (fields.length === 0) return { nodes: {}, fields };
    return { nodes: { style: { component: 'panel', padding: 'none', layout: { type: 'column', gap: 'sm' }, children } }, fields };
}
