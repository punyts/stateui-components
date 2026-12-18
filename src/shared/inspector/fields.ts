import { INSPECTOR_GROUPS, inspectorFieldKey, inspectorGroup } from '@punyts/stateui-app/document';
import type { InspectorGroup } from '@punyts/stateui-app/document';

export { INSPECTOR_GROUPS };
export type { InspectorGroup };

/** The groups open while `open` names none */
export const GROUPS_OPEN: readonly InspectorGroup[] = ['text', 'settings'];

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
    /** The words: a group's title by group, the link button's title (`{label}`), the plural forms' note */
    readonly words: { readonly groups: Readonly<Record<InspectorGroup, string>>; readonly link: string; readonly pluralForms: string };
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
}

export interface InspectorView {
    /** By group, in order: a disclosure node holding the group's fields; groups with none are left out */
    readonly nodes: Record<string, Entry>;
    readonly fields: readonly FieldWatch[];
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
 * every property gets a link button. A group is open as `open` says, or by default the texts and settings
 */
export function inspectorView(input: InspectorInput): InspectorView {
    const shapes = isEntry(input.shapes) ? input.shapes : {};
    const groups = isEntry(input.groups) ? input.groups : {};
    const values = isEntry(input.values) ? input.values : {};
    const hide = new Set(Array.isArray(input.hide) ? input.hide.filter((each): each is string => typeof each === 'string') : []);
    const choices = isEntry(input.choices) ? input.choices : {};
    const notes = isEntry(input.notes) ? input.notes : {};
    const replace = isEntry(input.replace) ? input.replace : {};
    const open = Array.isArray(input.open) ? input.open.filter((each): each is string => typeof each === 'string') : [...GROUPS_OPEN];
    const children: Partial<Record<InspectorGroup, Entry>> = {};
    const fields: FieldWatch[] = [];
    for (const [name, raw] of Object.entries(shapes)) {
        if (!isEntry(raw) || hide.has(name)) continue;
        const shape = raw;
        const note = notes[name];
        const given = isEntry(replace[name]) ? replace[name] : undefined;
        const shown = given !== undefined ? 'replaced' : typeof note === 'string' ? 'note' : shownAs(shape);
        if (shown === null) continue;
        const group = inspectorGroup(name, shape, groups);
        const key = inspectorFieldKey(name);
        const label = labelFor(name);
        const value = Object.hasOwn(values, name) ? values[name] : shape['default'];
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
        const linked = shown !== 'replaced' && (input.linkable || shown === 'note' || shown === 'line');
        const group_ = (children[group] ??= {});
        if (linked) {
            const button = { component: 'button', variant: 'soft', icon: 'link', iconPosition: 'only', size: 'sm', _title: fill(input.words.link, label) };
            group_[key] = { component: 'panel', padding: 'none', layout: { type: 'row', gap: 'sm', align: 'end' }, children: { field: { ...field, placement: { grow: 1 } }, link: button } };
            fields.push({ name, group, ...watch, field: watch.field === '' ? '' : `${at}.children.field`, link: `${at}.children.link` });
        } else {
            group_[key] = field;
            fields.push({ name, group, ...watch });
        }
    }
    const nodes: Record<string, Entry> = {};
    for (const group of INSPECTOR_GROUPS) {
        const held = children[group];
        if (held === undefined) continue;
        nodes[group] = { component: 'disclosure', open: open.includes(group), _title: input.words.groups[group], layout: { type: 'column', gap: 'sm' }, children: held };
    }
    return { nodes, fields };
}
