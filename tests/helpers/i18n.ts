import { setLang, t, type Key, type Lang } from '../../src/app/i18n.ts';

export type { Key, Lang };

/**
 * The app's own text for a key, in the given language, so specs never hard-code copy.
 * `setLang` writes `document.documentElement.lang`; Playwright specs run in Node, so a stand-in
 * document is supplied for the call. (Exporting the dictionaries from i18n.ts would remove this.)
 */
export function tr(lang: Lang, key: Key, ...args: (string | number)[]): string {
  const g = globalThis as unknown as { document?: { documentElement: { lang?: string } } };
  const shim = !g.document;
  if (shim) g.document = { documentElement: {} };
  try {
    setLang(lang);
    return t(key, ...args);
  } finally {
    setLang('en');
    if (shim) delete g.document;
  }
}
export const en = (key: Key, ...args: (string | number)[]) => tr('en', key, ...args);
export const es = (key: Key, ...args: (string | number)[]) => tr('es', key, ...args);
