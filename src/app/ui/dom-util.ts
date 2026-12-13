/**
 * The few DOM helpers every view shares: fetch a section by id, show or hide it, and put the
 * focus where a controller or keyboard user expects it.
 */
import { setLang, t, type Lang } from '../i18n.ts';

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export const show = (id: string, v: boolean) => { $(id).hidden = !v; };

export function menuItems(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>('button, input, select, a')].filter((e) => {
    if ((e instanceof HTMLButtonElement || e instanceof HTMLInputElement || e instanceof HTMLSelectElement) && e.disabled) return false;
    return e.getClientRects().length > 0;
  });
}

export function markNav(el: HTMLElement) {
  el.focus({ preventScroll: true });
  el.scrollIntoView({ block: 'nearest' });
}

export function focusFirst(root: HTMLElement) {
  const el = root.querySelector<HTMLElement>('[data-focus]') ?? menuItems(root)[0];
  if (el) markNav(el);
}

/** Switch the language of the page: the texts drawn from now on, the `lang` attribute and the tab title. */
export function applyLanguage(lang: Lang) {
  setLang(lang);
  document.title = `AXIS — ${t('app.subtitle')}`;
}
