import type { CarKind } from './cars.ts';
import { controller } from './controller.ts';
import { resetGuide, practicePct } from './hints.ts';
import { t, setLang, getLang, type Key } from './i18n.ts';
import { applyRolls, startMatch, startEndless, beginRound, nextRound, retryRound, showSummary, updateRound } from './modes/arcade.ts';
import { startPractice, setTarget, startDemo, updatePractice, exportCalibration } from './modes/practice.ts';
import { openReview, branchFromHere, closeReview, reviewQuats, updateReview, stepReview } from './modes/review.ts';
import { startRings, updateRings } from './modes/rings.ts';
import { navigate } from './nav/pad-nav.ts';
import { setScreen, openOverlay, closeOverlay, pause } from './nav/screens.ts';
import { warnOnSaveError } from './notice.ts';
import { createRingsRuntime } from './rings/index.ts';
import { Scene3D, type View, type Tint, type CamId, type BallView, type ZoneState } from './scene.ts';
import { S, IDENT, initState } from './state.ts';
import { store, type ActionId, type GuidePos, type BallSkin } from './store.ts';
import { deviceLine, rollsNote, type SettingsTab } from './ui-views.ts';
import { $, markNav } from './ui/dom-util.ts';
import { placeGuide, placeBallTag } from './ui/hud.ts';
import { renderOverlay, updateSettingsDiag } from './ui/overlays.ts';
import { estimate, renderPractice } from './ui/practice-panel.ts';
import { recommend, actionToRaw, NEUTRAL_ACTION, type RollSet } from '../core/guide.ts';
import { NEUTRAL_RAW, isNeutral, processInput } from '../core/input.ts';
import { angleBetweenDeg, qFromPYR, pyrFromQ, qSlerp, type Quat, type Vec3 } from '../core/math.ts';
import { DT, STATE_SIZE, TICK_RATE, makeState, stepRotation, stateQuat } from '../core/physics.ts';
import type { RingsMapId, RingsMode } from '../core/rings/index.ts';
import { POSE_LIBRARY, ghostPosition } from '../core/rounds.ts';
import { poseErrorDeg, type RoundSetup } from '../core/roundsim.ts';
import { thresholdDeg, type GuideMode, type Level } from '../core/scoring.ts';

// ---------- pad panel ----------

// ---------- screens ----------

// ---------- arcade ----------

// ---------- ice rings ----------

// ---------- practice ----------

// ---------- review ----------

// ---------- overlays ----------

// ---------- actions ----------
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
    const a = el.dataset.v as ActionId, st = $('cap-status');
    st.className = 'msg warn';
    const b = await controller.capturePad((ph) => { st.textContent = controller.pad() ? t(`set.capture.${ph}` as Key) : `${t('dev.none')} (Esc)`; });
    if (b !== undefined) { store.profile.pad[a] = b; store.saveProfile(); }
    renderOverlay();
  },
  'bind-key': async (el) => {
    const a = el.dataset.v as ActionId, st = $('cap-status');
    st.className = 'msg warn'; st.textContent = t('set.capture.key');
    const k = await controller.captureKey();
    if (k !== undefined) { store.profile.keys[a] = k; store.saveProfile(); }
    renderOverlay();
  },
  'clear-pad': (el) => { store.profile.pad[el.dataset.v as ActionId] = null; store.saveProfile(); renderOverlay(); },
  'clear-key': (el) => { store.profile.keys[el.dataset.v as ActionId] = null; store.saveProfile(); renderOverlay(); },
  'reset-profile': () => { store.resetProfile(); renderOverlay(); },
  'reset-stats': (el) => { store.resetStats(); if (S.match) S.match.record = 0; el.textContent = t('set.resetDone'); },
};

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
  stick: (el) => { const right = el.value === 'right'; store.profile.axisX = right ? 2 : 0; store.profile.axisY = right ? 3 : 1; store.saveProfile(); renderOverlay(); },
  axis: (el) => { store.profile[el.dataset.k as 'axisX' | 'axisY'] = +el.value; store.saveProfile(); },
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
  lib: (el) => { setTarget([...POSE_LIBRARY[+el.value].pyr] as [number, number, number]); const keep = el.value; renderPractice(); $<HTMLSelectElement>('p-lib').value = keep; estimate(); },
  'p-guide': (el) => { S.prac.guideOn = el.checked; },
  'p-side': (el) => { S.prac.side = el.checked; S.scene.cutTo(el.checked ? 'side' : 'practice'); }, // the ghost jumps with the view, so the camera cuts too
  'p-speed': (el) => { S.prac.demoSpeed = +el.value; },
  'rv-time': (el) => { const v = S.review!; v.t = +el.value; v.playing = false; $('rv-play').textContent = t('rev.play'); },
  'rv-speed': (el) => { S.review!.speed = +el.value; },
};

// ---------- focus + controller navigation ----------

// ---------- render ----------
function sceneState(o: { car?: CarKind; env?: boolean; player?: Quat | null; playerPos?: Vec3; ghost?: { q: Quat; pos: Vec3 } | null; path?: Vec3 | null; tint?: Tint; zone?: { q: Quat; pct: number; err: number; final?: boolean; box?: boolean } | null; ball?: (BallView & { at: Vec3; patch?: boolean }) | null; ballFx?: boolean }) {
  S.scene.setCar(o.car ?? store.prefs.car);
  S.scene.setBallSkin(store.prefs.ballSkin);
  S.scene.setEnv(o.env ?? true);
  S.scene.setPlayer(o.player ?? IDENT, o.player !== null, o.playerPos);
  S.scene.setGhost(o.ghost?.q ?? IDENT, o.ghost?.pos ?? [0, 0, 0], !!o.ghost);
  S.scene.setPath(o.path ?? null, o.ghost ? null : o.ball ?? null);
  S.scene.showBallFx(o.ballFx ?? false);
  S.scene.setTint(o.tint ?? 'ghost');
  const z = o.zone;
  const tol = z ? thresholdDeg(z.pct) : 0;
  // Same rule as the score: inside means the angle is within the level's tolerance.
  S.scene.setZone(z && store.prefs.zoneBox && z.box !== false ? { q: z.q, tolDeg: tol } : null);
  // The painted zone on the ball follows the same rule as the outline.
  S.scene.setBall(o.ball ?? null, o.ball?.at, o.ball?.patch ? (z && z.err <= tol ? 'in' : 'out') : null);
  const touching: ZoneState = z ? (z.err <= tol ? 'in' : z.final ? 'fail' : 'out') : 'out';
  S.scene.setHitbox(o.ball && store.prefs.showHitbox ? touching : null);
  S.scene.setOutline(touching);
}
const STATIC_GHOST: Vec3 = [-5.2, 0.6, 2];
/** A screen taller than it is wide: the panels stack at the top and the scene is pushed down. */
const UPRIGHT = matchMedia('(max-width: 860px) and (orientation: portrait)');
const upright = () => UPRIGHT.matches;
/** A phone held sideways: the menu list fills the left, so the cars move right (same test as the stylesheet). */
const SIDEWAYS = matchMedia('(max-height: 520px) and (orientation: landscape)');
const sideways = () => SIDEWAYS.matches;

function buildViews(): View[] {
  const views: View[] = [];
  if (S.review) {
    const v = S.review, q = reviewQuats(v);
    const gp = ghostPosition(v.setup, v.t);
    for (const [id, pq] of [['a', q.a], ['b', q.b]] as const) {
      views.push({ el: $(`rv-view-${id}`), cam: 'main', before: () => sceneState({ player: pq, ghost: { q: v.setup.target, pos: gp }, path: null, zone: { q: v.setup.target, pct: v.thresholdPct, err: angleBetweenDeg(pq, v.setup.target) } }) });
    }
    return views;
  }
  if (S.screen === 'menu' || S.screen === 'loading' || S.screen === 'summary') {
    views.push({ el: null, cam: 'menu', shiftX: sideways() ? 0.2 : 0, shiftY: upright() ? 0.3 : 0, before: () => sceneState({ player: stateQuat(S.showcase.state), ghost: { q: S.showcase.target, pos: [-4.8, 0, 0] } }) });
  } else if (S.screen === 'rings' && S.rings.running) {
    const f = S.rings.frame(S.spin, S.lastDt, S.scene.resolutionScale <= 0.6);
    if (f) views.push({
      el: null,
      cam: 'rings',
      shiftY: upright() ? 0.05 : 0,
      before: () => {
        sceneState({ env: false, player: f.playerQuat, playerPos: f.playerPos, ghost: null });
        S.scene.setRingsCamera(f.camPos, f.camLook, f.fov);
      },
    });
  } else if (S.round) {
    const r = S.round;
    const active = r.phase === 'active';
    const q = active ? qSlerp(stateQuat(r.sim.prev), stateQuat(r.sim.state), r.alpha) : stateQuat(r.sim.state);
    const reduced = store.prefs.reducedMotion;
    const gp = reduced ? (r.phase === 'result' ? [0, 0, 0] as Vec3 : STATIC_GHOST) : ghostPosition(r.setup, r.sim.tick + (active ? r.alpha : 0));
    const tint: Tint = r.phase === 'result' ? (r.result!.hit ? 'pass' : 'fail') : 'ghost';
    const free = !!r.setup.ball?.free; // ball touches without the ghost car
    const zone = { q: r.setup.target, pct: r.thresholdPct, err: r.phase === 'result' ? r.result!.errorDeg : poseErrorDeg(r.setup, q), final: r.phase === 'result', box: !free };
    const ball = r.setup.ball ? { ...r.setup.ball, at: gp, patch: free, car: free ? q : undefined } : null;
    views.push({ el: null, cam: ball ? 'ball' : 'main', before: () => sceneState({ player: q, ghost: free ? null : { q: r.setup.target, pos: gp }, path: reduced || r.phase === 'result' ? null : r.setup.ghostFrom, tint, zone, ball, ballFx: true }) });
    if (r.phase === 'result' && !$('result').hidden) {
      // same camera for both thumbnails so the two poses can be compared directly
      views.push({ el: $('th-you'), cam: 'thumb', before: () => sceneState({ env: false, player: q, ghost: null, zone }) });
      views.push({ el: $('th-target'), cam: 'thumb', before: () => sceneState({ env: false, player: null, ghost: { q: r.setup.target, pos: [0, 0, 0] }, tint }) });
    }
  } else if (S.screen === 'practice') {
    const a = S.prac.acc / DT;
    const q = qSlerp(stateQuat(S.prac.prev), stateQuat(S.prac.state), Math.min(1, a));
    const gpos: Vec3 = S.prac.side ? [0, 0, 5.6] : [-4.8, 0, 0];
    const cam: CamId = S.prac.side ? 'side' : 'practice';
    views.push({ el: null, cam, shiftY: upright() && !S.prac.collapsed ? 0.12 : 0, before: () => sceneState({ player: q, ghost: { q: S.prac.target, pos: gpos }, zone: { q: S.prac.target, pct: practicePct(), err: angleBetweenDeg(q, S.prac.target) } }) });
    const d = S.prac.demo;
    if (d) {
      const i = Math.min(d.run.ticks, Math.floor(d.t)) * STATE_SIZE, s = d.run.states;
      views.push({ el: $('p-demoview'), cam: 'thumb', before: () => sceneState({ env: false, player: [s[i], s[i + 1], s[i + 2], s[i + 3]], ghost: { q: S.prac.target, pos: [0, 0, 0] } }) });
    }
  }
  if (S.overlays[S.overlays.length - 1] === 'touch') {
    document.querySelectorAll<HTMLElement>('#overlay [data-skin]').forEach((el) => {
      views.push({ el, cam: 'ballpick', before: () => S.scene.previewBall(el.dataset.skin as BallSkin, S.spin * 0.7) });
    });
  }
  if (S.overlays[S.overlays.length - 1] === 'cars') {
    const q = qFromPYR(0, S.spin * 40, 0);
    document.querySelectorAll<HTMLElement>('#overlay [data-car]').forEach((el) => {
      views.push({ el, cam: 'preview', before: () => sceneState({ car: el.dataset.car as CarKind, env: false, player: q, ghost: null }) });
    });
  }
  return views;
}

function updateShowcase(dt: number) {
  const sc = S.showcase;
  const steps = Math.min(4, Math.round(dt * TICK_RATE));
  for (let k = 0; k < steps; k++) {
    if (sc.tick % 12 === 0) {
      const r = recommend(sc.state, sc.target, { tuning: { sensitivity: 1, deadzone: 0.05, invertPitch: false }, rolls: { left: true, right: true, mod: false }, remainingTicks: null, prev: sc.act, fast: true });
      // Hold the action only as long as it was planned for: close to the pose the guide plans short taps, and a tap held for the whole 12 ticks spins the car past it and keeps it twitching.
      sc.act = r.action; sc.until = sc.tick + Math.min(12, r.segTicks);
      sc.settled = r.phase === 'hold' ? sc.settled + 1 : 0;
      if (sc.settled > 14) { // rest on the pose, then pick another one
        sc.seed = (sc.seed * 1664525 + 1013904223) >>> 0;
        const u = (n: number) => (((sc.seed >>> n) & 0xff) / 255) * 2 - 1;
        sc.target = qFromPYR(u(0) * 50, u(8) * 120, u(16) * 150);
        sc.settled = 0;
      }
    }
    const e = processInput(actionToRaw(sc.tick < sc.until ? sc.act : NEUTRAL_ACTION), { sensitivity: 1, deadzone: 0.05, invertPitch: false });
    stepRotation(sc.state, e.pitch * 0.55, e.yaw * 0.55, e.roll * 0.3, DT);
    sc.tick++;
  }
}

function frame(now: number) {
  const dt = Math.min(0.1, (now - S.lastFrame) / 1000 || 0);
  S.lastFrame = now;
  S.lastDt = dt || 1 / 60;
  S.spin += dt;
  const polled = controller.poll();
  if (S.awaitNeutral && isNeutral(polled)) S.awaitNeutral = false;
  S.raw = S.awaitNeutral ? { ...NEUTRAL_RAW } : polled;

  if (controller.took('pause')) {
    if (S.overlays.length) { if (!controller.capturing) closeOverlay(); }
    else if (S.review) closeReview();
    else if (S.screen === 'summary') $('summary').querySelector<HTMLElement>('[data-back]')?.click();
    else pause();
  }
  navigate();

  if (S.overlays.length) { S.raw = polled; updateSettingsDiag(); }
  else if (S.review) updateReview(dt);
  else if (S.screen === 'rings') updateRings(dt);
  else if (S.round) updateRound(dt);
  else if (S.screen === 'practice') updatePractice(dt);
  if (S.screen === 'menu' || S.screen === 'summary') { if (!store.prefs.reducedMotion) updateShowcase(dt); }
  controller.flushEdges();
  S.scene.setBoost(
    S.overlays.length || S.review
      ? false
      : S.screen === 'rings' && S.rings.running
        ? S.rings.boosting()
        : S.round
          ? S.round.phase === 'active' && S.round.sim.boosting
          : S.screen === 'practice' && S.prac.boosting,
  ); // the review draws the same car twice (attempt and correction), so no flame there
  S.scene.render(buildViews());
  placeBallTag();
  requestAnimationFrame(frame);
}

// ---------- boot ----------
async function loadAll() {
  const bar = $('load-bar'), label = $('load-label'), err = $('load-error'), retry = $('load-retry');
  err.hidden = true; retry.hidden = true; bar.style.width = '0%';
  label.textContent = t('load.title');
  try {
    await S.scene.load((done, total, what) => {
      const pct = Math.round((100 * done) / total);
      bar.style.width = `${pct}%`;
      bar.parentElement!.setAttribute('aria-valuenow', String(pct));
      label.textContent = `${t('load.title')} · ${t(what === 'cars' ? 'load.cars' : 'load.arena')} ${done}/${total}`;
    });
    S.scene.setCar(store.prefs.car);
    setScreen('menu');
  } catch (e) {
    console.error(e);
    err.textContent = t('load.failed'); err.hidden = false;
    retry.textContent = t('load.retry'); retry.hidden = false;
    retry.focus();
  }
}

export function boot() {
  setLang(store.prefs.lang);
  document.title = `AXIS — ${t('app.subtitle')}`;
  document.documentElement.classList.toggle('reduced', store.prefs.reducedMotion);
  placeGuide();
  controller.init();
  const scene = new Scene3D($<HTMLCanvasElement>('scene'));
  scene.motion = !store.prefs.reducedMotion;
  initState(scene, createRingsRuntime(scene.scene));
  $('load-retry').addEventListener('click', loadAll);

  const ui = $('ui');
  ui.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') document.documentElement.classList.add('touching'); });
  ui.addEventListener('focusin', (e) => {
    const el = e.target;
    if (!(el instanceof HTMLElement) || !el.matches('button, input, select, a')) return;
    document.querySelectorAll('.nav-on').forEach((n) => { if (n !== el) n.classList.remove('nav-on'); });
    el.classList.add('nav-on');
  });
  ui.addEventListener('click', (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
    if (el && !controller.capturing) actions[el.dataset.act!]?.(el);
  });
  const onInput = (e: Event) => { const el = e.target as HTMLInputElement; if (el.dataset?.in) inputs[el.dataset.in]?.(el); };
  ui.addEventListener('input', onInput);
  ui.addEventListener('change', onInput);

  // Losing focus, hiding the tab or unplugging the controller pauses and drops held inputs.
  addEventListener('blur', () => { controller.clear(); pause('pause.lost'); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { controller.clear(); pause('pause.lost'); } });
  warnOnSaveError(ui);
  controller.onDisconnect = () => pause('pause.disc');
  controller.onChange = () => {
    const d = document.getElementById('menu-device');
    if (d && S.screen === 'menu') d.textContent = deviceLine(); else deviceLine();
    const topOv = S.overlays[S.overlays.length - 1];
    if ((topOv === 'settings' && !controller.capturing) || topOv === 'rings') renderOverlay();
    S.padKey = '';
  };
  requestAnimationFrame((n) => { S.lastFrame = n; requestAnimationFrame(frame); });
  loadAll();
}
