import type { ControllerContext } from '@punyts/stateui';
import { applyLinks, disposeLinks, resolveRowLinks, runtimePath, storeLibrary } from '@punyts/stateui-app/core';
import type { Link, Node } from '@punyts/stateui-app/core';

type Entry = Record<string, unknown>;

interface Instance {
    /** The template the node was made from, as JSON */
    template: string;
    links: Link[];
}

const isEntry = (value: unknown): value is Entry => value !== null && typeof value === 'object' && !Array.isArray(value);

/** Removes the property a link takes the place of, as the store refuses to alias a path that holds data */
function removeLinked(tree: Entry, nodePath: string, links: readonly Link[]): void {
    for (const link of links) {
        let holder: unknown = tree;
        for (const segment of link.statePath.slice(nodePath.length).split('.').filter(Boolean)) {
            holder = isEntry(holder) ? holder[segment] : undefined;
        }
        if (isEntry(holder)) delete holder[link.key];
    }
}

/**
 * Draws `row` once per record of `items`, every record and each at its own size. Each record gets a node at
 * `$.runtime.nodes.<path>.nodes.<key>` whose `$row` links point at the record (`items.<key>`, or `items.<index>` of a
 * list, keyed `i<index>`), so a node follows its record's fields as they change, and `row` of the node aliases the record,
 * so an event raised in it carries the record as its row. `slots` aliases that map of nodes, kept in the records' order,
 * for the view to repeat over. A record that leaves drops its node; a change of the order or of the template draws them
 * again
 */
export default function controller({ store, basePath }: ControllerContext) {
    const itemsPath = `${basePath}.items`;
    const rowPath = `${basePath}.row`;
    const nodesPath = `${runtimePath(basePath)}.nodes`;
    const instances = new Map<string, Instance>();
    let order = '';

    const nodePath = (key: string): string => `${nodesPath}.${key}`;

    /** The store creates no parents, so each missing object between `$.runtime.nodes` and the path is written first */
    const ensure = (path: string): void => {
        const segments = path.split('.');
        for (let length = 3; length <= segments.length; length++) {
            const prefix = segments.slice(0, length).join('.');
            if (store.get<unknown>(prefix) === undefined) store.set(prefix, {});
        }
    };

    const release = (key: string): void => {
        const instance = instances.get(key);
        if (!instance) return;
        disposeLinks(store, instance.links);
        store.unlink(`${nodePath(key)}.row`);
        store.delete(nodePath(key));
        instances.delete(key);
    };

    /** The records as slot keys and record paths, in order: a map's own keys, a list's positions as `i0`, `i1`… */
    const records = (): [string, string][] => {
        const items = store.get<unknown>(itemsPath);
        if (Array.isArray(items)) return items.map((_, index) => [`i${index}`, `${itemsPath}.${index}`]);
        if (isEntry(items)) return Object.keys(items).map((key) => [key, `${itemsPath}.${key}`]);
        return [];
    };

    const instantiate = (key: string, recordPath: string, template: string): void => {
        if (instances.get(key)?.template === template) return;
        release(key);
        const path = nodePath(key);
        const rewritten = resolveRowLinks(JSON.parse(template) as Node, recordPath, { path, library: storeLibrary(store) });
        const tree = rewritten.tree as unknown as Entry;
        removeLinked(tree, path, rewritten.links);
        store.set(path, tree);
        applyLinks(store, rewritten.links);
        // A press in the node raises its event with this record as its row, as in a list's slot
        store.link(`${path}.row`, recordPath);
        instances.set(key, { template, links: rewritten.links });
    };

    const refresh = (): void => {
        const row = store.get<unknown>(rowPath);
        const template = isEntry(row) ? JSON.stringify(row) : '';
        const list = template === '' ? [] : records();
        const signature = list.map(([key]) => key).join(',');
        // The map's keys keep the order they were written in, so a new order writes every node again
        if (signature !== order) {
            for (const key of Array.from(instances.keys())) release(key);
            store.set(nodesPath, {});
            order = signature;
        }
        const live = new Set(list.map(([key]) => key));
        for (const key of Array.from(instances.keys())) if (!live.has(key)) release(key);
        for (const [key, recordPath] of list) instantiate(key, recordPath, template);
    };

    ensure(nodesPath);
    if (store.get<unknown>(`${basePath}.slots`) !== undefined) store.delete(`${basePath}.slots`);
    store.link(`${basePath}.slots`, nodesPath);
    const watched = [itemsPath, `${itemsPath}.$every`, rowPath, `${rowPath}.$all`];
    store.on(watched, refresh);
    refresh();
    return {
        dispose: () => {
            store.off(watched, refresh);
            for (const key of Array.from(instances.keys())) release(key);
            store.unlink(`${basePath}.slots`);
        }
    };
}
