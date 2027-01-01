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
  uncover(el);
}

/**
 * A card keeps its header (and the tabs in it) at the top while it scrolls. `scrollIntoView` does not know that:
 * going up, it stops with the control under the header. Scroll the card on until the control is clear of it.
 */
function uncover(el: HTMLElement) {
  const card = el.closest<HTMLElement>('.card');
  const head = card && [...card.children].find((c) => c.tagName === 'HEADER');
  if (!card || !head || head.contains(el)) return;
  const over = head.getBoundingClientRect().bottom + 8 - el.getBoundingClientRect().top;
  if (over > 0) card.scrollTop -= over;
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
