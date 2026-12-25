import { LANGUAGE_CODE, TRANSLATION_LANGUAGES } from '@punyts/stateui-app/core';

type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
type Record_ = Record<string, unknown>;

/*
 * The Locale view as a page of its own (docs/design/editor-all-stateui.md, 5b): its fields from the read and the
 * person's choices (`localeFields`), what Add and Remove do (`localeAct`), the changes of the app it sends
 * (`localeChange`, `localeSave`) and the line it says (`localeSaid`). The page's computes run them in the browser
 * (embeddedApp's functions)
 */

/** The most texts the list shows before Show more, and how many more each press shows */
export const LOCALE_PAGE_ROWS = 100;

/** The page's words, by name: each a hidden text of the page that its locale translates */
export const LOCALE_WORDS = [
    'default', 'translated', 'unsaved', 'translateInto', 'removeNamed', 'other', 'notSet', 'appNode', 'all', 'translationOf', 'row', 'libraryOnly', 'staleCount', 'linkedCount',
    'noTexts', 'noLanguages', 'noTextsHere', 'allDone', 'allDoneHere', 'codeShape', 'isDefault', 'removeConfirm', 'refusedPath', 'refusedLinked', 'refusedDefault',
    'saving', 'saved', 'refused', 'changedElsewhere', 'lang'
] as const;

const isRecord = (value: unknown): value is Record_ => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const list = (value: unknown): string[] => (Array.isArray(value) ? value.filter((each): each is string => typeof each === 'string') : []);
const fill = (word: string, values: Readonly<Record<string, string | number>>): string => word.replace(/\{(\w+)\}/g, (whole, name: string) => (name in values ? String(values[name]) : whole));

/** A language's name in the page's language (`words.lang`), or its code where the browser has none */
export function languageNamer(lang: unknown): (code: string) => string {
    let names: Intl.DisplayNames | null = null;
    try {
        names = new Intl.DisplayNames([text(lang) || 'en'], { type: 'language' });
    } catch {
        names = null;
    }
    return (code) => {
        try {
            return (names && names.of(code)) || code;
        } catch {
            return code;
        }
    };
}

/** One text of `GET views/locale` */
export interface LocaleAnswerRow {
    readonly tree: string;
    readonly path: string;
    readonly part: string;
    readonly base: string;
    readonly values: Readonly<Record<string, string>>;
    readonly library: Readonly<Record<string, string>>;
}

/** What the page reads of `GET views/locale` */
export interface LocaleAnswer {
    readonly locale: string;
    /** Whether the app names its default language: when it does not, its texts are taken to be in `en` */
    readonly localeSet: boolean;
    readonly languages: readonly string[];
    /** The languages the component library ships its own texts in (`de`, `es`, `fr`) */
    readonly library: readonly string[];
    readonly trees: readonly { readonly tree: string; readonly title: string }[];
    readonly rows: readonly LocaleAnswerRow[];
    readonly linked: number;
    /** Each stale path with how many translations it holds */
    readonly stale: readonly { readonly count: number; readonly language?: string }[];
}

/**
 * What the person chose: the language to translate into, where, Only missing and how many rows show; the languages they
 * added that the app does not hold yet (each is saved with its first translation) and Add a language's choice; the
 * language chosen in "The app's texts are written in" and not yet made the default ('' for none); and the languages Add
 * a language offers (`LOCALE_LANGUAGES`); and the language chosen in Show the app in ('' for the default)
 */
export interface LocaleChoice {
    readonly language: string;
    readonly where: string;
    readonly onlyMissing: boolean;
    readonly shown: number;
    readonly added: readonly string[];
    readonly newLanguage: string;
    readonly chosenDefault: string;
    readonly offered: readonly string[];
    readonly preview: string;
}


/**
 * What the person chose, as the page keeps it (`$.data.locale.choice`): the language to translate into, where, Only
 * missing and how many rows show; the languages they added that the app does not hold yet (each is saved with its first
 * translation), Add a language's choice and the code typed; the language chosen in "The app's texts are written in"; and
 * the language chosen in Show the app in
 */
export interface LocalePick {
    readonly language?: string;
    readonly where?: string;
    readonly onlyMissing?: boolean;
    readonly shown?: number;
    readonly added?: readonly string[];
    readonly newLanguage?: string;
    readonly otherLanguage?: string;
    readonly defaultLanguage?: string;
    readonly preview?: string;
}

/** The choice `localeFields` reads */
export interface LocaleChoice {
    readonly language: string;
    readonly where: string;
    readonly onlyMissing: boolean;
    readonly shown: number;
    readonly added: readonly string[];
    readonly newLanguage: string;
    readonly chosenDefault: string;
    readonly offered: readonly string[];
    readonly preview: string;
}

/** The read as the functions use it, or undefined while there is none */
export function localeAnswer(read: unknown): LocaleAnswer | undefined {
    if (!isRecord(read) || typeof read['locale'] !== 'string' || !Array.isArray(read['rows'])) return undefined;
    return read as unknown as LocaleAnswer;
}

/** The choice from what the page keeps: Show the app in starts at the language the board shows (`board`) */
export function localeChoice(pick: unknown, board: unknown): LocaleChoice {
    const value = isRecord(pick) ? (pick as LocalePick) : {};
    return {
        language: text(value.language),
        where: text(value.where) || 'all',
        onlyMissing: value.onlyMissing === true,
        shown: typeof value.shown === 'number' && value.shown > 0 ? value.shown : LOCALE_PAGE_ROWS,
        added: list(value.added),
        newLanguage: text(value.newLanguage),
        chosenDefault: text(value.defaultLanguage),
        offered: TRANSLATION_LANGUAGES,
        preview: text(value.preview) || text(board)
    };
}

/**
 * The Locale view's page fields (src/locale/LocalePage.ts) from the read and the person's choices: the languages with how
 * many texts each has translated (the default marked Default, a language the person added and the app does not hold yet
 * marked as saved with its first translation), Add a language's choices (the languages offered, less the default and
 * those held, and Another code, keyed `other`), the default language's choices (the default, named as not set while
 * the app names none, the languages added and those offered, less those that hold translations, in an order no choice
 * changes: the codes not offered first, then the offered ones in their order; the one chosen and not yet made the
 * default shows while it is a choice), the choices of the texts list, the rows that show and why none does
 * (for the whole app, or for the place Where names), the stale and linked lines. Each language but the default has a
 * Translate and a Remove button named with the language. The language to translate into is never the default: a
 * choice of a language neither the app nor the person holds falls back to the first. A text with the component's own translation
 * counts as translated. Show the app in offers the default, the app's languages and the library's, a library language
 * the app lacks named as built-in texts only. A language the page holds is offered by its first translation only as
 * the runtime can show it before then: a library language as built-in texts only, any other not at all. A choice no
 * longer offered falls back to the default. `words` are the page's words by
 * name (`LOCALE_WORDS`), `nameOf` a language's name in the page's language
 */
export function localeFields(answer: LocaleAnswer, choice: LocaleChoice, words: Readonly<Record<string, string>>, nameOf: (code: string) => string): Record<string, unknown> & { language: string; where: string; preview: string } {
    const fill = (text: string, values: Record<string, string | number>): string => text.replace(/\{(\w+)\}/g, (mark, name: string) => (values[name] === undefined ? mark : String(values[name])));
    const translated = (row: LocaleAnswerRow, code: string): boolean => (typeof row.values[code] === 'string' && row.values[code] !== '') || typeof row.library[code] === 'string';
    const saved = answer.languages.filter((code) => code !== answer.locale);
    const languages = [...saved, ...choice.added.filter((code, index) => code !== answer.locale && !saved.includes(code) && choice.added.indexOf(code) === index)];
    const total = answer.rows.length;
    const named = (code: string): string => nameOf(code) + ' · ' + code;
    const languageRows = [
        { id: answer.locale, code: answer.locale, name: named(answer.locale), count: words['default'] ?? '', translate: '', remove: '', isDefault: true, notDefault: false, saved: true },
        ...languages.map((code) => ({
            id: code,
            code,
            name: named(code),
            count: saved.includes(code) ? fill(words['translated'] ?? '', { count: answer.rows.filter((row) => translated(row, code)).length, total }) : (words['unsaved'] ?? ''),
            translate: fill(words['translateInto'] ?? '', { language: nameOf(code) }),
            remove: fill(words['removeNamed'] ?? '', { language: nameOf(code) }),
            isDefault: false,
            notDefault: true,
            saved: saved.includes(code)
        }))
    ];
    const addOptions: Record<string, { _label: string }> = {};
    for (const code of choice.offered) if (code !== answer.locale && !languages.includes(code)) addOptions[code] = { _label: nameOf(code) };
    addOptions['other'] = { _label: words['other'] ?? '' };
    const newLanguage = Object.hasOwn(addOptions, choice.newLanguage) ? choice.newLanguage : '';
    // The default language: the one the app has (not set while it names none), the languages the person added and the ones
    // offered, none that holds translations; the order stays when the default changes, so a keyboard moving through the
    // choices does not see them move
    const defaultCodes = [answer.locale, ...choice.added, ...choice.offered].filter((code, index, all) => all.indexOf(code) === index && !saved.includes(code));
    const defaultOptions: Record<string, { _label: string }> = {};
    for (const code of [...defaultCodes.filter((code) => !choice.offered.includes(code)), ...choice.offered.filter((code) => defaultCodes.includes(code))]) {
        defaultOptions[code] = { _label: code !== answer.locale || answer.localeSet ? nameOf(code) : fill(words['notSet'] ?? '', { name: nameOf(code) }) };
    }
    const language = languages.includes(choice.language) ? choice.language : (languages[0] ?? '');
    const titles = new Map(answer.trees.map((tree) => [tree.tree, tree.tree === 'app' ? (words['appNode'] ?? '') : tree.title || tree.tree]));
    const whereOptions: Record<string, { _label: string }> = { all: { _label: words['all'] ?? '' } };
    for (const tree of answer.trees) whereOptions[tree.tree === 'app' ? 'app' : 'screen-' + tree.tree] = { _label: titles.get(tree.tree) ?? tree.tree };
    const where = Object.hasOwn(whereOptions, choice.where) ? choice.where : 'all';
    const here = answer.rows.filter((row) => where === 'all' || where === (row.tree === 'app' ? 'app' : 'screen-' + row.tree));
    const matches = here.filter((row) => !choice.onlyMissing || !translated(row, language));
    const showing = language === '' ? [] : matches.slice(0, choice.shown);
    const rows = showing.map((row) => {
        const at = titles.get(row.tree) ?? row.tree;
        return {
            id: row.tree + ':' + row.path,
            language,
            where: at,
            part: row.part,
            base: row.base,
            value: row.values[language] ?? '',
            // The value the row was drawn with: one still equal to it was not typed, and is never saved
            drawn: row.values[language] ?? '',
            label: fill(words['translationOf'] ?? '', { part: row.part, language: nameOf(language) }),
            placeholder: row.library[language] ?? '',
            shown: fill(words['row'] ?? '', { where: at, part: row.part })
        };
    });
    const empty =
        total === 0
            ? 'noTexts'
            : languages.length === 0
              ? 'noLanguages'
              : here.length === 0
                ? 'noTextsHere'
                : where === 'all'
                  ? 'allDone'
                  : 'allDoneHere';
    const previewOptions: Record<string, { _label: string }> = { [answer.locale]: { _label: nameOf(answer.locale) } };
    for (const code of saved) previewOptions[code] = { _label: nameOf(code) };
    for (const code of answer.library) {
        if (!Object.hasOwn(previewOptions, code)) previewOptions[code] = { _label: fill(words['libraryOnly'] ?? '', { name: nameOf(code) }) };
    }
    return {
        languages: languageRows,
        addOptions,
        newLanguage,
        noOther: newLanguage !== 'other',
        defaultLanguage: choice.chosenDefault !== '' && Object.hasOwn(defaultOptions, choice.chosenDefault) ? choice.chosenDefault : answer.locale,
        defaultOptions,
        stale: fill(words['staleCount'] ?? '', { count: answer.stale.reduce((sum, path) => sum + path.count, 0) }),
        noStale: answer.stale.length === 0,
        language,
        languageOptions: Object.fromEntries(languages.map((code) => [code, { _label: nameOf(code) }])),
        where,
        whereOptions,
        onlyMissing: choice.onlyMissing,
        rows,
        hasRows: rows.length > 0,
        noRows: rows.length === 0,
        empty: rows.length > 0 ? '' : (words[empty] ?? ''),
        noMore: language === '' || matches.length <= choice.shown,
        linked: fill(words['linkedCount'] ?? '', { count: answer.linked }),
        noLinked: answer.linked === 0,
        preview: choice.preview !== '' && Object.hasOwn(previewOptions, choice.preview) ? choice.preview : answer.locale,
        previewOptions
    };
}


/**
 * The page's fields (`localeFields`) from what it holds, and `settled`, the choices as they show (a language no
 * longer held, a place gone, a preview no longer offered fall back), which the page keeps as its choice; nothing to
 * show while there is no read
 */
export function localeView(read: unknown, pick: unknown, board: unknown, words: Readonly<Record<string, string>>): Record<string, Json> {
    const answer = localeAnswer(read);
    if (answer === undefined) return { rows: [], hasRows: false, noRows: true, noMore: true, noStale: true, noLinked: true, noOther: true };
    const fields = localeFields(answer, localeChoice(pick, board), words, languageNamer(words['lang']));
    return {
        ...(fields as Record<string, Json>),
        settled: { language: fields.language, where: fields.where, preview: fields.preview, newLanguage: fields['newLanguage'] as string, defaultLanguage: fields['defaultLanguage'] as string }
    };
}

/**
 * What Add and Remove do, from the read, the choice and the language Remove was pressed for (`removing`): the
 * languages added and not saved yet (`held`, which the inspector's Translations offer a field in too); the language Add
 * adds (`addCode`, the one chosen or the code typed when Another code is chosen, trimmed) with the languages held then
 * (`addedWith`), or why it is refused (`addRefusal`: not a language code, or the default); and for Remove whether the
 * language is only held (`removeHeld`: it goes at once), the languages held without it (`addedWithout`), and the
 * question that confirms removing one the app holds, with its name and how many translations it holds (its texts', and
 * those whose text is gone)
 */
export function localeAct(read: unknown, pick: unknown, removing: unknown, words: Readonly<Record<string, string>>): Record<string, Json> {
    const answer = localeAnswer(read);
    const choice = localeChoice(pick, '');
    const nameOf = languageNamer(words['lang']);
    const saved = answer === undefined ? [] : answer.languages;
    const locale = answer === undefined ? '' : answer.locale;
    const held = choice.added.filter((code, index) => code !== locale && !saved.includes(code) && choice.added.indexOf(code) === index);
    const value = isRecord(pick) ? (pick as LocalePick) : {};
    const chosen = choice.newLanguage;
    const code = chosen === 'other' ? text(value.otherLanguage).trim() : chosen;
    let addCode: string | null = null;
    let addRefusal = '';
    if (answer !== undefined && code !== '') {
        if (!LANGUAGE_CODE.test(code)) addRefusal = text(words['codeShape']);
        else if (code === locale) addRefusal = fill(text(words['isDefault']), { name: nameOf(locale) });
        else addCode = code;
    }
    const gone = text(removing);
    const count = answer === undefined || gone === '' ? 0 : answer.rows.filter((row) => typeof row.values[gone] === 'string').length + answer.stale.filter((path) => path.language === gone).reduce((sum, path) => sum + path.count, 0);
    return {
        held,
        addCode,
        addRefusal,
        addedWith: addCode === null || saved.includes(addCode) || held.includes(addCode) ? held : [...held, addCode],
        removeHeld: gone !== '' && !saved.includes(gone),
        addedWithout: held.filter((each) => each !== gone),
        removeQuestion: gone === '' ? '' : fill(text(words['removeConfirm']), { name: nameOf(gone), count }),
        removeFor: gone
    };
}

/**
 * The change of the app the person asked for (`go`): `remove` the language Remove was confirmed for, `default` the
 * language chosen in "The app's texts are written in" made the default (nothing when it already is and the app names
 * it), `stale` every translation whose text is gone; null while nothing is asked or there is no read. Sent at the
 * revision the page holds, which the effect adds
 */
export function localeChange(app: unknown, read: unknown, pick: unknown, go: unknown, removing: unknown, retry?: unknown): Record<string, Json> | null {
    const answer = localeAnswer(read);
    if (typeof app !== 'string' || app === '' || answer === undefined) return null;
    // A change asked again after a conflict carries its stamp, so the same request goes once more
    const again: Record<string, Json> = typeof retry === 'number' && retry > 0 ? { retry } : {};
    if (go === 'remove') {
        const code = text(removing);
        return code !== '' && code !== answer.locale && answer.languages.includes(code) ? { app, language: code, remove: true, ...again } : null;
    }
    if (go === 'default') {
        const code = localeChoice(pick, '').chosenDefault || answer.locale;
        return code === answer.locale && answer.localeSet ? null : { app, default: code };
    }
    if (go === 'stale') return answer.stale.length > 0 ? { app, removeStale: true } : null;
    return null;
}

/**
 * The translations typed and not yet saved: each row of the list as it was when typing paused (`typed`) whose text
 * differs from the one it was drawn with (`drawn`) and from the one the app holds in the language picked, set, or
 * removed when the field is cleared; null while none differs. A row only drawn again from a read is not typed, so a
 * translation changed elsewhere since (the inspector's) is never written back from it. `retry` sends the same writes again (after a conflict, once the app's revision moved on)
 */
export function localeSave(app: unknown, read: unknown, typed: unknown, language: unknown, retry: unknown, removing?: unknown): Record<string, Json> | null {
    const answer = localeAnswer(read);
    if (typeof app !== 'string' || app === '' || answer === undefined || !Array.isArray(typed)) return null;
    // The rows are saved in the language they were typed in, which the language picked may have left since; a language
    // the app no longer holds, and that is not the one picked, was removed meanwhile, and its rows would write it back
    const first = typed.find((each) => isRecord(each) && typeof each['language'] === 'string');
    const code = isRecord(first) ? text(first['language']) : text(language);
    // A language being removed (Remove asked, not yet answered) takes its rows with it
    if (code === '' || code === answer.locale || code === text(removing) || (code !== text(language) && !answer.languages.includes(code))) return null;
    const held = new Map(answer.rows.map((row) => [`${row.tree}:${row.path}`, row]));
    const writes: Record<string, Json>[] = [];
    for (const each of typed) {
        if (!isRecord(each) || typeof each['id'] !== 'string' || typeof each['value'] !== 'string' || (each['language'] !== undefined && each['language'] !== code)) continue;
        if (typeof each['drawn'] === 'string' && each['value'] === each['drawn']) continue;
        const row = held.get(each['id']);
        if (row === undefined) continue;
        const value = each['value'].trim() === '' ? '' : each['value'];
        const before = typeof row.values[code] === 'string' ? row.values[code] : '';
        if (value === before) continue;
        writes.push(value === '' ? { tree: row.tree, op: 'remove', path: row.path } : { tree: row.tree, op: 'set', path: row.path, value });
    }
    if (writes.length === 0) return null;
    return { app, language: code, writes, ...(typeof retry === 'number' && retry > 0 && { retry }) };
}

/** One error of a refused change as the route answers it */
interface LocaleRefusalError {
    readonly code?: string;
    readonly severity?: string;
    readonly statePath?: string;
    readonly message?: string;
}

/**
 * A change refused, in the person's words: the word for the first error that is not a warning, and the path it
 * names. A translation that names a text that is gone (`SUI-LOCALE-PATH`, which also refuses a default language
 * while the app holds stale translations), a linked text (`SUI-LOCALE-LINKED`), and a default language that holds
 * translations (`SUI-LOCALE-BASE`); undefined for any other error, which the catalog's message says
 */
export function localeRefusal(errors: unknown): { readonly word: string; readonly path: string } | undefined {
    const words: Record<string, string> = { 'SUI-LOCALE-PATH': 'refusedPath', 'SUI-LOCALE-LINKED': 'refusedLinked', 'SUI-LOCALE-BASE': 'refusedDefault' };
    const first = Array.isArray(errors) ? (errors as (LocaleRefusalError | null)[]).find((error) => isRecord(error) && error.severity !== 'warning') : undefined;
    if (!first || typeof first.code !== 'string' || !Object.hasOwn(words, first.code)) return undefined;
    return { word: words[first.code] as string, path: typeof first.statePath === 'string' ? first.statePath : '' };
}

/** A status of a request effect: its state and when it was written */
const stateOf = (status: unknown): { state: string; at: number } => (isRecord(status) ? { state: text(status['state']), at: typeof status['at'] === 'number' ? status['at'] : 0 } : { state: '', at: 0 });

/**
 * The line the page says, from the last thing that happened: a save or a change of the app under way (Saving…),
 * answered (Saved) or refused, or a language Add refused (`addRefusal` at `addAt`). A refusal is said in the person's
 * words: changed elsewhere (a conflict), a text that is gone, a linked text, a default that holds translations (named
 * with the language `go` was asked for), else the route's own message. `refusal` shows in the alert, `status` in the
 * line at the top
 */
export function localeSaid(save: unknown, saveError: unknown, change: unknown, changeError: unknown, addRefusal: unknown, addAt: unknown, pick: unknown, read: unknown, words: Readonly<Record<string, string>>): Record<string, Json> {
    const nameOf = languageNamer(words['lang']);
    const answer = localeAnswer(read);
    const said = (status: string, refusal: string): Record<string, Json> => ({ status, refusal, noRefusal: refusal === '', refusalOpen: refusal !== '' });
    const refused = (error: unknown, path: string): string => {
        const failure = isRecord(error) ? error : {};
        if (failure['status'] === 409) return text(words['changedElsewhere']);
        const body = isRecord(failure['value']) ? failure['value'] : {};
        const known = localeRefusal(body['errors']);
        if (known !== undefined) return fill(text(words[known.word]), { path: known.path || path, name: nameOf(localeChoice(pick, '').chosenDefault || (answer?.locale ?? '')) });
        const errors = Array.isArray(body['errors']) ? (body['errors'] as unknown[]).filter(isRecord) : [];
        const first = errors.find((each) => each['severity'] !== 'warning') ?? errors[0];
        return text(first?.['message']) || text(body['message']) || text(words['refused']);
    };
    const events = [
        { ...stateOf(save), error: saveError },
        { ...stateOf(change), error: changeError },
        { state: text(addRefusal) === '' ? '' : 'added', at: typeof addAt === 'number' ? addAt : 0, error: null }
    ].filter((each) => each.state !== '');
    if (events.some((each) => each.state === 'loading')) return said(text(words['saving']), '');
    const last = events.sort((a, b) => b.at - a.at)[0];
    if (last === undefined) return said('', '');
    if (last.state === 'added') return said('', text(addRefusal));
    if (last.state === 'error') return said('', refused(last.error, ''));
    return said(text(words['saved']), '');
}
