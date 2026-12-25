import type { ControllerContext } from '@punyts/stateui';
import { failingRule } from './rules.js';
import type { FieldSettings } from './rules.js';

/** The event a field raises on its host when it connects; a form listens for it. Bubbles and is composed */
export const FIELD_CONNECT_EVENT = 'ui-field-connect';

/** The title positions a form gives its fields (its `titlePosition`) */
export const FORM_TITLE_POSITIONS: readonly string[] = ['top', 'left', 'inner', 'hidden'];

/** Who runs the field's validation: the field itself (`none`) or a form that validates on `blur`, `change` or `submit` */
export type FieldManaged = 'none' | 'blur' | 'change' | 'submit';

/** The `detail` of `ui-field-connect`: what a form needs to find and drive a field without walking state */
export interface FieldConnect {
    /** The node key: the last segment of the field's path */
    readonly key: string;
    /** The field's host element (document order, focus) */
    readonly element: Element;
    /** The current failing rule's name, or an empty string */
    readonly error: string;
    /** The current value (`checked` for a field whose value lives there) */
    readonly value: unknown;
    /** Whether the value differs from the baseline */
    readonly dirty: boolean;
    /** Runs the rules and sets `error`; returns the failing rule's name or an empty string */
    validate(): string;
    /** Restores the baseline value and clears `error`, `touched` and `dirty` */
    reset(): void;
    /** Takes the current value as the new baseline and clears `dirty` */
    rebase(): void;
    /** Hands validation to a form (a mode other than `none` stops the field validating itself on `change`) */
    setManaged(mode: FieldManaged): void;
    /** Disables the control from outside, on top of the field's own `disabled` */
    setDisabled(flag: boolean): void;
    /** Moves focus to the control */
    focus(): void;
    /**
     * Gives the field its form's `titlePosition`, which a field at `auto` follows: written as the host attribute
     * `form-title-position` that the shared `field.css` reads
     */
    setFormTitlePosition(position: string): void;
    /** Registers a function that runs once when the field is removed; a form drops the field there */
    onRelease(callback: () => void): void;
    /** Registers a function that runs whenever the field's `error` or `dirty` is written, whatever wrote it (a `clear`, a `reset`, a validation) */
    onStatus(callback: () => void): void;
    /**
     * Brings the work the field has under way to an end (a file transfer, a pending save, which it starts at once) and
     * returns a promise that resolves when that work has ended, whatever its outcome; undefined when there is none. A form
     * calls it before it validates for a submit, and again after each promise, until no field has work under way
     */
    settle(): Promise<void> | undefined;
}

/** Promises a field hands out from `settle`, resolved together by `wake` when its work under way ends or changes */
export interface FieldWaiters {
    /** A promise that resolves at the next `wake` */
    wait(): Promise<void>;
    /** Resolves every promise handed out so far */
    wake(): void;
}

/** Makes the waiters of a field's `settle` */
export function createWaiters(): FieldWaiters {
    const waiting: Array<() => void> = [];
    return {
        wait: () => new Promise<void>((resolve) => waiting.push(resolve)),
        wake: () => {
            for (const resolve of waiting.splice(0)) resolve();
        }
    };
}

/** The names a field's controller members take in its view; every field of the family uses these */
export interface FieldMembers {
    /** The CSS length a field's `width` stands for: `fill` is the whole row, `auto` fits the content, a number is a `ch` count */
    widthOf(width: unknown): string;
    /** The `aria-describedby` of the control: the ids of the help and error text that are shown (null when neither is) */
    describedBy(help: unknown, message: unknown): string | null;
    /** The control's `onblur`: the field has been touched */
    onBlur(): void;
    /** Runs the rules and sets `error`; returns the failing rule's name or an empty string */
    validate(): string;
    /** Restores the baseline value and clears `error`, `touched` and `dirty` */
    reset(): void;
    /** Moves focus to the control (the element with id `control`; for a group that cannot take focus, its checked or first enabled input) */
    focus(): void;
    /** Empties the value, writes data and clears `error` */
    clear(): void;
    dispose(): void;
}

/** What a field may add to the base behaviour */
export interface FieldOptions {
    /**
     * A rule of the field's own that comes before every other: a non-empty name fails validation with that name. A number
     * field uses it for text that is not a number, which is not in `value`, so the other rules cannot see it
     */
    readonly entryRule?: () => string;
    /**
     * Makes `entryRule` the only rule: when it finds nothing wrong the value is valid, and the shared rules (`required`, `min`,
     * `max`, ...) are not run. A field whose value is not a string, number or list (a date range) judges it all itself
     */
    readonly exclusive?: boolean;
    /**
     * The title positions the field takes from its form (`setFormTitlePosition`); the form's other positions put its title at
     * top. All of `FORM_TITLE_POSITIONS` when absent
     */
    readonly titlePositions?: readonly string[];
    /** Makes the value the `clear` command writes, a new one each time; without it `clear` writes `false`, an empty list or an empty string by the kind of the first value */
    readonly empty?: () => unknown;
    /** Runs first in every reset (the `reset` command and a form's reset of the field), before the baseline is restored; a field that holds work under way (a file transfer) stops it here */
    readonly onReset?: () => void;
    /**
     * The field's `settle` (see `FieldConnect`): a field that holds work under way (a file transfer, a save) finishes it
     * and returns a promise for its end, or undefined when it has none. Without it a field has nothing to settle
     */
    readonly settle?: () => Promise<void> | undefined;
    /**
     * Watches writes inside the value as well as to it, for a value that is an object written a part at a time (a
     * rich-text value, block by block). The writes of one task are taken together: `dirty`, validation and
     * `change` follow once, in a microtask
     */
    readonly deep?: boolean;
}

/** The element of a field as the command dispatcher sees it */
interface CommandHost {
    commands?: Record<string, () => void>;
}

/** The ids the field views give the help text and the error text; `describedBy` returns them */
export const FIELD_IDS = { help: 'help', error: 'error' } as const;

/** A length the `width` property may name besides `auto` and `fill`: a number with a ch, rem, px or % unit */
const FIELD_LENGTH = /^(0|[1-9][0-9]*)([.][0-9]+)?(ch|rem|px|%)$/;

/** The field's width as a CSS length: `auto` fits the content, a length is itself, and `fill` or anything else fills the place */
export function fieldWidth(width: unknown): string {
    if (width === 'auto') return 'fit-content';
    if (typeof width === 'string' && FIELD_LENGTH.test(width)) return width;
    return '100%';
}

/** The message the `_errors` map holds for the rule named by `error` */
export function fieldMessage(errors: unknown, error: unknown): string {
    if (typeof error !== 'string' || error === '' || typeof errors !== 'object' || errors === null) return '';
    const message = Object.hasOwn(errors, error) ? (errors as Record<string, unknown>)[error] : undefined;
    return typeof message === 'string' ? message : '';
}

/** The empty value of the same kind as the baseline: `false`, an empty list or an empty string */
function emptyLike(value: unknown): unknown {
    if (typeof value === 'boolean') return false;
    return Array.isArray(value) ? [] : '';
}

const isPlain = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

const isShown = (text: unknown): boolean => typeof text === 'string' && text !== '';

/** The ids of the help and error text for `aria-describedby`: only text that is rendered can describe the control */
export function fieldDescribedBy(help: unknown, message: unknown): string | null {
    const ids: string[] = [];
    if (isShown(help)) ids.push(FIELD_IDS.help);
    if (isShown(message)) ids.push(FIELD_IDS.error);
    return ids.length > 0 ? ids.join(' ') : null;
}

/**
 * The part of a field's controller every field has. It keeps two runtime properties in step with the node, because a
 * view binding on an object (`_errors`) does not re-run when only a message inside it changes:
 * - `glyph`: the field's view draws its icon with a `<ui-icon state=".glyph">`, so `icon` is copied to `glyph.name`
 *   (only in a field that has `icon`; one without it declares no `glyph`);
 * - `message`: the text of `_errors` for the rule named by `error` (empty when there is none), which the view shows.
 * It also owns the field's validation: the baseline value (taken at mount), the rules, the runtime properties `error`,
 * `touched` and `dirty`, the commands `validate` and `reset` and the `change` event (`detail: { value }`, raised on every
 * change of `value`) and the `leave` event (`detail: { value }`, raised when the focus moves out of the field, not to
 * another of its own controls). A field validates itself on `change` once it is touched. A field whose value lives in another
 * property (`checked`) passes `valueName`.
 * It returns the members the view calls (`widthOf`, `describedBy`, `onBlur`); a field's own controller returns them,
 * together with anything its control needs.
 * The field also raises `invalid` (`detail: { rule }`) on every failing validation and `valid` (`detail: { value }`) when
 * a validation passes after one failed; `options.entryRule` adds a rule that is checked first; it answers the commands `focus` and `clear`; and on attach it dispatches the
 * bubbling, composed `ui-field-connect` event whose detail is a `FieldConnect`, so a form finds it. With no form
 * listening nothing happens. On dispose the connect interface is released (`onRelease` callbacks run once). Its
 * `settle` is `options.settle` (nothing to settle without it, and after dispose).
 * With `keepTyped` true, a value set from elsewhere while the control has the focus does not replace what was typed
 * in it: the value typed is set again. Once the control is left, or the field is cleared or reset, values show as set
 */
export function createField({ element, store, basePath }: ControllerContext, valueName = 'value', options: FieldOptions = {}): FieldMembers {
    const iconPath = `${basePath}.icon`;
    const syncGlyph = (): void => {
        // A field without an `icon` property has no glyph to keep
        const icon = store.get<unknown>(iconPath);
        if (icon === undefined) return;
        store.set(`${basePath}.glyph.name`, typeof icon === 'string' ? icon : '');
    };
    const messagePaths = [`${basePath}.error`, `${basePath}._errors`, `${basePath}._errors.$all`];
    const syncMessage = (): void => {
        store.set(`${basePath}.message`, fieldMessage(store.get<unknown>(`${basePath}._errors`), store.get<unknown>(`${basePath}.error`)));
    };
    const valuePath = `${basePath}.${valueName}`;
    const read = (name: string): unknown => store.get<unknown>(`${basePath}.${name}`);
    const same = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);
    //a copy: the store may change an object value in place, and the baseline must stay what the field started with
    const snapshot = (value: unknown): unknown => (typeof value === 'object' && value !== null ? JSON.parse(JSON.stringify(value)) : value);
    let baseline = snapshot(store.get<unknown>(valuePath));
    let announced = JSON.stringify(baseline);
    const settings = (): FieldSettings => ({
        required: read('required') === true,
        minLength: typeof read('minLength') === 'number' ? (read('minLength') as number) : 0,
        maxLength: typeof read('maxLength') === 'number' ? (read('maxLength') as number) : 0,
        min: read('min'),
        max: read('max'),
        step: typeof read('step') === 'number' ? (read('step') as number) : 0,
        minSelected: typeof read('minSelected') === 'number' ? (read('minSelected') as number) : 0,
        maxSelected: typeof read('maxSelected') === 'number' ? (read('maxSelected') as number) : 0,
        pattern: typeof read('pattern') === 'string' ? (read('pattern') as string) : ''
    });
    const raise = (name: string, detail: unknown): void => {
        element.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
    };
    const validate = (): string => {
        const before = read('error');
        const value = store.get<unknown>(valuePath);
        const entry = options.entryRule?.() ?? '';
        const rule = entry !== '' ? entry : options.exclusive === true ? '' : failingRule(value, settings());
        store.set(`${basePath}.error`, rule);
        if (rule !== '') raise('invalid', { rule });
        else if (typeof before === 'string' && before !== '') raise('valid', { value });
        return rule;
    };
    let managed: FieldManaged = 'none';
    let released = false;
    const releases: Array<() => void> = [];
    const watchers: Array<() => void> = [];
    const statusPaths = [`${basePath}.error`, `${basePath}.dirty`];
    const onStatus = (): void => {
        for (const watcher of watchers) watcher();
    };
    const focus = (): void => {
        const control = element.shadowRoot?.querySelector<HTMLElement>('#control');
        if (!control) return;
        if (control.tabIndex >= 0) control.focus();
        else (control.querySelector<HTMLElement>('input:checked:not(:disabled)') ?? control.querySelector<HTMLElement>('input:not(:disabled)'))?.focus();
    };
    // What was typed into the control while it has the focus (keepTyped), null when nothing was or once it is left. The
    // control's input reaches the host (composed), where a capture listener runs before the control writes the value:
    // the first change of the value after it is what is typed. Logic may run between the input's listeners, so a
    // later change in the same input is a value from elsewhere
    let typed: { value: unknown } | null = null;
    let inputting = false;
    const letGo = (): void => {
        typed = null;
    };
    element.addEventListener('input', () => (inputting = true), true);
    element.addEventListener('input', () => (inputting = false));
    element.addEventListener('focusout', letGo);
    // Left: the focus moved out of the field, not to another of its own controls (a focus inside its shadow root is
    // seen from the host as the host itself)
    const left = (event: Event): void => {
        const to = (event as FocusEvent).relatedTarget;
        if (to instanceof Node && (to === element || element.contains(to))) return;
        raise('leave', { value: snapshot(store.get<unknown>(valuePath)) });
    };
    element.addEventListener('focusout', left);
    const clear = (): void => {
        letGo();
        const empty: unknown = options.empty ? options.empty() : emptyLike(baseline);
        store.set(valuePath, empty as never);
        store.set(`${basePath}.error`, '');
    };
    const rebase = (): void => {
        baseline = snapshot(store.get<unknown>(valuePath));
        store.set(`${basePath}.dirty`, false);
    };
    const reset = (): void => {
        letGo();
        options.onReset?.();
        store.set(`${basePath}.touched`, false);
        store.set(`${basePath}.error`, '');
        store.set(valuePath, snapshot(baseline) as never);
        store.set(`${basePath}.dirty`, false);
    };
    const onValue = (): void => {
        const value = store.get<unknown>(valuePath);
        //a value whose place is gone (the node's state replaced) is no edit: the field stays as it was
        if (value === undefined) return;
        if (inputting) {
            inputting = false;
            if (read('keepTyped') === true) typed = { value: snapshot(value) };
        } else if (typed && value !== undefined && element.shadowRoot?.activeElement && !same(value, typed.value)) {
            store.set(valuePath, snapshot(typed.value) as never);
            return;
        }
        const shown = JSON.stringify(value);
        if (shown === announced) return;
        announced = shown;
        store.set(`${basePath}.dirty`, !same(value, baseline));
        if (read('touched') === true && managed === 'none') validate();
        raise('change', { value: Array.isArray(value) ? [...(value as unknown[])] : isPlain(value) ? { ...value } : value });
    };
    const onBlur = (): void => {
        store.set(`${basePath}.touched`, true);
    };
    const host = element as Element & CommandHost;
    host.commands = { validate: () => void validate(), reset, focus, clear };
    let pending = false;
    const onDeepValue = (): void => {
        if (pending) return;
        pending = true;
        queueMicrotask(() => {
            pending = false;
            if (!released) onValue();
        });
    };
    const valuePaths = options.deep === true ? [valuePath, `${valuePath}.$all`] : [valuePath];
    const valueListener = options.deep === true ? onDeepValue : onValue;
    store.on(valuePaths, valueListener);
    store.on(iconPath, syncGlyph);
    store.on(messagePaths, syncMessage);
    store.on(statusPaths, onStatus);
    syncGlyph();
    syncMessage();
    const connect: FieldConnect = {
        key: basePath.slice(basePath.lastIndexOf('.') + 1),
        element,
        get error(): string {
            const error = read('error');
            return typeof error === 'string' ? error : '';
        },
        get value(): unknown {
            return store.get<unknown>(valuePath);
        },
        get dirty(): boolean {
            return read('dirty') === true;
        },
        validate,
        reset,
        rebase,
        setManaged: (mode) => {
            managed = mode;
        },
        setDisabled: (flag) => {
            store.set(`${basePath}.locked`, flag);
        },
        setFormTitlePosition: (position) => {
            const allowed = options.titlePositions ?? FORM_TITLE_POSITIONS;
            element.setAttribute('form-title-position', allowed.includes(position) ? position : 'top');
        },
        focus,
        onRelease: (callback) => {
            releases.push(callback);
        },
        onStatus: (callback) => {
            watchers.push(callback);
        },
        settle: () => (released ? undefined : options.settle?.())
    };
    raise(FIELD_CONNECT_EVENT, connect);
    return {
        widthOf: fieldWidth,
        describedBy: fieldDescribedBy,
        onBlur,
        validate,
        reset,
        focus,
        clear,
        dispose: () => {
            released = true;
            element.removeEventListener('focusout', left);
            delete host.commands;
            managed = 'none';
            watchers.length = 0;
            store.off(statusPaths, onStatus);
            for (const callback of releases.splice(0)) callback();
            store.off(valuePaths, valueListener);
            store.off(iconPath, syncGlyph);
            store.off(messagePaths, syncMessage);
        }
    };
}
