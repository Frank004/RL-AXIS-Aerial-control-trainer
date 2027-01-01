/** The overlay on top of a screen: pause, settings, car and ball pickers, Rings setup, credits. */
import { CAR_KINDS } from '../cars.ts';
import { controller } from '../controller.ts';
import { html, mount } from '../dom.ts';
import { t, fmt, type Key } from '../i18n.ts';
import { S } from '../state.ts';
import { StickWidget } from '../stick.ts';
import { store, BALL_SKINS } from '../store.ts';
import { recordTag, settingsView, touchKind } from '../ui-views.ts';
import { $, show, focusFirst, menuItems } from './dom-util.ts';
import { ICONS } from './icons.ts';
import { closeLayoutEditor, openLayoutEditor } from './layout-editor.ts';
import { processInput } from '../../core/input.ts';
import { LEVEL_CONFIG } from '../../core/scoring.ts';
import { TOUCH_PARTS } from '../../core/touch.ts';

export function renderOverlay() {
  const top = S.overlays[S.overlays.length - 1];
  show('overlay', !!top);
  const el = $('overlay');
  closeLayoutEditor(); // drawn again below if it is the one in front
  el.classList.toggle('see-through', top === 'layout');
  if (!top) { mount(el); el.classList.remove('full'); S.overlayShown = ''; S.ringsLevelOpen = false; return; }
  // Re-rendering the same overlay (an option was picked) keeps the focus and scroll where they were.
  const key = `${S.overlays.length}:${top}${top === 'settings' ? `:${S.settingsTab}` : ''}${top === 'rings' ? `:${S.ringsLevelOpen ? 'lvl' : 'main'}` : ''}`; // a tab switch or level-list toggle moves focus intentionally
  const same = S.overlayShown === key;
  const keepCardScroll = same || (top === 'rings' && S.overlayShown.startsWith(`${S.overlays.length}:rings:`));
  S.overlayShown = key;
  const NAV = 'button, input, select, a';
  const active = document.activeElement;
  const keepIdx = same && active ? [...el.querySelectorAll(NAV)].indexOf(active) : -1;
  // What scrolls inside the overlay: the part a page marks as its scroller, or the card itself.
  const scroller = () => el.querySelector('[data-scroller]') ?? el.firstElementChild;
  const keepScroll = keepCardScroll ? [el.scrollTop, scroller()?.scrollTop ?? 0] : null;
  const back = html`<button class="btn small back-btn" data-act="close" data-back>${ICONS.back()}${t(S.overlays.length > 1 || top !== 'pause' ? 'common.back' : 'pause.continue')}</button>`;
  const p = store.prefs;
  if (top === 'pause') {
    const arcade = S.screen === 'arcade';
    const inRings = S.screen === 'rings';
    mount(el, html`<div class="card"><header><h2>${t('pause.title')}</h2></header>
      ${S.pauseReason ? html`<p class="msg warn">${t(S.pauseReason)}</p>` : ''}
      <div class="stack">
        <button class="btn primary" data-act="close" data-back data-focus>${t('pause.continue')}</button>
        <button class="btn" data-act="cars">${t('pause.car')}<span class="val">${t(`car.${p.car}` as Key)}</span></button>
        ${arcade ? html`<button class="btn" data-act="difficulty">${t('pause.difficulty')}<span class="val">${t(`level.${p.level}` as Key)}</span></button>` : ''}
        ${inRings ? html`<button class="btn" data-act="rings-setup">${t('rings.pause.setup')}</button>` : ''}
        <button class="btn" data-act="settings">${t('pause.settings')}</button>
        ${arcade && S.match?.endless ? html`<button class="btn" data-act="end-run">${t('pause.endRun')}</button>` : ''}
        ${arcade || inRings ? html`<button class="btn" data-act="restart">${t('pause.restart')}</button>` : ''}
        <button class="btn" data-act="menu">${t('pause.menu')}</button>
      </div></div>`);
  } else if (top === 'rings') {
    mount(el, S.rings.setupView({ levelPickerOpen: S.ringsLevelOpen, backButton: back }));
  } else if (top === 'touch') {
    // Difficulty and timer are set once in Settings › Gameplay; here they are only shown.
    const now = `${t(`level.${p.level}` as Key)} · ${TOUCH_PARTS[p.level].map((x) => t(`touch.${x}` as Key)).join(' / ')} · ${fmt(p.timerSec || LEVEL_CONFIG[p.level].arrivalSec, 1)} s · ${p.endlessLives ? t('lives.n', String(p.endlessLives)) : t('lives.inf')}`;
    const pick = (act: string, v: string, on: boolean, title: string, sub: string) => html`<button class="btn${on ? ' sel' : ''}" data-act="${act}" data-v="${v}" aria-pressed="${on}"><span class="opt">${title}<small>${sub}</small></span></button>`;
    mount(el, html`<div class="card wide"><header><h2>${t('menu.touch')}</h2>${back}</header>
      <p class="msg">${t('touch.intro')}</p>
      <h3>${t('touch.ghost')}</h3>
      <div class="grid2">${pick('touch-ghost', 'on', p.touchGhost, t('touch.ghost.on'), t('touch.ghost.on.d'))}${pick('touch-ghost', 'off', !p.touchGhost, t('touch.ghost.off'), t('touch.ghost.off.d'))}</div>
      <h3>${t('skin.title')}</h3>
      <div class="grid3">${BALL_SKINS.map((k) => html`<button class="vp skinpick${p.ballSkin === k ? ' sel' : ''}" data-act="set-skin" data-v="${k}" data-skin="${k}" aria-pressed="${p.ballSkin === k}" aria-label="${t(`skin.${k}` as Key)}" title="${t(`skin.${k}` as Key)}"></button>`)}</div>
      <p class="msg mt-14">${t('touch.using', now)}</p>
      <div class="row"><button class="btn primary" data-act="touch-go" data-focus>${t('menu.start')}<span class="val">${recordTag(touchKind())}</span></button></div></div>`);
  } else if (top === 'cars') {
    mount(el, html`<div class="card wide"><header><h2>${t('menu.car')}</h2>${back}</header>
      <div class="grid2">${CAR_KINDS.map((k) => html`<div class="carpick"><div class="vp" data-car="${k}"></div>
        <button class="btn${p.car === k ? ' sel' : ''}" data-act="set-car" data-v="${k}" ?data-focus="${p.car === k}"><span class="opt">${t(`car.${k}` as Key)}<small>${t(`car.${k}.d` as Key)}</small></span>
        <span class="val">${t(p.car === k ? 'car.selected' : 'car.select')}</span></button></div>`)}</div></div>`);
  } else if (top === 'layout') {
    openLayoutEditor(el, html`<button class="btn small primary" data-act="close" data-back>${t('layout.done')}</button>`);
  } else if (top === 'credits') {
    mount(el, html`<div class="card credits"><header><h2>${t('credits.title')}</h2>${back}</header>
      <p><strong>${t('credits.xl')}</strong></p>
      <ul>
        <li>${t('credits.rocketsim')} <a class="link" href="https://github.com/ZealanL/RocketSim" target="_blank" rel="noopener">github.com/ZealanL/RocketSim</a></li>
        <li>${t('credits.netick')} <a class="link" href="https://github.com/NetickNetworking/NetickRocketCars" target="_blank" rel="noopener">github.com/<wbr>NetickNetworking/<wbr>NetickRocketCars</a></li>
        <li>${t('credits.tko')} <a class="link" href="https://bakkesplugins.com/plugin/924" target="_blank" rel="noopener">bakkesplugins.com/plugin/924</a></li>
        <li>${t('credits.rings')} <a class="link" href="https://bakkesplugins.com/maps/138" target="_blank" rel="noopener">bakkesplugins.com/maps/138</a></li>
        <li>${t('credits.three')}</li>
      </ul>
      <p class="msg">${t('credits.disclaimer')}</p></div>`);
  } else mount(el, settingsView({ back, tab: S.settingsTab, inRun: S.screen === 'arcade' && !!S.match }));
  // A page of its own (the Rings setup) takes the whole window: no backdrop, no card to cut it short.
  el.classList.toggle('full', !!el.firstElementChild?.classList.contains('rings-screen'));
  S.diagStick = top === 'settings' && document.getElementById('diag-stick') ? new StickWidget($<HTMLCanvasElement>('diag-stick')) : null; // only the Controls tab has the canvas
  const kept = keepIdx >= 0 ? el.querySelectorAll<HTMLElement>(NAV)[keepIdx] : null;
  if (keepScroll) { el.scrollTop = keepScroll[0]; const inner = scroller(); if (inner) inner.scrollTop = keepScroll[1]; }
  if (kept) kept.focus({ preventScroll: true });
  // The same overlay drawn again with the focus nowhere (a tap on a switch in Safari gives it none): the default
  // option takes the focus for the controller, and the page stays where it was scrolled to.
  else if (same) (el.querySelector<HTMLElement>('[data-focus]') ?? menuItems(el)[0])?.focus({ preventScroll: true });
  else focusFirst(el);
}

export function updateSettingsDiag() {
  if (!S.diagStick || !document.getElementById('d-raw')) return;
  const e = processInput(S.raw, store.profile.tuning);
  S.diagStick.draw({ x: e.ex, y: e.ey }, { x: controller.diag.rawX, y: controller.diag.rawY }, { recColor: '#4fe3ff' });
  $('d-raw').textContent = `${fmt(controller.diag.rawX, 2)}, ${fmt(controller.diag.rawY, 2)}`;
  $('d-eff').textContent = `${fmt(e.ex, 2)}, ${fmt(e.ey, 2)}`;
  $('d-out').textContent = `${fmt(e.pitch, 2)} / ${fmt(e.yaw, 2)} / ${fmt(e.roll, 2)}`;
  $('d-ms').textContent = `${fmt(S.guide.ms, 2)} ms`;
}
