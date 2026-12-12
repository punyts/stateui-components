import type { ControllerContext } from '@punyts/stateui';
import { figurePictures, pictureOf } from '../shared/document/picture.js';

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/**
 * A figure: one node (`content`) with a caption. In a document it is numbered, figures and tables apart, and the
 * caption starts with `_figure` or `_table` filled with its `number`. `wrap` sets it inline or floats it to `side` with
 * the text after it running around its box (`square`), its `shape` (`tight`), over it (`behind`) or under it
 * (`front`); `width` is its share of the text width. The document's export asks it for the picture it draws
 */
export default function controller({ element, basePath }: ControllerContext) {
    figurePictures.set(basePath, () => {
        const content = element.shadowRoot?.querySelector('.content');
        return content ? pictureOf(content) : Promise.resolve(undefined);
    });
    return {
        tagOf: (label: unknown, figure: unknown, table: unknown, number: unknown): string => {
            const numberText = text(number);
            if (numberText === '') return '';
            return text(label === 'table' ? table : figure).replaceAll('{number}', numberText);
        },
        dispose: () => {
            figurePictures.delete(basePath);
        }
    };
}
