import type { ControllerContext } from '@punyts/stateui';
import { fillText, isPluralForms, textPlaceholders } from '@punyts/stateui-app';

/**
 * Fills a templated text (docs/design/stateui-page-gaps.md): when `_text` holds placeholders (`{used} of {limit:number}`)
 * and `values` holds any, the runtime property `filled` is the text with each one replaced by its value, written in
 * the language of `$.locale`. When `_text` is plural forms (`{ one: "{count} part", other: "{count} parts" }`), `filled`
 * is the form `values.count` chooses in that language, filled the same way. Otherwise `filled` is empty and the view
 * shows `_text` as it is. Values are written as text, never markup
 */
export default function controller({ store, basePath }: ControllerContext) {
    const refresh = (): void => {
        const text = store.get<unknown>(`${basePath}._text`);
        // each placeholder is read by its path: a value linked by node reference is not an own key of the object
        const names = isPluralForms(text) || typeof text === 'string' ? textPlaceholders(text).map((placeholder) => placeholder.name) : [];
        if (isPluralForms(text) && !names.includes('count')) names.push('count');
        const values: Record<string, unknown> = {};
        for (const name of names) {
            const value = store.get<unknown>(`${basePath}.values.${name}`);
            if (value !== undefined) values[name] = value;
        }
        const some = Object.keys(values).length > 0;
        const locale = typeof store.get<unknown>('$.locale') === 'string' ? store.get<string>('$.locale') : undefined;
        let filled = '';
        if (isPluralForms(text)) filled = fillText(text, values, locale);
        else if (some && typeof text === 'string' && textPlaceholders(text).length > 0) filled = fillText(text, values, locale);
        if (store.get<unknown>(`${basePath}.filled`) !== (filled as unknown)) store.set(`${basePath}.filled`, filled);
    };
    const watched = [`${basePath}._text`, `${basePath}._text.$all`, `${basePath}.values`, `${basePath}.values.$all`, '$.locale'];
    store.on(watched, refresh);
    refresh();
    return {
        dispose: () => {
            store.off(watched, refresh);
        }
    };
}
