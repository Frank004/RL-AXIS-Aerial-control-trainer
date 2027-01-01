/**
 * The layout editor: the on-screen controls laid over the game, to be dragged where the player wants them.
 * It is an overlay, so the game under it is paused and the live controls are away: these are copies, placed by the
 * same code. A drag moves its copy in place; the overlay is never drawn again under a finger.
 */
import { controller } from '../controller.ts';
import { html, mount } from '../dom.ts';
import { t, type Key } from '../i18n.ts';
import type { Scope } from '../lifecycle.ts';
import { mapImage } from '../rings/map-images.ts';
import { SCREEN_BUTTONS, type ScreenMode } from '../screen-input.ts';
import { SIZE_LIMITS, itemsOf, layoutKey, withSize, withSpot, type LayoutItem } from '../screen-layout.ts';
import { S } from '../state.ts';
import { store } from '../store.ts';
import { holdNow, markPage, placeItem } from './screen-place.ts';

/** Travel before a press counts as a drag: choosing a control by a tap does not move it. */
const DRAG_START = 5;
export const LAYOUT_MODES: readonly ScreenMode[] = ['drive', 'air'];

interface Editor { scope: Scope; root: HTMLElement; pieces: Map<LayoutItem, HTMLElement> }
let editor: Editor | null = null;

export function itemName(i: LayoutItem): string {
  if (i === 'stick') return t('layout.stick');
  if (i === 'meter') return t('layout.meter');
  if (i === 'roll') return t(store.prefs.screenRoll === 'right' ? 'pad.rollRight' : 'pad.rollLeft');
  return t(SCREEN_BUTTONS.find((b) => b.id === i)!.label);
}

function piece(i: LayoutItem): DocumentFragment {
  if (i === 'stick') return html`<div class="sc-base le-piece" data-piece="stick"><i class="sc-knob"></i></div>`;
  if (i === 'meter') return html`<div class="rings-boost-meter le-piece" data-piece="meter"><svg viewBox="0 0 100 100" aria-hidden="true"><circle class="rings-meter-bezel" cx="50" cy="50" r="48"/><circle class="rings-meter-face" cx="50" cy="50" r="45"/></svg><b class="num">100</b><label>${t('hud.boost')}</label></div>`;
  return html`<div class="sc-btn le-piece" data-piece="${i}">${itemName(i)}</div>`;
}

/** The size the slider shows: the chosen control's, or the largest when it stands for all of them. */
function shownSize(): number {
  const z = store.prefs.screenSizes, pick = S.layout.pick;
  return pick === 'all' ? Math.max(...itemsOf(S.layout.mode).map((i) => z[i])) : z[pick];
}

export function closeLayoutEditor() {
  editor?.scope.dispose();
}

export function openLayoutEditor(el: HTMLElement, back: Node) {
  closeLayoutEditor();
  const { mode } = S.layout, items = itemsOf(mode), p = store.prefs;
  if (S.layout.pick !== 'all' && !items.includes(S.layout.pick)) S.layout.pick = 'all';
  // Rings is shown behind its own controls: the run itself when there is one, a picture of the map otherwise.
  const picture = mode === 'drive' && S.screen !== 'rings';
  mount(el, html`<div class="layout-edit">
    ${picture ? html`<img class="le-shot" alt="">` : ''}
    <div class="le-stage">${items.map(piece)}</div>
    <div class="le-bar" role="group" aria-label="${t('layout.title')}">
      <div class="le-row"><h2>${t('layout.title')}</h2><button class="btn small" data-act="layout-reset">${t('layout.reset')}</button>${back}</div>
      <p class="msg">${t('layout.hint')}</p>
      <div class="le-row">${LAYOUT_MODES.map((m) => html`<button class="btn small pill${m === mode ? ' sel' : ''}" data-act="layout-mode" data-v="${m}" aria-pressed="${m === mode}">${t(`layout.mode.${m}` as Key)}</button>`)}
        <button class="btn small pill${p.screenMirror ? ' sel' : ''}" data-act="layout-mirror" aria-pressed="${p.screenMirror}">${t('layout.mirror')}</button></div>
      <div class="le-row le-size"><select data-in="layout-pick" data-focus aria-label="${t('layout.which')}"><option value="all" ?selected="${S.layout.pick === 'all'}">${t('layout.all')}</option>${items.map((i) => html`<option value="${i}" ?selected="${S.layout.pick === i}">${itemName(i)}</option>`)}</select>
        <input type="range" min="${SIZE_LIMITS.min}" max="${SIZE_LIMITS.max}" step="${SIZE_LIMITS.step}" value="${shownSize()}" data-in="layout-size" aria-label="${t('layout.size')}"><output class="num"></output></div>
    </div></div>`);
  const root = el.querySelector<HTMLElement>('.layout-edit')!;
  if (picture) root.querySelector<HTMLImageElement>('.le-shot')!.src = mapImage(p.ringsMap);
  const scope = S.scope.child();
  const pieces = new Map(items.map((i) => [i, root.querySelector<HTMLElement>(`[data-piece="${i}"]`)!]));
  editor = { scope, root, pieces };
  for (const [i, node] of pieces) bindDrag(scope, root, i, node);
  const stage = root.querySelector<HTMLElement>('.le-stage')!;
  scope.listen(stage, 'touchstart', (e) => e.preventDefault(), { passive: false });
  scope.listen(stage, 'contextmenu', (e) => e.preventDefault());
  scope.listen(window, 'resize', refreshLayoutEditor); // the phone was turned: the other arrangement
  scope.onDispose(() => { editor = null; markPage(null, holdNow()); });
  controller.screen.releaseAll();
  refreshLayoutEditor();
}

/** Put every copy where the settings say, and the size box on the chosen one. */
export function refreshLayoutEditor() {
  if (!editor) return;
  const hold = holdNow(), { mode, pick } = S.layout, { root, pieces } = editor;
  markPage(mode, hold); // the gauge, and everything the controls push aside
  for (const [i, node] of pieces) {
    if (i !== 'meter') placeItem(node, i, mode, hold); // the stylesheet places the gauge, from what markPage wrote
    node.classList.toggle('picked', pick === i);
  }
  const k = shownSize();
  root.querySelector<HTMLSelectElement>('[data-in="layout-pick"]')!.value = pick;
  root.querySelector<HTMLInputElement>('[data-in="layout-size"]')!.value = String(k);
  root.querySelector('output')!.textContent = `${Math.round(k * 100)} %`;
}

export function pickLayoutItem(v: string) {
  const i = itemsOf(S.layout.mode).find((x) => x === v);
  S.layout.pick = i ?? 'all';
  refreshLayoutEditor();
}

export function sizeLayoutItem(k: number) {
  store.prefs.screenSizes = withSize(store.prefs.screenSizes, S.layout.pick, k);
  store.savePrefs();
  refreshLayoutEditor();
}

function bindDrag(scope: Scope, root: HTMLElement, item: LayoutItem, node: HTMLElement) {
  let drag: { id: number; x0: number; y0: number; dx: number; dy: number; w: number; h: number; moved: boolean } | null = null;
  scope.listen(node, 'pointerdown', (e) => {
    if (drag || e.button > 0) return;
    const b = node.getBoundingClientRect();
    drag = { id: e.pointerId, x0: e.clientX, y0: e.clientY, dx: b.left + b.width / 2 - e.clientX, dy: b.top + b.height / 2 - e.clientY, w: b.width, h: b.height, moved: false };
    try { node.setPointerCapture(e.pointerId); } catch { /* it still gets the events that land on it */ }
    S.layout.pick = item;
    refreshLayoutEditor();
  });
  scope.listen(node, 'pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < DRAG_START) return;
    drag.moved = true;
    root.classList.add('dragging');
    const a = root.getBoundingClientRect(), bar = root.querySelector('.le-bar')!.getBoundingClientRect();
    const fit = (v: number, half: number, size: number) => Math.min(size - half, Math.max(half, v));
    const x = fit(e.clientX + drag.dx - a.left, drag.w / 2, a.width);
    let y = fit(e.clientY + drag.dy - a.top, drag.h / 2, a.height);
    // Never under the bar, where it could not be picked up again.
    const beside = x + drag.w / 2 <= bar.left - a.left || x - drag.w / 2 >= bar.right - a.left;
    if (!beside) y = Math.max(y, bar.bottom - a.top + drag.h / 2);
    store.prefs.screenLayout = withSpot(store.prefs, layoutKey(S.layout.mode, holdNow()), item, x / a.width, y / a.height);
    refreshLayoutEditor();
  });
  const drop = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    const { moved } = drag;
    drag = null;
    root.classList.remove('dragging');
    if (moved) store.savePrefs();
  };
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) scope.listen(node, type, drop);
}
