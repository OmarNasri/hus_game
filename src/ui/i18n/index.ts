/**
 * i18n core. String tables live one per UI module in `./strings/<module>.ts`
 * (default export `{ en, fi }`, flat dotted keys) and are merged here with an
 * eager `import.meta.glob`, so new modules only add a file.
 */
import type { IEventBus, ISettings, Lang, Translate } from '../../engine/contracts';
import { createBus } from '../bus';

/** One module's strings. Keys are flat and dotted, e.g. `room.ward`. Params use `{name}`. */
export interface StringTable {
  readonly en: Readonly<Record<string, string>>;
  readonly fi: Readonly<Record<string, string>>;
}

export const LANGS: readonly Lang[] = ['fi', 'en'];
/** Settings key under which the chosen language is persisted. */
export const LANG_SETTING_KEY = 'lang';

const globbed = import.meta.glob<StringTable>('./strings/*.ts', { eager: true, import: 'default' });

/** Module name (file name without extension) to table, as found on disk. */
export const MODULE_TABLES: Readonly<Record<string, StringTable>> = Object.fromEntries(
  Object.entries(globbed).map(([path, table]) => [path.replace(/^.*\/([^/]+)\.ts$/, '$1'), table]),
);

/** Merge module tables per language. Throws if two modules define the same key. */
export function mergeTables(modules: Readonly<Record<string, StringTable>>): Record<Lang, Record<string, string>> {
  const merged: Record<Lang, Record<string, string>> = { en: {}, fi: {} };
  const owner: Record<Lang, Record<string, string>> = { en: {}, fi: {} };
  for (const [name, table] of Object.entries(modules)) {
    for (const lang of LANGS) {
      for (const [key, value] of Object.entries(table[lang])) {
        const prev = owner[lang][key];
        if (prev !== undefined) throw new Error(`i18n: key "${key}" defined in both "${prev}" and "${name}" (${lang})`);
        owner[lang][key] = name;
        merged[lang][key] = value;
      }
    }
  }
  return merged;
}

/** fi if the browser language starts with "fi", otherwise en. A `?lang=fi|en` query overrides. */
export function detectLang(navigatorLanguage: string | undefined, search = ''): Lang {
  const q = /[?&]lang=(fi|en)\b/i.exec(search);
  if (q?.[1]) return q[1].toLowerCase() as Lang;
  return (navigatorLanguage ?? '').toLowerCase().startsWith('fi') ? 'fi' : 'en';
}

export function isLang(v: unknown): v is Lang {
  return v === 'fi' || v === 'en';
}

/** Replace `{param}` placeholders. Unknown placeholders are left as written. */
export function interpolate(template: string, params?: Record<string, string | number>): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (m, name: string) => {
    const v = params[name];
    return v === undefined ? m : String(v);
  });
}

/** The `{param}` names used in a template. */
export function placeholders(template: string): string[] {
  return [...new Set([...template.matchAll(/\{(\w+)\}/g)].map((m) => m[1] as string))].sort();
}

export interface I18nOptions {
  tables?: Readonly<Record<string, StringTable>>;
  navigatorLanguage?: string;
  /** location.search, for the `?lang=` override */
  search?: string;
  /** called once per missing key */
  warn?: (message: string) => void;
}

export interface I18n {
  /** Stable translator: always uses the current language. */
  readonly t: Translate;
  readonly lang: Lang;
  /** Change language, persist it (if settings are bound) and notify listeners. */
  setLang(lang: Lang): void;
  readonly onLanguageChange: IEventBus<Lang>;
  /** Load the persisted language (if any) and persist future changes. */
  bindSettings(settings: ISettings): void;
  has(key: string): boolean;
}

export function createI18n(opts: I18nOptions = {}): I18n {
  const merged = mergeTables(opts.tables ?? MODULE_TABLES);
  const warn = opts.warn ?? ((m: string) => { if (import.meta.env?.DEV) console.warn(m); });
  const warned = new Set<string>();
  const bus = createBus<Lang>();
  let lang: Lang = detectLang(opts.navigatorLanguage, opts.search);
  let settings: ISettings | null = null;

  const t: Translate = (key, params) => {
    const s = merged[lang][key];
    if (s === undefined) {
      if (!warned.has(key)) {
        warned.add(key);
        warn(`i18n: missing key "${key}" (${lang})`);
      }
      return key;
    }
    return interpolate(s, params);
  };

  function apply(next: Lang, persist: boolean): void {
    if (next === lang) return;
    lang = next;
    if (persist) settings?.set(LANG_SETTING_KEY, next);
    bus.emit(next);
  }

  return {
    t,
    get lang() { return lang; },
    setLang: (l) => apply(l, true),
    onLanguageChange: bus,
    bindSettings(s) {
      settings = s;
      const stored = s.get<unknown>(LANG_SETTING_KEY, null);
      // An explicit `?lang=` query (smoke tests, shared links) wins over the saved setting.
      const hasQueryLang = /[?&]lang=(fi|en)\b/i.test(opts.search ?? '');
      if (isLang(stored) && !hasQueryLang) apply(stored, false);
    },
    has: (key) => merged[lang][key] !== undefined,
  };
}
