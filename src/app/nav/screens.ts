/**
 * Which screen is up and which overlays are stacked on it: changing screen, opening and closing
 * overlays, pausing, and telling the controller navigation which section holds the focus.
 */
import { controller } from '../controller.ts';
import type { Key } from '../i18n.ts';
import { S, type OverlayId, type Screen } from '../state.ts';
import { store } from '../store.ts';
import { renderResult } from '../ui/cards.ts';
import { $, show } from '../ui/dom-util.ts';
import { renderPadPanel, renderMenu, renderHud, mountRingsHud } from '../ui/hud.ts';
import { renderOverlay } from '../ui/overlays.ts';
import { estimate, renderPractice } from '../ui/practice-panel.ts';

export function setScreen(s: Screen) {
  const prev = S.screen;
  S.screen = s;
  $('ui').dataset.screen = s; // for styling hooks and tests: which screen is up
  controller.holdNav();
  show('loading', s === 'loading'); show('menu', s === 'menu'); show('summary', s === 'summary');
  show('hud', s === 'arcade' || s === 'rings' || (s === 'practice' && !!S.round));
  show('practice', s === 'practice' && !S.round);
  show('padpanel', s === 'arcade' || s === 'practice');
  show('result', false);
  const inRings = s === 'rings';
  S.scene.setTheme(S.rings.setActive(inRings));
  if (s === 'menu') renderMenu();
  if (s === 'practice') renderPractice();
  if (s === 'arcade' || s === 'practice') { renderPadPanel(); renderHud(); }
  if (s === 'rings') mountRingsHud();
  if (prev !== s) enterScreen(s, prev);
}

/**
 * Entrance for a screen change only: restarts and overlay closes re-render the same screen
 * and must not replay it. The camera flies into the new view, the panels fade and rise in.
 */
export const ENTER_SECTIONS: Record<Screen, string[]> = { loading: [], menu: ['menu'], summary: ['summary'], arcade: ['hud', 'padpanel'], practice: ['hud', 'padpanel', 'practice'], rings: ['hud'] };


export function enterScreen(s: Screen, prev: Screen) {
  if (store.prefs.reducedMotion) return; // the camera cuts on its own when the view changes
  const intro = s === 'menu' && prev === 'loading';
  if (intro) S.scene.flyTo('menu', true);
  clearEnter();
  for (const id of ENTER_SECTIONS[s]) $(id).classList.add('enter', ...(intro ? ['intro'] : []));
  S.enterTimer = S.scope.timeout(clearEnter, intro ? 1800 : 900);
}

export function clearEnter() {
  S.scope.clearTimeout(S.enterTimer);
  S.enterTimer = undefined;
  for (const id of ['menu', 'summary', 'hud', 'padpanel', 'practice']) $(id).classList.remove('enter', 'intro');
}

export function openOverlay(id: OverlayId) {
  if (id === 'rings') S.ringsLevelOpen = false;
  S.overlays.push(id);
  clearEnter(); // the re-render on close must not replay the entrance
  controller.clear(); // drop any held input while in a menu
  S.audio.setBoost(false);
  S.audio.setDrive(null);
  S.audio.setAmbient(null);
  renderOverlay();
}

export function closeOverlay() {
  const id = S.overlays.pop();
  if (id === 'rings') S.ringsLevelOpen = false;
  S.diagStick = null;
  if (id === 'pause' || (S.overlays.length === 0 && (S.screen === 'arcade' || S.screen === 'practice' || S.screen === 'rings'))) { S.awaitNeutral = true; S.pauseReason = null; }
  renderOverlay();
  if (!S.overlays.length) {
    if (S.screen === 'menu') renderMenu();
    if (S.screen === 'practice' && !S.round) { renderPractice(); estimate(); }
    if (S.screen === 'arcade' || S.screen === 'practice') { renderPadPanel(); renderHud(); if (S.round?.phase === 'result') renderResult(); }
    if (S.screen === 'rings') mountRingsHud();
  }
}

export function pause(reason: Key | null = null) {
  if (S.overlays.length || S.review || (S.screen !== 'arcade' && S.screen !== 'practice' && S.screen !== 'rings')) return;
  S.pauseReason = reason;
  openOverlay('pause');
}

export function uiRoot(): HTMLElement | null {
  if (S.overlays.length) return $('overlay');
  if (S.review) return $('review');
  if (S.screen === 'loading' && !$('load-retry').hidden) return $('loading');
  if (S.screen === 'menu') return $('menu');
  if (S.screen === 'summary') return $('summary');
  if (S.round?.phase === 'result') return $('result');
  if (S.screen === 'practice' && !S.round) return $('practice');
  return null;
}

/**
 * The result card and the free-practice panel ignore the analog stick. The D-pad, arrows and T
 * still move. After an aerial the stick is often still pushed, and in practice it flies the car.
 */
/**
 * Settings › Controls has the stick's calibrator: while it is on screen the stick is there to be moved and
 * watched, so it does not also walk the menu, which scrolled the calibrator out of sight. The D-pad still does.
 * Only where the page scrolls: in a window tall enough to show the whole page nothing can take the
 * calibrator away, and the stick moves through the menu as everywhere else.
 */
function calibratorInSight(): boolean {
  const el = document.querySelector<HTMLElement>('#overlay .stick-diag');
  const card = el?.closest<HTMLElement>('.card');
  if (!el || !card || card.scrollHeight <= card.clientHeight + 1) return false;
  const r = el.getBoundingClientRect(), c = card.getBoundingClientRect();
  if (r.height <= 0) return false;
  return Math.min(r.bottom, c.bottom, innerHeight) - Math.max(r.top, c.top, 0) >= r.height / 2;
}

let stickFree = false;
/** `html.stick-free` while the stick is left to the calibrator: the note under it is shown then, and only then. */
function setStickFree(free: boolean): boolean {
  if (free !== stickFree) { stickFree = free; document.documentElement.classList.toggle('stick-free', free); }
  return free;
}

export function stickLocked(): boolean {
  if (S.review) return false;
  if (S.overlays.length) return setStickFree(calibratorInSight());
  setStickFree(false);
  if (S.round?.phase === 'result') return true;
  return S.screen === 'practice' && !S.round;
}
