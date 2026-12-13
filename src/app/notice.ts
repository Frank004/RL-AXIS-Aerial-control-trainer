/**
 * A short message that does not stop the game: it sits at the bottom of the screen, takes no focus and no clicks,
 * and goes away on its own. Used for what the player should know but cannot act on mid-run (a save that failed).
 */
import { t } from './i18n.ts';
import { store } from './store.ts';

const NOTICE_ID = 'notice';
let hideTimer: ReturnType<typeof setTimeout> | undefined;

/**
 * Shows `text` inside `root` for `ms` milliseconds. The element is made on first use and reused after that.
 * The text is set as text, never parsed as markup. A new message replaces the one on screen.
 */
export function showNotice(root: HTMLElement, text: string, ms = 8000): HTMLElement {
  let el = root.querySelector<HTMLElement>(`#${NOTICE_ID}`);
  if (!el) {
    el = document.createElement('div');
    el.id = NOTICE_ID;
    el.className = 'notice';
    el.setAttribute('role', 'status'); // read out by screen readers without taking focus
    root.append(el);
  }
  el.textContent = text;
  el.hidden = false;
  clearTimeout(hideTimer);
  const shown = el;
  hideTimer = setTimeout(() => { shown.hidden = true; }, ms);
  return el;
}

/** Take the message off the page and forget its timer. For when the app stops. */
export function clearNotice(root: HTMLElement): void {
  clearTimeout(hideTimer);
  hideTimer = undefined;
  root.querySelector(`#${NOTICE_ID}`)?.remove();
}

/**
 * Tells the player, once per visit, that a save could not be written (storage blocked, missing or full).
 * The game goes on with what it has in memory. Later failures stay silent: with a full quota every save fails,
 * and the same message over and over would only get in the way.
 */
export function warnOnSaveError(root: HTMLElement): void {
  let warned = false;
  store.onSaveError = () => {
    if (warned) return;
    warned = true;
    showNotice(root, t('store.saveFailed'));
  };
}
