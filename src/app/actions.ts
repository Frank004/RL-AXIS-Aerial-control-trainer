/**
 * What every control does. A button carries `data-act`, a field carries `data-in`; one listener
 * on `#ui` looks the name up here. Nothing else in the app listens to clicks on the interface.
 */
import type { CarKind } from './cars.ts';
import { controller } from './controller.ts';
import { resetGuide, practicePct } from './hints.ts';
import { t, setLang, getLang, type Key } from './i18n.ts';
import { Scope } from './lifecycle.ts';
import { applyRolls, startMatch, startEndless, beginRound, nextRound, retryRound, showSummary } from './modes/arcade.ts';
import { startPractice, setTarget, startDemo, exportCalibration } from './modes/practice.ts';
import { openReview, branchFromHere, closeReview, stepReview } from './modes/review.ts';
import { startRings } from './modes/rings.ts';
import { setScreen, openOverlay, closeOverlay, pause } from './nav/screens.ts';
import { S } from './state.ts';
import { store, type ActionId, type GuidePos, type BallSkin } from './store.ts';
import { rollsNote, type SettingsTab } from './ui-views.ts';
import { $, markNav } from './ui/dom-util.ts';
import { placeGuide } from './ui/hud.ts';
import { renderOverlay } from './ui/overlays.ts';
import { estimate, renderPractice } from './ui/practice-panel.ts';
import type { RollSet } from '../core/guide.ts';
import { pyrFromQ } from '../core/math.ts';
import { TICK_RATE, makeState, stateQuat } from '../core/physics.ts';
import type { RingsMapId, RingsMode } from '../core/rings/index.ts';
import { POSE_LIBRARY } from '../core/rounds.ts';
import type { RoundSetup } from '../core/roundsim.ts';
import type { GuideMode, Level } from '../core/scoring.ts';

const actions: Record<string, (el: HTMLElement) => void> = {
  start: () => startMatch(),
  endless: () => startEndless(),
  touch: () => openOverlay('touch'),
  rings: () => openOverlay('rings'),
  'rings-setup': () => openOverlay('rings'),
  'rings-controls': () => { S.settingsTab = 'controls'; openOverlay('settings'); },
  'rings-map': (el) => { store.prefs.ringsMap = el.dataset.v as RingsMapId; store.savePrefs(); renderOverlay(); },
  'rings-mode': (el) => { store.prefs.ringsMode = el.dataset.v as RingsMode; store.savePrefs(); renderOverlay(); },
  'rings-lvl-toggle': () => {
    S.ringsLevelOpen = !S.ringsLevelOpen;
    renderOverlay();
    if (!S.ringsLevelOpen) {
      const btn = document.getElementById('rings-lvl-btn');
      if (btn) markNav(btn);
    }
  },
  'rings-lvl-pick': (el) => {
    store.prefs.ringsStartLevel = Math.max(1, Math.min(20, +el.dataset.v! || 1));
    store.savePrefs();
    S.ringsLevelOpen = false;
    renderOverlay();
    const btn = document.getElementById('rings-lvl-btn');
    if (btn) markNav(btn);
  },
  'rings-go': () => { S.ringsLevelOpen = false; S.overlays.length = 0; renderOverlay(); startRings(); S.awaitNeutral = true; },
  'rings-again': () => { startRings(); S.awaitNeutral = true; },
  'rings-reset': () => S.rings.reset(),
  'rings-cam': () => S.rings.toggleCamera(),
  'touch-ghost': (el) => { store.prefs.touchGhost = el.dataset.v === 'on'; store.savePrefs(); renderOverlay(); },
  'set-timer': (el) => { store.prefs.timerSec = +el.dataset.v!; store.savePrefs(); renderOverlay(); },
  'set-lives': (el) => { store.prefs.endlessLives = +el.dataset.v!; store.savePrefs(); renderOverlay(); },
  'touch-go': () => { S.overlays.length = 0; renderOverlay(); startEndless(true); S.awaitNeutral = true; },
  'end-run': () => { S.overlays.length = 0; renderOverlay(); if (S.match?.scorer.results.length) showSummary(); else { S.round = null; S.match = null; setScreen('menu'); } },
  practice: () => startPractice(),
  difficulty: () => { S.settingsTab = 'gameplay'; openOverlay('settings'); },
  'set-tab': (el) => { if (controller.capturing) return; S.settingsTab = el.dataset.v as SettingsTab; renderOverlay(); },
  cars: () => openOverlay('cars'),
  settings: () => openOverlay('settings'),
  credits: () => openOverlay('credits'),
  close: () => closeOverlay(),
  pause: () => pause(),
  hint: () => { if (S.round) S.guide.hintUntil = S.round.sim.tick + 2 * TICK_RATE; },
  'set-level': (el) => {
    store.prefs.level = el.dataset.v as Level; store.savePrefs();
    if (S.screen === 'arcade' && S.match) { S.overlays.length = 0; renderOverlay(); if (S.match.endless) startEndless(S.match.endless.touch); else startMatch(); S.awaitNeutral = true; } // new match keeps records comparable
    else renderOverlay();
  },
  'set-mode': (el) => {
    store.prefs.guideMode = el.dataset.v as GuideMode; store.savePrefs();
    renderOverlay();
  },
  'set-car': (el) => { store.prefs.car = el.dataset.v as CarKind; store.savePrefs(); renderOverlay(); }, // round and score are untouched
  'set-skin': (el) => { store.prefs.ballSkin = el.dataset.v as BallSkin; store.savePrefs(); renderOverlay(); },
  'guide-pos': (el) => { store.prefs.guidePos = el.dataset.v as GuidePos; store.savePrefs(); placeGuide(); renderOverlay(); },
  lang: () => { store.prefs.lang = getLang() === 'en' ? 'es' : 'en'; store.savePrefs(); setLang(store.prefs.lang); renderOverlay(); },
  restart: () => { S.overlays.length = 0; renderOverlay(); if (S.screen === 'rings') startRings(); else if (S.match?.endless) startEndless(S.match.endless.touch); else startMatch(); S.awaitNeutral = true; },
  menu: () => { S.overlays.length = 0; renderOverlay(); S.round = null; S.match = null; S.review = null; S.rings.stop(); S.prac.cal = null; setScreen('menu'); },
  next: () => nextRound(),
  again: () => (S.match?.endless ? startEndless(S.match.endless.touch) : startMatch()),
  repeat: () => startMatch(S.match?.spec.seed, S.match?.spec.seconds), // same poses, same timer
  review: () => { if (S.round?.phase === 'result') openReview(); },
  retry: () => retryRound(),
  'timed-exit': () => { S.round = null; setScreen('practice'); estimate(); },
  'rev-done': () => closeReview(),
  'rev-play': (el) => { const v = S.review!; if (v.t >= v.rec.length) v.t = 0; v.playing = !v.playing; el.textContent = t(v.playing ? 'rev.pause' : 'rev.play'); },
  'rev-prev': () => stepReview(-1), 'rev-next': () => stepReview(1),
  'rev-from': () => branchFromHere(),
  'p-capture': () => { const e = pyrFromQ(stateQuat(S.prac.state)); setTarget([e.pitch, e.yaw, e.roll]); renderPractice(); estimate(); },
  'p-toggle': (el) => { S.prac.collapsed = !S.prac.collapsed; el.closest('.panel')!.classList.toggle('collapsed', S.prac.collapsed); el.textContent = S.prac.collapsed ? '▾' : '▴'; el.setAttribute('aria-expanded', String(!S.prac.collapsed)); },
  'p-reset': () => { S.prac.state = makeState(); S.prac.prev = makeState(); resetGuide(); estimate(); },
  'p-demo': (el) => { if (S.prac.demo) S.prac.demo = null; else startDemo(); el.textContent = t(S.prac.demo ? 'prac.demoStop' : 'prac.demo'); },
  'p-timed': () => {
    const setup: RoundSetup = { start: stateQuat(S.prac.state), target: S.prac.target, durationTicks: Math.round(store.prefs.practiceArrivalSec * TICK_RATE), ghostFrom: [0, 5, 45], seed: 0, index: 0 };
    beginRound('timed', setup, practicePct());
    setScreen('practice');
  },
  'p-cal': (el) => { if (S.prac.cal) exportCalibration(); else S.prac.cal = { samples: [], started: new Date().toISOString() }; el.textContent = t(S.prac.cal ? 'prac.recStop' : 'prac.rec'); },
  'bind-pad': async (el) => {
    const a = el.dataset.v as ActionId, st = $('cap-status'), scope = S.scope;
    st.className = 'msg warn';
    const b = await controller.capturePad((ph) => { st.textContent = controller.pad() ? t(`set.capture.${ph}` as Key) : `${t('dev.none')} (Esc)`; }, scope.signal);
    if (scope.disposed) return; // the app stopped while waiting: there is no settings screen to redraw
    if (b !== undefined) { store.profile.pad[a] = b; store.saveProfile(); }
    renderOverlay();
  },
  'bind-key': async (el) => {
    const a = el.dataset.v as ActionId, st = $('cap-status'), scope = S.scope;
    st.className = 'msg warn'; st.textContent = t('set.capture.key');
    const k = await controller.captureKey(scope.signal);
    if (scope.disposed) return;
    if (k !== undefined) { store.profile.keys[a] = k; store.saveProfile(); }
    renderOverlay();
  },
  'clear-pad': (el) => { store.profile.pad[el.dataset.v as ActionId] = null; store.saveProfile(); renderOverlay(); },
  'clear-key': (el) => { store.profile.keys[el.dataset.v as ActionId] = null; store.saveProfile(); renderOverlay(); },
  'reset-profile': () => { store.resetProfile(); renderOverlay(); },
  'reset-stats': (el) => { store.resetStats(); if (S.match) S.match.record = 0; el.textContent = t('set.resetDone'); },
};

/** Fields (`data-in`): sliders, number boxes and checkboxes. */
const inputs: Record<string, (el: HTMLInputElement) => void> = {
  tune: (el) => {
    const k = el.dataset.k as 'sensitivity' | 'deadzone';
    const v = Math.min(+el.max, Math.max(+el.min, +el.value || 0));
    store.profile.tuning[k] = v; store.saveProfile();
    el.parentElement!.querySelectorAll<HTMLInputElement>('input').forEach((o) => { if (o !== el) o.value = String(v); });
  },
  'dodge-dead': (el) => {
    const v = Math.min(0.95, Math.max(0.1, +el.value || 0.5));
    store.profile.dodgeDeadzone = v; store.saveProfile();
    el.parentElement!.querySelectorAll<HTMLInputElement>('input').forEach((o) => { if (o !== el) o.value = String(v); });
  },
  invert: (el) => { store.profile.tuning.invertPitch = el.checked; store.saveProfile(); },
  'p-arrival': (el) => { store.prefs.practiceArrivalSec = Math.min(10, Math.max(1, +el.value || 3)); store.savePrefs(); if (S.screen === 'practice') estimate(); },
  brief: (el) => { store.prefs.briefDelaySec = Math.min(5, Math.max(0.5, +el.value || 1.5)); store.savePrefs(); },
  'use-roll': (el) => {
    store.prefs.rolls = { ...store.prefs.rolls, [el.dataset.k as keyof RollSet]: el.checked }; store.savePrefs();
    $('rolls-note').textContent = rollsNote();
    applyRolls();
    if (S.screen === 'practice') estimate();
  },
  hitbox: (el) => { store.prefs.showHitbox = el.checked; store.savePrefs(); },
  zone: (el) => { store.prefs.zoneBox = el.checked; store.savePrefs(); },
  auto: (el) => { store.prefs.autoAdvance = el.checked; store.savePrefs(); },
  reduced: (el) => { store.prefs.reducedMotion = el.checked; store.savePrefs(); S.scene.motion = !el.checked; document.documentElement.classList.toggle('reduced', el.checked); },
  pyr: (el) => {
    const i = +el.dataset.i!;
    const n = [...S.prac.pyr] as [number, number, number]; n[i] = +el.value;
    setTarget(n); $(`p-v${i}`).textContent = `${el.value}°`;
  },
  'p-guide': (el) => { S.prac.guideOn = el.checked; },
  'p-side': (el) => { S.prac.side = el.checked; S.scene.cutTo(el.checked ? 'side' : 'practice'); }, // the ghost jumps with the view, so the camera cuts too
  'rv-time': (el) => { const v = S.review!; v.t = +el.value; v.playing = false; $('rv-play').textContent = t('rev.play'); },
};
/** Dropdowns (`data-in` on a `select`). */
const selects: Record<string, (el: HTMLSelectElement) => void> = {
  stick: (el) => { const right = el.value === 'right'; store.profile.axisX = right ? 2 : 0; store.profile.axisY = right ? 3 : 1; store.saveProfile(); renderOverlay(); },
  axis: (el) => { store.profile[el.dataset.k as 'axisX' | 'axisY'] = +el.value; store.saveProfile(); },
  lib: (el) => { setTarget([...POSE_LIBRARY[+el.value].pyr] as [number, number, number]); const keep = el.value; renderPractice(); $<HTMLSelectElement>('p-lib').value = keep; estimate(); },
  'p-speed': (el) => { S.prac.demoSpeed = +el.value; },
  'rv-speed': (el) => { S.review!.speed = +el.value; },
};

/** The interface's listeners, all on `#ui` and all ending with `scope`. */
export function bindUi(ui: HTMLElement, scope: Scope) {
  scope.listen(ui, 'pointerdown', (e) => { if (e.pointerType === 'touch') document.documentElement.classList.add('touching'); });
  scope.listen(ui, 'focusin', (e) => {
    const el = e.target;
    if (!(el instanceof HTMLElement) || !el.matches('button, input, select, a')) return;
    document.querySelectorAll('.nav-on').forEach((n) => { if (n !== el) n.classList.remove('nav-on'); });
    el.classList.add('nav-on');
  });
  scope.listen(ui, 'click', (e) => {
    const el = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-act]') : null;
    const name = el?.dataset.act;
    if (el && name && !controller.capturing) actions[name]?.(el);
  });
  const onInput = (e: Event) => {
    const el = e.target;
    if (el instanceof HTMLInputElement) { const name = el.dataset.in; if (name) inputs[name]?.(el); }
    else if (el instanceof HTMLSelectElement) { const name = el.dataset.in; if (name) selects[name]?.(el); }
  };
  scope.listen(ui, 'input', onInput);
  scope.listen(ui, 'change', onInput);
}
