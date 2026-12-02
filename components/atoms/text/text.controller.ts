import type { ControllerContext } from '@punyts/stateui';
import { fillText, textPlaceholders } from '@punyts/stateui-app';

/**
 * Fills a templated text (docs/design/stateui-page-gaps.md): when `_text` holds placeholders (`{used} of {limit:number}`)
 * and `values` holds any, the runtime property `filled` is the text with each one replaced by its value, written in
 * the language of `$.locale`; otherwise `filled` is empty and the view shows `_text` as it is. Values are written as
 * text, never markup
 */
export default function controller({ store, basePath }: ControllerContext) {
    const refresh = (): void => {
        const text = store.get<unknown>(`${basePath}._text`);
        const values = store.get<unknown>(`${basePath}.values`);
        const some = typeof values === 'object' && values !== null && Object.keys(values).length > 0;
        const locale = store.get<unknown>('$.locale');
        const filled = some && typeof text === 'string' && textPlaceholders(text).length > 0 ? fillText(text, values, typeof locale === 'string' ? locale : undefined) : '';
        if (store.get<unknown>(`${basePath}.filled`) !== (filled as unknown)) store.set(`${basePath}.filled`, filled);
    };
    const watched = [`${basePath}._text`, `${basePath}.values`, `${basePath}.values.$all`, '$.locale'];
    store.on(watched, refresh);
    refresh();
    return {
        dispose: () => {
            store.off(watched, refresh);
        }
    };
}
