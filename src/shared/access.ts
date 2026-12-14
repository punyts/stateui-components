/**
 * What the person using an app may write, as the host tells it (`$.runtime.access`): `{ write: [pattern, ...], bound:
 * [pattern, ...] }`, path patterns in the app's names; `bound` names the dataset bindings the rights are about (`$.data.orders`, `$.data.orders.*.amount`, `$.data.workbooks.{key}`). A pattern covers
 * its matches and everything below them. With no access written, the page decides nothing and every path may be
 * written; the authority still checks each write
 */
export const ACCESS_PATH = '$.runtime.access';

/** The patterns of a list the host gave (`write` or `bound`), or undefined when it gave none */
export function accessPatterns(access: unknown, list: 'write' | 'bound' = 'write'): string[] | undefined {
    if (access === null || typeof access !== 'object' || Array.isArray(access)) return undefined;
    const patterns = (access as Record<string, unknown>)[list];
    if (!Array.isArray(patterns)) return undefined;
    return patterns.filter((pattern): pattern is string => typeof pattern === 'string');
}

/** True when a pattern covers the path: each of its steps is the same literal, `*` or `{name}` */
export function patternCovers(pattern: string, path: string): boolean {
    const want = pattern.split('.');
    const steps = path.split('.');
    if (steps.length < want.length) return false;
    return want.every((step, index) => step === '*' || /^\{[A-Za-z_][A-Za-z0-9_]*\}$/.test(step) || step === steps[index]);
}

/**
 * True when the person may write the path (links already followed): a path outside `$.data`, or outside every `bound`
 * binding when the host names them, is the app's own state and always may be; otherwise when no access was given or a
 * write pattern covers it
 */
export function mayWrite(access: unknown, path: string): boolean {
    if (path !== '$.data' && !path.startsWith('$.data.')) return true;
    const bound = accessPatterns(access, 'bound');
    if (bound !== undefined && !bound.some((pattern) => patternCovers(pattern, path))) return true;
    const patterns = accessPatterns(access);
    return patterns === undefined || patterns.some((pattern) => patternCovers(pattern, path));
}
