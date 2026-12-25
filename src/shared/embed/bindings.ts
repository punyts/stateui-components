/** The branches a binding may name in either app: its data, or its logic's working values */
const BRANCHES = ['$.data.', '$.work.'];

/** A path of the app inside bound to a path of the app around it */
export interface EmbedBinding {
    /** The path in the app inside (`$.work.theme.app`) */
    readonly inside: string;
    /** The path in the app around it (`$.data.app.id`) */
    readonly here: string;
}

/** Whether a path names a value below one of `roots`, with no wildcard or capture */
function isPathUnder(path: unknown, roots: readonly string[]): path is string {
    return typeof path === 'string' && roots.some((root) => path.startsWith(root) && path.length > root.length) && !/[*{}]/.test(path) && !path.split('.').includes('');
}

/**
 * The bindings of an `inputs` or `outputs` value: an object whose keys are paths of the app inside and whose values are
 * paths of the app around it, each below `$.data` or `$.work` (the logic's working values) of its app.
 * An entry with another path is left out, so a binding never reaches a node, a route or the runtime of either app
 */
export function bindingsOf(value: unknown): EmbedBinding[] {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return [];
    return Object.entries(value).flatMap(([inside, here]) => (isPathUnder(inside, BRANCHES) && isPathUnder(here, BRANCHES) ? [{ inside, here }] : []));
}

/**
 * Where a change at `path` of the app inside goes in the app around it, by the output bindings: the `here` path of the
 * binding whose `inside` is the path or holds it, with the rest of the path after it; undefined when none binds it
 */
export function outputPath(bindings: readonly EmbedBinding[], path: string): string | undefined {
    for (const { inside, here } of bindings) {
        if (path === inside) return here;
        if (path.startsWith(`${inside}.`)) return here + path.slice(inside.length);
    }
    return undefined;
}

/** Whether two JSON values are the same, so a value written back the way it came writes nothing */
export function sameJson(a: unknown, b: unknown): boolean {
    return a === b || JSON.stringify(a) === JSON.stringify(b);
}
