/**
 * Menus driven by a controller or the keyboard: D-pad, stick, arrows and T move the focus,
 * X / A confirms, Esc / B goes back. Settings move by rows; everything else moves in order.
 */
import { controller } from '../controller.ts';
import { uiRoot, stickLocked } from './screens.ts';
import { S } from '../state.ts';
import { store } from '../store.ts';
import { menuItems, markNav } from '../ui/dom-util.ts';
import { renderOverlay } from '../ui/overlays.ts';

export function nudge(el: HTMLElement, h: number): boolean {
  if (el instanceof HTMLInputElement && (el.type === 'range' || el.type === 'number')) {
    el.value = String(+el.value + h * (+el.step || 1));
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  }
  if (el instanceof HTMLSelectElement) {
    el.selectedIndex = Math.max(0, Math.min(el.options.length - 1, el.selectedIndex + h));
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  }
  if (el.dataset.act === 'rings-lvl-toggle') {
    store.prefs.ringsStartLevel = Math.max(1, Math.min(20, store.prefs.ringsStartLevel + h));
    store.savePrefs();
    renderOverlay();
    const btn = document.getElementById('rings-lvl-btn');
    if (btn) markNav(btn);
    return true;
  }
  return false;
}

export function activate(el: HTMLElement) {
  if (el instanceof HTMLButtonElement || el instanceof HTMLAnchorElement) el.click();
  else if (el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio')) el.click();
  else if (el instanceof HTMLSelectElement && el.options.length > 0) {
    el.selectedIndex = (el.selectedIndex + 1) % el.options.length;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }
}

/**
 * One settings row is one choice. Up and down jump to the next row and land on
 * the option already selected there. Left and right stay inside the row.
 * A dropdown is its own row (left and right change it). A vertical stack is
 * one button per press, because each option already sits on its own line.
 */
export function groupKey(el: HTMLElement): HTMLElement {
  const tabs = el.closest<HTMLElement>('.tabs');
  if (tabs) return tabs;
  const bind = el.closest<HTMLElement>('.bindrow');
  if (bind) return bind;
  const field = el.closest<HTMLElement>('.field');
  if (field) return el instanceof HTMLSelectElement ? el : field;
  const row = el.closest<HTMLElement>('.row');
  if (row) return row;
  return el;
}

export function settingGroups(items: HTMLElement[]): HTMLElement[][] {
  const groups: HTMLElement[][] = [];
  let key: HTMLElement | null = null;
  for (const el of items) {
    const next = groupKey(el);
    if (next !== key) { groups.push([]); key = next; }
    groups[groups.length - 1].push(el);
  }
  return groups;
}

export function groupFocus(group: HTMLElement[]): HTMLElement {
  return group.find((e) => e.classList.contains('sel') || e.getAttribute('aria-pressed') === 'true') ?? group[0];
}

export function moveSettings(items: HTMLElement[], cur: HTMLElement | null, vert: number, horiz: number): HTMLElement | null {
  const groups = settingGroups(items);
  if (!groups.length) return cur;
  const here = cur;
  let gi = here ? groups.findIndex((g) => g.includes(here)) : -1;
  if (vert) {
    if (gi < 0) gi = vert > 0 ? -1 : 0;
    gi = (gi + vert + groups.length) % groups.length;
    cur = groupFocus(groups[gi]);
    markNav(cur);
  } else if (!cur) {
    gi = 0;
    cur = groupFocus(groups[0]);
    markNav(cur);
  }
  if (!cur || !horiz) return cur;
  if (nudge(cur, horiz)) return cur;
  const g = (gi >= 0 ? groups[gi] : null) ?? [cur];
  if (g.length > 1) {
    const i = Math.max(0, g.indexOf(cur));
    cur = g[(i + horiz + g.length) % g.length];
    markNav(cur);
  } else {
    const i = Math.max(0, items.indexOf(cur));
    cur = items[(i + horiz + items.length) % items.length];
    markNav(cur);
  }
  return cur;
}

export function navigate() {
  const cycle = controller.took('cycle');
  const confirm = controller.took('confirm');
  const back = controller.took('back');
  const stickOn = !stickLocked();
  const dirs = {
    up: controller.took('up') || (stickOn && controller.took('stickUp')),
    down: controller.took('down') || (stickOn && controller.took('stickDown')),
    left: controller.took('left') || (stickOn && controller.took('stickLeft')),
    right: controller.took('right') || (stickOn && controller.took('stickRight')),
  };
  if (!stickOn) { controller.took('stickUp'); controller.took('stickDown'); controller.took('stickLeft'); controller.took('stickRight'); }
  const root = uiRoot();
  if (!root || controller.capturing) return;
  const items = menuItems(root);
  if (!items.length) return;
  let cur = items.find((e) => e === document.activeElement) ?? null;
  const step = (delta: number) => { cur = items[((cur ? items.indexOf(cur) : -1) + delta + items.length) % items.length]; markNav(cur!); };
  const vert = (dirs.down ? 1 : 0) - (dirs.up ? 1 : 0);
  const horiz = (dirs.right ? 1 : 0) - (dirs.left ? 1 : 0);
  if (vert || horiz || cycle || confirm) document.documentElement.classList.remove('touching'); // the pad or keyboard is in hand again: the ring comes back
  if (S.overlays[S.overlays.length - 1] === 'settings' && (vert || horiz)) cur = moveSettings(items, cur, vert, horiz);
  else {
    if (vert) step(vert);
    if (horiz && cur && nudge(cur, horiz)) { /* slider or select keeps focus */ }
    else if (horiz) step(horiz);
  }
  if (cycle) step(1);
  if (confirm) {
    if (cur) activate(cur);
    else {
      // Focus may have been dropped on the backdrop. X still confirms the default option.
      const fallback = items.find((e) => e.hasAttribute('data-focus'));
      if (fallback) { markNav(fallback); activate(fallback); }
      else markNav(items[0]);
    }
  }
  if (back) {
    if (S.overlays[S.overlays.length - 1] === 'rings' && S.ringsLevelOpen) {
      S.ringsLevelOpen = false;
      renderOverlay();
      const btn = document.getElementById('rings-lvl-btn');
      if (btn) markNav(btn);
    } else {
      root.querySelector<HTMLElement>('[data-back]')?.click();
    }
  }
}
