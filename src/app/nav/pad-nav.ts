/**
 * Menus driven by a controller or the keyboard: D-pad, stick, arrows and T move the focus,
 * X / A confirms, Esc / B goes back. Settings and the Rings setup move by rows; everything
 * else moves by where the controls are on screen (a menu laid out in two columns is crossed the
 * way it looks), and in order where that gives nothing: past the last line, or with no layout.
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

/** The Rings control a button belongs to. Anything else is its own stop. */
function ringsBand(el: HTMLElement): HTMLElement {
  return el.closest<HTMLElement>('.rings-maps, .rings-modes, .rings-lvl-list, .rings-setup-foot') ?? el;
}

/** Column count of a grid, from the used style (`120px 120px 120px`) or from `repeat(N, …)`. */
function gridColumns(container: HTMLElement, fallback: number): number {
  const raw = getComputedStyle(container).gridTemplateColumns;
  if (!raw || raw === 'none') return fallback;
  const lengths = raw.match(/[\d.]+px/g);
  if (lengths?.length) return lengths.length;
  const repeat = raw.match(/repeat\(\s*(\d+)/);
  return repeat ? Number(repeat[1]) : fallback;
}

/**
 * One visual line of a Rings band. Laid-out buttons share a line when their tops match, so a
 * 3-column map grid and a 2-column phone grid both come out right. With no layout yet, maps
 * fall back to 3 per line and the level list to 4.
 */
function splitBand(items: HTMLElement[]): HTMLElement[][] {
  if (items.length <= 1) return [items];
  const rects = items.map((el) => el.getBoundingClientRect());
  if (rects.some((r) => r.width > 0 && r.height > 0)) {
    const rows: HTMLElement[][] = [];
    for (let i = 0; i < items.length; i++) {
      const last = rows[rows.length - 1];
      const sameLine = last && Math.abs(rects[i].top - last[0].getBoundingClientRect().top) < 8;
      if (sameLine) last.push(items[i]);
      else rows.push([items[i]]);
    }
    return rows;
  }
  const parent = items[0].parentElement;
  const cols = parent?.classList.contains('rings-maps') ? gridColumns(parent, 3)
    : parent?.classList.contains('rings-lvl-list') ? gridColumns(parent, 4)
      : 0;
  if (!cols) return [items];
  const rows: HTMLElement[][] = [];
  for (let i = 0; i < items.length; i += cols) rows.push(items.slice(i, i + cols));
  return rows;
}

/** Map grid, route, mode, level list and the footer, each broken into the lines they actually occupy. */
export function ringsGroups(items: HTMLElement[]): HTMLElement[][] {
  const groups: HTMLElement[][] = [];
  let i = 0;
  while (i < items.length) {
    const band = ringsBand(items[i]);
    let j = i + 1;
    while (j < items.length && ringsBand(items[j]) === band) j++;
    groups.push(...splitBand(items.slice(i, j)));
    i = j;
  }
  return groups;
}

/** Same column when moving inside a grid; the chosen option when entering a section. */
function ringsLand(group: HTMLElement[], from: HTMLElement | null, fromGroup: HTMLElement[] | null, entered: boolean): HTMLElement {
  if (!entered && from && fromGroup && fromGroup.length > 1 && group.length > 1 && ringsBand(from) === ringsBand(group[0])) {
    const col = Math.max(0, fromGroup.indexOf(from));
    return group[Math.min(col, group.length - 1)];
  }
  return groupFocus(group);
}

/**
 * Same idea as settings: up and down jump a whole line, left and right stay on it.
 * A line of maps or levels is one press, so holding down crosses the menu a row at a time.
 * Entering a section lands on the option already chosen there.
 */
export function moveRings(items: HTMLElement[], cur: HTMLElement | null, vert: number, horiz: number): HTMLElement | null {
  const groups = ringsGroups(items);
  if (!groups.length) return cur;
  const here = cur;
  let gi = here ? groups.findIndex((g) => g.includes(here)) : -1;
  if (vert) {
    if (gi < 0) gi = vert > 0 ? -1 : 0;
    const from = cur;
    const fromGroup = gi >= 0 ? groups[gi] : null;
    let next = (gi + vert + groups.length) % groups.length;
    const fromBand = from ? ringsBand(from) : null;
    const destBand = ringsBand(groups[next][0]);
    if (fromBand !== destBand) {
      const inBand = groups.map((g, i) => ({ g, i })).filter((x) => ringsBand(x.g[0]) === destBand);
      const chosen = inBand.find((x) => x.g.some((e) => e.classList.contains('sel') || e.getAttribute('aria-pressed') === 'true'));
      next = (chosen ?? (vert > 0 ? inBand[0] : inBand[inBand.length - 1])).i;
    }
    cur = ringsLand(groups[next], from, fromGroup, fromBand !== destBand);
    gi = next;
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
  }
  return cur;
}

/** Two controls closer than this to the same line count as being on it (px). */
const SAME_LINE = 10;

/**
 * The control that lies nearest in the direction pressed, by where the controls are on screen.
 * A menu laid out as a grid (the main menu on a phone held sideways, a row of buttons under a
 * card) is then crossed the way it looks: down goes to the line below and stays in the column,
 * left and right stay on the line.
 *
 * Returns null when nothing lies that way, or when nothing is laid out (a test with no renderer):
 * the caller then steps through the controls in their order, which also wraps round at the ends.
 */
export function spatialNext(items: HTMLElement[], cur: HTMLElement, vert: number, horiz: number): HTMLElement | null {
  const from = cur.getBoundingClientRect();
  if (!(from.width > 0 && from.height > 0)) return null;
  const found: { el: HTMLElement; main: number; cross: number }[] = [];
  for (const el of items) {
    if (el === cur) continue;
    const r = el.getBoundingClientRect();
    if (!(r.width > 0 && r.height > 0)) continue;
    if (vert) {
      const main = vert > 0 ? r.top - from.bottom : from.top - r.bottom;
      if (main < -SAME_LINE / 2) continue; // not past this control's edge: beside it, not under or over it
      const gap = r.right < from.left ? from.left - r.right : r.left > from.right ? r.left - from.right : 0;
      const centre = Math.abs((r.left + r.right) / 2 - (from.left + from.right) / 2);
      found.push({ el, main: Math.max(0, main), cross: gap * 1000 + centre });
    } else {
      const main = horiz > 0 ? r.left - from.right : from.left - r.right;
      if (main < -SAME_LINE / 2) continue;
      const shared = Math.min(r.bottom, from.bottom) - Math.max(r.top, from.top);
      if (shared < Math.min(r.height, from.height) / 2) continue; // on another line
      found.push({ el, main: Math.max(0, main), cross: 0 });
    }
  }
  if (!found.length) return null;
  const nearest = Math.min(...found.map((f) => f.main));
  // Up and down: the nearest line first, then the control of that line closest to this column.
  const line = found.filter((f) => f.main <= nearest + (vert ? SAME_LINE : 0));
  line.sort((a, b) => a.cross - b.cross || a.main - b.main);
  return line[0].el;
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
  const top = S.overlays[S.overlays.length - 1];
  if ((top === 'settings' || top === 'rings') && (vert || horiz)) cur = top === 'settings' ? moveSettings(items, cur, vert, horiz) : moveRings(items, cur, vert, horiz);
  else {
    // By position where the controls are laid out; in their order otherwise, and past the last line.
    const go = (v: number, h: number) => {
      const to = cur ? spatialNext(items, cur, v, h) : null;
      if (to) { cur = to; markNav(to); } else step(v || h);
    };
    if (vert) go(vert, 0);
    if (horiz && cur && nudge(cur, horiz)) { /* slider or select keeps focus */ }
    else if (horiz) go(0, horiz);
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
