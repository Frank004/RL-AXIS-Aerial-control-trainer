/**
 * What every control does. A button carries `data-act`, a field carries `data-in`; one listener
 * on `#ui` looks the name up here. Nothing else in the app listens to clicks on the interface.
 */
import { CAR_KINDS } from './cars.ts';
import { controller } from './controller.ts';
import { resetGuide, practicePct } from './hints.ts';
import { t, getLang, type Key } from './i18n.ts';
import { Scope } from './lifecycle.ts';
import { applyRolls, startMatch, startEndless, beginRound, nextRound, retryRound, showSummary } from './modes/arcade.ts';
import { startPractice, setTarget, startDemo, exportCalibration } from './modes/practice.ts';
import { openReview, branchFromHere, closeReview, stepReview } from './modes/review.ts';
import { openRingsSetup, startRings } from './modes/rings.ts';
import { setScreen, openOverlay, closeOverlay, pause } from './nav/screens.ts';
import { PICTURES, PICTURE_LEVELS } from './picture.ts';
import { SCENERY_DETAILS } from './rings/scenery-detail.ts';
import { defaultSizes, layoutKey } from './screen-layout.ts';
import { S } from './state.ts';
import { store, BALL_SKINS, ACTIONS, CAM_KEYS, CAM_LIMITS, GUIDE_POS, SCREEN_ROLLS, defaultCamPrefs, isDefaultCam } from './store.ts';
import { rollsNote, SETTINGS_TABS } from './ui-views.ts';
import { $, markNav, applyLanguage } from './ui/dom-util.ts';
import { placeGuide } from './ui/hud.ts';
import { LAYOUT_MODES, pickLayoutItem, sizeLayoutItem } from './ui/layout-editor.ts';
import { renderOverlay } from './ui/overlays.ts';
import { holdNow } from './ui/screen-place.ts';
import { estimate, renderPractice } from './ui/practice-panel.ts';
import { pyrFromQ } from '../core/math.ts';
import { TICK_RATE, makeState, stateQuat } from '../core/physics.ts';
import { RING_CAM_MODES } from '../core/rings/camera.ts';
import { RINGS_MAPS, RINGS_MODES, RINGS_ROUTES } from '../core/rings/constants.ts';
import { POSE_LIBRARY } from '../core/rounds.ts';
import type { RoundSetup } from '../core/roundsim.ts';
import { LEVELS, GUIDE_MODES } from '../core/scoring.ts';

/**
 * The control's `data-v`, if it is one of the values the setting accepts. Anything else (a page
 * that was tampered with) is ignored instead of being stored.
 */
function choice<T extends string>(el: HTMLElement, allowed: readonly T[]): T | undefined {
  const v = el.dataset.v;
  return allowed.find((x) => x === v);
}

/** Buttons (`data-act`). */
const actions: Record<string, (el: HTMLElement) => void> = {
  start: () => startMatch(),
  endless: () => startEndless(),
  touch: () => openOverlay('touch'),
  rings: () => openRingsSetup(),
  'rings-setup': () => openRingsSetup(),
  'rings-retry': () => { void S.rings.load(true); },
  reload: () => { location.reload(); },
  'rings-controls': () => { S.settingsTab = 'controls'; openOverlay('settings'); },
  'rings-map': (el) => { const v = choice(el, RINGS_MAPS); if (!v) return; store.prefs.ringsMap = v; store.savePrefs(); renderOverlay(); },
  'rings-mode': (el) => { const v = choice(el, RINGS_MODES); if (!v) return; store.prefs.ringsMode = v; store.savePrefs(); renderOverlay(); },
  'ring-cam-mode': (el) => { const v = choice(el, RING_CAM_MODES); if (!v) return; store.prefs.ringCamMode = v; store.savePrefs(); renderOverlay(); },
  'rings-boost': () => { store.prefs.ringsBoostTank = !store.prefs.ringsBoostTank; store.savePrefs(); renderOverlay(); },
  'rings-route': (el) => { const v = choice(el, RINGS_ROUTES); if (!v) return; store.prefs.ringsRoute = v; S.ringsLevelOpen = false; store.savePrefs(); renderOverlay(); },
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
  'set-tab': (el) => { const v = choice(el, SETTINGS_TABS); if (!v || controller.capturing) return; S.settingsTab = v; renderOverlay(); },
  cars: () => openOverlay('cars'),
  settings: () => openOverlay('settings'),
  credits: () => openOverlay('credits'),
  close: () => closeOverlay(),
  pause: () => pause(),
  hint: () => { if (S.round) S.guide.hintUntil = S.round.sim.tick + 2 * TICK_RATE; },
  'set-level': (el) => {
    const v = choice(el, LEVELS);
    if (!v) return;
    store.prefs.level = v; store.savePrefs();
    if (S.screen === 'arcade' && S.match) { S.overlays.length = 0; renderOverlay(); if (S.match.endless) startEndless(S.match.endless.touch); else startMatch(); S.awaitNeutral = true; } // new match keeps records comparable
    else renderOverlay();
  },
  'set-mode': (el) => {
    const v = choice(el, GUIDE_MODES);
    if (!v) return;
    store.prefs.guideMode = v; store.savePrefs();
    renderOverlay();
  },
  'set-car': (el) => { const v = choice(el, CAR_KINDS); if (!v) return; store.prefs.car = v; store.savePrefs(); renderOverlay(); }, // round and score are untouched
  'set-skin': (el) => { const v = choice(el, BALL_SKINS); if (!v) return; store.prefs.ballSkin = v; store.savePrefs(); renderOverlay(); },
  'picture-level': (el) => {
    const v = choice(el, PICTURE_LEVELS);
    if (!v) return;
    Object.assign(store.prefs, PICTURES[v]); store.savePrefs();
    S.scene.effects = store.prefs.effects;
    renderOverlay();
  },
  scenery: (el) => { const v = choice(el, SCENERY_DETAILS); if (!v) return; store.prefs.scenery = v; store.savePrefs(); renderOverlay(); }, // taken up by the next run
  'guide-pos': (el) => { const v = choice(el, GUIDE_POS); if (!v) return; store.prefs.guidePos = v; store.savePrefs(); placeGuide(); renderOverlay(); },
  'screen-roll': (el) => { const v = choice(el, SCREEN_ROLLS); if (!v) return; store.prefs.screenRoll = v; store.savePrefs(); applyRolls(); if (S.screen === 'practice') estimate(); renderOverlay(); },
  'layout-edit': () => {
    S.layout = { mode: S.screen === 'arcade' || S.screen === 'practice' ? 'air' : 'drive', pick: 'all' }; // the controls of the play under it
    openOverlay('layout');
  },
  'layout-mode': (el) => { const v = choice(el, LAYOUT_MODES); if (!v) return; S.layout.mode = v; renderOverlay(); },
  'layout-mirror': () => { store.prefs.screenMirror = !store.prefs.screenMirror; store.savePrefs(); renderOverlay(); },
  // The arrangement in sight goes back to the factory's; the sizes are shared by all of them.
  'layout-reset': () => {
    store.prefs.screenLayout = { ...store.prefs.screenLayout, [layoutKey(S.layout.mode, holdNow())]: undefined };
    store.prefs.screenSizes = defaultSizes();
    S.layout.pick = 'all';
    store.savePrefs(); renderOverlay();
  },
  lang: () => { store.prefs.lang = getLang() === 'en' ? 'es' : 'en'; store.savePrefs(); applyLanguage(store.prefs.lang); renderOverlay(); },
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
  // The panel is drawn again with the captured pose: the button keeps the focus it had, as the list of poses does.
  'p-capture': (el) => {
    const had = document.activeElement === el;
    const e = pyrFromQ(stateQuat(S.prac.state)); setTarget([e.pitch, e.yaw, e.roll]); renderPractice(); estimate();
    if (had) document.querySelector<HTMLElement>('#practice [data-act="p-capture"]')?.focus({ preventScroll: true });
  },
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
    const a = choice(el, ACTIONS), st = $('cap-status'), scope = S.scope;
    if (!a) return;
    st.className = 'msg warn';
    const b = await controller.capturePad((ph) => { st.textContent = controller.pad() ? t(`set.capture.${ph}` as Key) : `${t('dev.none')} (${t('set.capture.cancel')})`; }, scope.signal);
    if (scope.disposed) return; // the app stopped while waiting: there is no settings screen to redraw
    if (b !== undefined) { store.profile.pad[a] = b; store.saveProfile(); }
    renderOverlay();
  },
  'bind-key': async (el) => {
    const a = choice(el, ACTIONS), st = $('cap-status'), scope = S.scope;
    if (!a) return;
    st.className = 'msg warn'; st.textContent = t('set.capture.key');
    const k = await controller.captureKey(scope.signal);
    if (scope.disposed) return;
    if (k !== undefined) { store.profile.keys[a] = k; store.saveProfile(); }
    renderOverlay();
  },
  'clear-pad': (el) => { const a = choice(el, ACTIONS); if (!a) return; store.profile.pad[a] = null; store.saveProfile(); renderOverlay(); },
  'clear-key': (el) => { const a = choice(el, ACTIONS); if (!a) return; store.profile.keys[a] = null; store.saveProfile(); renderOverlay(); },
  'reset-profile': () => { store.resetProfile(); renderOverlay(); },
  'reset-stats': (el) => { store.resetStats(); if (S.match) S.match.record = 0; el.textContent = t('set.resetDone'); },
};

/** The preset follows the values as they are edited, without redrawing the tab under a slider being dragged. */
function showCamPreset() {
  const sel = document.querySelector<HTMLSelectElement>('select[data-in="cam-preset"]');
  if (sel) sel.value = isDefaultCam(store.prefs) ? 'default' : 'custom';
}

/** Fields (`data-in`): sliders, number boxes and checkboxes. */
const inputs: Record<string, (el: HTMLInputElement) => void> = {
  tune: (el) => {
    const k = el.dataset.k;
    if (k !== 'sensitivity' && k !== 'deadzone') return;
    const v = Math.min(+el.max, Math.max(+el.min, +el.value || 0));
    store.profile.tuning[k] = v; store.saveProfile();
    el.parentElement!.querySelectorAll<HTMLInputElement>('input').forEach((o) => { if (o !== el) o.value = String(v); });
  },
  cam: (el) => {
    const k = CAM_KEYS.find((c) => c === el.dataset.k);
    if (!k) return;
    const l = CAM_LIMITS[k];
    const n = Number(el.value);
    const v = Math.min(l.max, Math.max(l.min, Number.isFinite(n) ? n : l.def));
    store.prefs[k] = v; store.savePrefs();
    el.parentElement!.querySelectorAll<HTMLInputElement>('input').forEach((o) => { if (o !== el) o.value = String(v); });
    showCamPreset();
  },
  'cam-invert': (el) => { store.prefs.camInvertSwivel = el.checked; store.savePrefs(); showCamPreset(); },
  prof: (el) => {
    const k = el.dataset.k;
    if (k !== 'steeringSensitivity' && k !== 'freeLookDeadzone') return;
    const v = Math.min(+el.max, Math.max(+el.min, +el.value || 0));
    store.profile[k] = v; store.saveProfile();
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
    const k = el.dataset.k;
    if (k !== 'left' && k !== 'right' && k !== 'mod') return;
    store.prefs.rolls = { ...store.prefs.rolls, [k]: el.checked }; store.savePrefs();
    $('rolls-note').textContent = rollsNote();
    applyRolls();
    if (S.screen === 'practice') estimate();
  },
  'screen-controls': (el) => { store.prefs.screenControls = el.checked; store.savePrefs(); applyRolls(); renderOverlay(); }, // hints name the rolls the device has
  'screen-mirror': (el) => { store.prefs.screenMirror = el.checked; store.savePrefs(); },
  'layout-size': (el) => sizeLayoutItem(+el.value),
  hitbox: (el) => { store.prefs.showHitbox = el.checked; store.savePrefs(); },
  effects: (el) => { store.prefs.effects = el.checked; store.savePrefs(); S.scene.effects = el.checked; renderOverlay(); },
  realistic: (el) => { store.prefs.realistic = el.checked; store.savePrefs(); S.scene.realistic = el.checked; },
  landscape: (el) => { store.prefs.landscape = el.checked; store.savePrefs(); }, // the Rings world reads it every frame
  mist: (el) => { store.prefs.mist = el.checked; store.savePrefs(); renderOverlay(); }, // and this too
  zone: (el) => { store.prefs.zoneBox = el.checked; store.savePrefs(); },
  auto: (el) => { store.prefs.autoAdvance = el.checked; store.savePrefs(); },
  sound: (el) => { store.prefs.sound = el.checked; store.savePrefs(); S.audio.setEnabled(el.checked); if (el.checked) S.audio.unlock(); },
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
  // "Custom" only says the values differ from the preset: choosing it changes nothing.
  'cam-preset': (el) => { if (el.value === 'default') { Object.assign(store.prefs, defaultCamPrefs()); store.savePrefs(); } renderOverlay(); },
  'layout-pick': (el) => pickLayoutItem(el.value),
  stick: (el) => { const right = el.value === 'right'; store.profile.axisX = right ? 2 : 0; store.profile.axisY = right ? 3 : 1; store.saveProfile(); renderOverlay(); },
  axis: (el) => { const k = el.dataset.k; if (k !== 'axisX' && k !== 'axisY') return; store.profile[k] = +el.value; store.saveProfile(); },
  // The panel is drawn again with the new pose: the list keeps its choice, and the focus if it had it (a controller
  // changes it with left and right, and goes on from there).
  lib: (el) => { setTarget([...POSE_LIBRARY[+el.value].pyr] as [number, number, number]); const keep = el.value, had = document.activeElement === el; renderPractice(); const lib = $<HTMLSelectElement>('p-lib'); lib.value = keep; if (had) lib.focus({ preventScroll: true }); estimate(); },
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
    // Waiting for a button or a key: a tap or a click anywhere gives it up, the way Escape does. Without a
    // keyboard there is no Escape, and with no controller in hand the wait would never end.
    if (controller.capturing) { controller.stopCapture(); return; }
    if (!el || !name) return;
    // Safari does not give the focus to a button that is clicked or tapped. The focus is where a redraw and the
    // controller go on from, so it is given here: every browser then behaves the same.
    if (el instanceof HTMLButtonElement && document.activeElement !== el) el.focus({ preventScroll: true });
    actions[name]?.(el);
  });
  const onInput = (e: Event) => {
    const el = e.target;
    if (el instanceof HTMLInputElement) { const name = el.dataset.in; if (name) inputs[name]?.(el); }
    else if (el instanceof HTMLSelectElement) { const name = el.dataset.in; if (name) selects[name]?.(el); }
  };
  scope.listen(ui, 'input', onInput);
  scope.listen(ui, 'change', onInput);
}
