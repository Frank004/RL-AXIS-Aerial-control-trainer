/**
 * The on-screen stick and buttons for touch screens: plain elements over the canvas that feed
 * `controller.screen`. Nothing of it is in the page while the setting is off.
 */
import { controller } from '../controller.ts';
import { html, mount } from '../dom.ts';
import { getLang, t, type Lang } from '../i18n.ts';
import type { Scope } from '../lifecycle.ts';
import { SCREEN_BUTTONS, STICK_TRAVEL, type ScreenButton, type ScreenMode } from '../screen-input.ts';
import { S } from '../state.ts';
import { store } from '../store.ts';
import type { ScreenRoll } from '../store-decode.ts';
import { $ } from './dom-util.ts';

interface View { scope: Scope; layer: HTMLElement; buttons: [ScreenButton, HTMLElement][]; mode: ScreenMode | null; lang: Lang | null; roll: ScreenRoll | null }
let view: View | null = null;

/** The pointer keeps reporting to `el` after it slides off. A pointer the browser no longer knows cannot be captured. */
function capture(el: HTMLElement, pointer: number) {
  try { el.setPointerCapture(pointer); } catch { /* it still gets the events that land on it */ }
}

function build(): View {
  const input = controller.screen;
  const scope = S.scope.child();
  const layer = document.createElement('div');
  layer.id = 'screen-controls';
  layer.hidden = true;
  mount(layer, html`<div class="sc-zone"><div class="sc-base"><i class="sc-knob"></i></div></div>
    <div class="sc-buttons">${SCREEN_BUTTONS.map((b) => html`<div class="sc-btn" role="button" data-b="${b.id}"></div>`)}</div>`);
  // First in `#ui`, so the HUD, the panels and their buttons stay on top of the stick's area.
  $('ui').prepend(layer);

  const zone = layer.querySelector<HTMLElement>('.sc-zone')!;
  const base = layer.querySelector<HTMLElement>('.sc-base')!;
  const knob = layer.querySelector<HTMLElement>('.sc-knob')!;
  const buttons = SCREEN_BUTTONS.map((b): [ScreenButton, HTMLElement] => [b, layer.querySelector<HTMLElement>(`[data-b="${b.id}"]`)!]);

  const restStick = () => {
    base.classList.remove('on');
    base.style.left = ''; base.style.top = ''; knob.style.transform = '';
  };
  scope.listen(zone, 'pointerdown', (e) => {
    if (!input.stickDown(e.pointerId, e.clientX, e.clientY)) return;
    capture(zone, e.pointerId);
    // The stick appears where the thumb lands; the area is measured here, never per frame.
    const r = zone.getBoundingClientRect();
    base.classList.add('on');
    base.style.left = `${e.clientX - r.left}px`; base.style.top = `${e.clientY - r.top}px`;
  });
  scope.listen(zone, 'pointermove', (e) => {
    if (input.stickMove(e.pointerId, e.clientX, e.clientY)) knob.style.transform = `translate(${input.x * STICK_TRAVEL}px, ${-input.y * STICK_TRAVEL}px)`;
  });
  const liftStick = (e: PointerEvent) => { if (input.lift(e.pointerId)) restStick(); };
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) scope.listen(zone, type, liftStick);

  for (const [b, el] of buttons) {
    scope.listen(el, 'pointerdown', (e) => {
      capture(el, e.pointerId);
      input.press(e.pointerId, b.id);
      el.classList.add('down');
    });
    const lift = (e: PointerEvent) => { input.lift(e.pointerId); el.classList.toggle('down', input.held(b.id)); };
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) scope.listen(el, type, lift);
  }

  // No loupe, callout, scroll or double-tap zoom from a thumb resting or drumming on a control.
  scope.listen(layer, 'touchstart', (e) => e.preventDefault(), { passive: false });
  scope.listen(layer, 'contextmenu', (e) => e.preventDefault());

  input.onRelease = () => { restStick(); for (const [, el] of buttons) el.classList.remove('down'); };
  scope.onDispose(() => {
    input.releaseAll();
    input.onRelease = null;
    layer.remove();
    delete document.documentElement.dataset.controls;
    view = null;
  });
  return { scope, layer, buttons, mode: null, lang: null, roll: null };
}

/** Called every frame with what the screen in front calls for. The page is only touched when that changes. */
export function syncScreenControls(mode: ScreenMode | null) {
  if (!store.prefs.screenControls) { view?.scope.dispose(); return; }
  if (!view) { if (!mode) return; view = build(); }
  const lang = getLang(), roll = store.prefs.screenRoll;
  if (view.mode === mode && view.lang === lang && view.roll === roll) return;
  if (view.mode !== mode) controller.screen.releaseAll();
  view.mode = mode; view.lang = lang; view.roll = roll;
  view.layer.hidden = !mode;
  // The stylesheet moves what the controls would cover, from this attribute.
  if (mode) document.documentElement.dataset.controls = mode;
  else delete document.documentElement.dataset.controls;
  for (const [b, el] of view.buttons) {
    el.hidden = !mode || !b.modes.includes(mode);
    el.textContent = t(b.id === 'roll' && roll === 'right' ? 'pad.rollRight' : b.label);
  }
}
