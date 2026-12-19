/**
 * A view's read request from what the page holds: every input that has a value (empty text, null and false leave it
 * out), or null while `app` has none, so nothing is read before the page knows its app. A stamp among the inputs (a
 * count or a time a rule sets) reads the view again with the rest unchanged
 */
export function viewRead(inputs: Readonly<Record<string, unknown>>): Record<string, unknown> | null {
    if (typeof inputs['app'] !== 'string' || inputs['app'] === '') return null;
    return Object.fromEntries(Object.entries(inputs).filter(([, value]) => value !== undefined && value !== null && value !== '' && value !== false));
}
