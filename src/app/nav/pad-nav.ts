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
 * A dropdown alone in its row is changed with left and right. Dropdowns side by side
 * (the stick and its two axes) are one row like any other: left and right go from one to
 * the next, and confirm changes the one in focus. A vertical stack is one button per
 * press, because each option already sits on its own line.
 */
export function groupKey(el: HTMLElement): HTMLElement {
  const tabs = el.closest<HTMLElement>('.tabs');
  if (tabs) return tabs;
  const bind = el.closest<HTMLElement>('.bindrow');
  if (bind) return bind;
  const field = el.closest<HTMLElement>('.field');
  if (field) return el instanceof HTMLSelectElement && field.querySelectorAll('select').length === 1 ? el : field;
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
  return joinBar(groups);
}

/**
 * The bar of Settings on a phone held sideways: Back and the tabs share one line, so they are one row, crossed
 * in the order they are seen. Where the bar has two lines (Back over the tabs) nothing is joined, and neither
 * where nothing is laid out.
 */
function joinBar(groups: HTMLElement[][]): HTMLElement[][] {
  const ti = groups.findIndex((g) => !!g[0].closest('.tabs'));
  const before = ti > 0 ? groups[ti - 1] : null;
  if (!before || before.length !== 1) return groups;
  const back = before[0], bar = back.closest('.card > header');
  if (!bar || bar !== groups[ti][0].closest('.card > header')) return groups;
  const a = back.getBoundingClientRect();
  if (!(a.width > 0 && a.height > 0)) return groups;
  const sameLine = groups[ti].every((tab) => {
    const b = tab.getBoundingClientRect();
    return b.height > 0 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) >= Math.min(a.height, b.height) / 2;
  });
  if (!sameLine) return groups;
  const line = [back, ...groups[ti]].sort((x, y) => x.getBoundingClientRect().left - y.getBoundingClientRect().left);
  return [...groups.slice(0, ti - 1), line, ...groups.slice(ti + 1)];
}

export function groupFocus(group: HTMLElement[]): HTMLElement {
  return group.find((e) => e.classList.contains('sel') || e.getAttribute('aria-pressed') === 'true') ?? group[0];
}

/** Two controls whose tops are this close are on one line. */
const SAME_LINE = 10;

/** Whether a control has a place on the page (nothing has one where there is no layout, as in a unit test). */
const laidOut = (r: DOMRect) => r.width > 0 || r.height > 0;
const midX = (r: DOMRect) => (r.left + r.right) / 2, midY = (r: DOMRect) => (r.top + r.bottom) / 2;

/**
 * A row whose options did not fit one line and took a second (a phone): the option of the next line
 * that way, the one under or over this one. Null when this is the row's last line that way.
 */
function lineWithin(g: HTMLElement[], here: HTMLElement, vert: number): HTMLElement | null {
  const r = here.getBoundingClientRect();
  if (!laidOut(r)) return null;
  let best: HTMLElement | null = null, bestDy = Infinity, bestDx = Infinity;
  for (const e of g) {
    if (e === here) continue;
    const b = e.getBoundingClientRect();
    const dy = (midY(b) - midY(r)) * vert;
    if (!laidOut(b) || dy <= SAME_LINE) continue; // on this line, or the other way
    const dx = Math.abs(midX(b) - midX(r));
    if (dy < bestDy - SAME_LINE || (Math.abs(dy - bestDy) <= SAME_LINE && dx < bestDx)) { best = e; bestDy = dy; bestDx = dx; }
  }
  return best;
}

/**
 * Where the focus lands in a row entered from above or below. A row on one line: the option chosen there.
 * A row that took two lines: the line met first, at the option nearest the one left (the chosen one if it is on that line).
 */
function enterGroup(to: HTMLElement[], from: HTMLElement | null, vert: number): HTMLElement {
  const chosen = groupFocus(to);
  const boxes = to.map((e) => e.getBoundingClientRect());
  if (!from || !boxes.every(laidOut)) return chosen;
  const edge = vert > 0 ? Math.min(...boxes.map(midY)) : Math.max(...boxes.map(midY));
  const line = to.filter((_, i) => Math.abs(midY(boxes[i]) - edge) <= SAME_LINE);
  if (line.length === to.length || line.includes(chosen)) return chosen;
  const x = midX(from.getBoundingClientRect());
  return line.reduce((a, b) => (Math.abs(midX(b.getBoundingClientRect()) - x) < Math.abs(midX(a.getBoundingClientRect()) - x) ? b : a));
}

export function moveSettings(items: HTMLElement[], cur: HTMLElement | null, vert: number, horiz: number): HTMLElement | null {
  const groups = settingGroups(items);
  if (!groups.length) return cur;
  const here = cur;
  let gi = here ? groups.findIndex((g) => g.includes(here)) : -1;
  const within = vert && here && gi >= 0 ? lineWithin(groups[gi], here, vert) : null;
  if (within) {
    cur = within;
    markNav(cur);
  } else if (vert) {
    const from = gi >= 0 ? groups[gi] : null;
    if (gi < 0) gi = vert > 0 ? -1 : 0;
    gi = (gi + vert + groups.length) % groups.length;
    const to = groups[gi];
    // The bindings are a table: down from a keyboard slot stays in the keyboard column.
    const col = here && from && here.closest('.bindrow') && to[0].closest('.bindrow') && from.length === to.length ? from.indexOf(here) : -1;
    cur = col >= 0 ? to[col] : enterGroup(to, here, vert);
    markNav(cur);
  } else if (!cur) {
    gi = 0;
    cur = groupFocus(groups[0]);
    markNav(cur);
  }
  if (!cur || !horiz) return cur;
  const g = (gi >= 0 ? groups[gi] : null) ?? [cur];
  const beside = g.length > 1 && cur instanceof HTMLSelectElement; // dropdowns side by side: crossed, not changed
  if (!beside && nudge(cur, horiz)) return cur;
  if (g.length > 1) {
    const i = Math.max(0, g.indexOf(cur));
    cur = g[(i + horiz + g.length) % g.length];
    markNav(cur);
  } else if (!laidOut(cur.getBoundingClientRect())) {
    const i = Math.max(0, items.indexOf(cur));
    cur = items[(i + horiz + items.length) % items.length];
    markNav(cur);
  }
  // A row with one control that left and right do not change (a checkbox, a button): there is nothing beside
  // it, so the focus stays. It used to jump to the next control of the page, which could be a number box
  // that the same press then changed.
  return cur;
}

/** Two controls closer than this to the same line count as being on it (px). */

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

interface Box { left: number; top: number; right: number; bottom: number }

/** Where a control is on the page, or null when nothing is laid out (a test with no renderer). */
function boxOf(el: HTMLElement): Box | null {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 ? r : null;
}

/** The part of the Rings page a control is in: the bar at the top (-1), the page that scrolls (0), the launch bar (1). */
function ringsZone(el: HTMLElement): number {
  return el.closest('.rings-top') ? -1 : el.closest('.rings-setup-foot') ? 1 : 0;
}

/** The box around a line of controls. */
function lineBox(line: HTMLElement[]): Box | null {
  let out: Box | null = null;
  for (const el of line) {
    const b = boxOf(el);
    if (!b) return null;
    out = out ? { left: Math.min(out.left, b.left), top: Math.min(out.top, b.top), right: Math.max(out.right, b.right), bottom: Math.max(out.bottom, b.bottom) } : { left: b.left, top: b.top, right: b.right, bottom: b.bottom };
  }
  return out;
}

/** How much farther than the nearest line a line straight over or under a bar's button may be and still be taken. */
const BAR_REACH = 160;

/**
 * The line a press up or down goes to, by where the lines are on the page. The Rings page has its maps on
 * one side and the run's options on the other where the window is wide, and the options two by two on an
 * upright tablet: the order the lines are written in is then not the order they are seen in.
 *
 * The next line of the same grid comes first (a last line that is not full is still the line below). Otherwise
 * the nearest line that way, and of those the one under or over this control; past the last line it goes round.
 * Null when nothing is laid out: the caller then follows the written order.
 */
function ringsLineToward(groups: HTMLElement[][], gi: number, cur: HTMLElement, vert: number): number | null {
  const here = boxOf(cur);
  const raw = groups.map(lineBox);
  if (!here || raw.some((b) => !b)) return null;
  // The bars do not scroll and the page between them does: a line scrolled out of sight is, by its numbers, over
  // the top bar or under the launch bar. The top bar is over everything and the launch bar under everything.
  const lift = (el: HTMLElement, b: Box): Box => { const d = ringsZone(el) * 1e6; return { left: b.left, right: b.right, top: b.top + d, bottom: b.bottom + d }; };
  const from = lift(cur, here);
  const boxes = groups.map((g, i) => lift(g[0], raw[i]!));
  const band = ringsBand(cur);
  const beside = groups[gi + vert];
  if (beside && ringsBand(beside[0]) === band) return gi + vert;
  const zone = ringsZone(cur);
  let best = -1, bestRank = Infinity, near = -1, nearGap = Infinity, bestGap = Infinity;
  for (let i = 0; i < groups.length; i++) {
    const b = boxes[i]!;
    if (i === gi || ringsBand(groups[i][0]) === band) continue;
    const gap = vert > 0 ? b.top - from.bottom : from.top - b.bottom;
    if (gap < -SAME_LINE) continue; // beside this control or behind it
    const aside = b.right < from.left ? from.left - b.right : b.left > from.right ? b.left - from.right : 0;
    const rank = (aside > 0 ? 1e6 + aside : 0) + Math.max(0, gap); // a line in this column before a nearer one in another
    if (rank < bestRank) { bestRank = rank; best = i; bestGap = gap; }
    if (ringsZone(groups[i][0]) !== zone && gap < nearGap) { nearGap = gap; near = i; }
  }
  // Off a bar and into a page of stacked lines: the line next to the bar wins over one in line with the button but
  // far up the page, so no line between them is passed over. Where the page has two panes side by side the two
  // lines do not lie one over the other, and the one in the button's column stays the answer.
  if (near >= 0 && best >= 0 && near !== best && ringsZone(groups[best][0]) !== zone && bestGap - nearGap > BAR_REACH) {
    const a = boxes[near]!, b = boxes[best]!;
    if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0) return near;
  }
  return best >= 0 ? best : (gi + vert + groups.length) % groups.length;
}

/**
 * Same idea as settings: up and down jump a whole line, left and right stay on it.
 * A line of maps or levels is one press, so holding down crosses the menu a row at a time.
 * Entering a section lands on the option already chosen there. Where the page has two columns, up and down
 * stay in the column, and left or right past the end of a line goes to the control beside it in the other.
 */
export function moveRings(items: HTMLElement[], cur: HTMLElement | null, vert: number, horiz: number): HTMLElement | null {
  const groups = ringsGroups(items);
  if (!groups.length) return cur;
  const here = cur;
  let gi = here ? groups.findIndex((g) => g.includes(here)) : -1;
  if (vert) {
    const toward = here && gi >= 0 ? ringsLineToward(groups, gi, here, vert) : null;
    if (gi < 0) gi = vert > 0 ? -1 : 0;
    const from = cur;
    const fromGroup = gi >= 0 ? groups[gi] : null;
    let next = toward ?? (gi + vert + groups.length) % groups.length;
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
  // The line as it is seen: the launch bar shows its buttons in another order than it is written in.
  const laid = g.every((e) => boxOf(e));
  const line = laid ? [...g].sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left) : g;
  const i = Math.max(0, line.indexOf(cur));
  const here2 = cur;
  let to: HTMLElement | null = line[i + horiz] ?? null;
  // Past the end of the line: the control beside it in the other column, if the page has one there.
  if (!to && laid) to = spatialNext(items.filter((e) => !g.includes(e) && ringsZone(e) === ringsZone(here2)), here2, 0, horiz); // never to a line scrolled under a bar
  if (!to && line.length > 1) to = line[(i + horiz + line.length) % line.length];
  if (to && to !== cur) { cur = to; markNav(cur); }
  return cur;
}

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
  // The title bar of a card stays put while the page scrolls under it: a control scrolled behind the bar has the
  // bar's numbers and is not beside its buttons.
  const bar = (e: HTMLElement) => e.closest('.card > header');
  const found: { el: HTMLElement; main: number; cross: number }[] = [];
  for (const el of items) {
    if (el === cur) continue;
    const r = el.getBoundingClientRect();
    if (!(r.width > 0 && r.height > 0)) continue;
    if (horiz && !vert && bar(el) !== bar(cur)) continue;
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
      if (to) { cur = to; markNav(to); return; }
      // Left and right read on like a page, and a page ends: left of the first control and right of the last there
      // is nothing, so focus stays and does not cross the whole screen. Up and down go round.
      const i = cur ? items.indexOf(cur) : -1;
      if (h && cur && boxOf(cur) && (i + h < 0 || i + h >= items.length)) return;
      step(v || h);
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
