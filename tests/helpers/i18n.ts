import { translate, type Key, type Lang } from '../../src/app/i18n.ts';

export type { Key, Lang };

/** The app's own text for a key, in the given language, so specs never hard-code copy. */
export const tr = (lang: Lang, key: Key, ...args: (string | number)[]): string => translate(lang, key, ...args);
export const en = (key: Key, ...args: (string | number)[]) => tr('en', key, ...args);
export const es = (key: Key, ...args: (string | number)[]) => tr('es', key, ...args);
