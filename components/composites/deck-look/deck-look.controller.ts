import type { ControllerContext } from '@punyts/stateui';

/** Where the app keeps its active theme and overlays */
const ACTIVE_THEME = '$.theme.active';
/** The modes the panel offers: the shipped mode overlays */
const MODES: readonly string[] = ['light', 'dark', 'contrast'];
/** The accents the panel offers: the theme's, then its first chart colours */
const ACCENTS: readonly string[] = ['theme', 'one', 'two', 'three', 'four', 'five'];

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/**
 * A style panel for slides: the `themes` it lists (app theme names) and the modes light, dark and high contrast set
 * `$.theme.active.theme` and `.mode` (runtime `themeName` and `mode` mark them), and `accent` takes one of the theme's
 * chart colours; link it to a deck's accent to recolour the deck's slides
 */
export default function controller({ store, basePath }: ControllerContext) {
    const copyLook = (): void => {
        const theme = text(store.get<unknown>(`${ACTIVE_THEME}.theme`));
        const mode = text(store.get<unknown>(`${ACTIVE_THEME}.mode`));
        if (store.get<unknown>(`${basePath}.themeName`) !== theme) store.set(`${basePath}.themeName`, theme);
        if (store.get<unknown>(`${basePath}.mode`) !== mode) store.set(`${basePath}.mode`, mode);
    };
    copyLook();
    const looks = [`${ACTIVE_THEME}.theme`, `${ACTIVE_THEME}.mode`];
    store.on(looks, copyLook);
    const pick = (event: Event, name: string): string => ((event.currentTarget as HTMLElement | null)?.dataset[name] ?? '');

    return {
        hasThemes: (themes: unknown): boolean => typeof themes === 'object' && themes !== null && Object.keys(themes).length > 0,
        onTheme: (event: Event) => {
            const name = pick(event, 'theme');
            if (name !== '') store.set(`${ACTIVE_THEME}.theme`, name);
        },
        onMode: (event: Event) => {
            const name = pick(event, 'mode');
            if (MODES.includes(name)) store.set(`${ACTIVE_THEME}.mode`, name);
        },
        onAccent: (event: Event) => {
            const name = pick(event, 'accent');
            if (ACCENTS.includes(name)) store.set(`${basePath}.accent`, name);
        },
        dispose: () => store.off(looks, copyLook)
    };
}
