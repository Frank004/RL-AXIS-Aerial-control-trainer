import type { CarKind } from './cars.ts';
import { controller } from './controller.ts';
import { mount } from './dom.ts';
import { resetGuide, guideRolls, practicePct, updateGuide } from './hints.ts';
import { t, setLang, getLang, type Key } from './i18n.ts';
import { warnOnSaveError } from './notice.ts';
import { createRingsRuntime } from './rings/index.ts';
import { Scene3D, type View, type Tint, type CamId, type BallView, type ZoneState } from './scene.ts';
import { S, IDENT, initState, type OverlayId, type ReviewCtx, type Screen } from './state.ts';
import { store, type ActionId, type GuidePos, type RunKind, type BallSkin } from './store.ts';
import { deviceLine, navHint, rollsNote, touchKind, type SettingsTab } from './ui-views.ts';
import { renderResult, renderSummary } from './ui/cards.ts';
import { $, show, menuItems, markNav, focusFirst } from './ui/dom-util.ts';
import { placeGuide, renderPadPanel, drawPad, renderMenu, renderHud, updateHud, mountRingsHud, placeBallTag } from './ui/hud.ts';
import { renderOverlay, updateSettingsDiag } from './ui/overlays.ts';
import { estimate, renderPractice, drawPractice } from './ui/practice-panel.ts';
import { renderReview, drawReview } from './ui/review-panel.ts';
import { makeBoost, stepBoost } from '../core/boost.ts';
import { endlessLevel, runOver } from '../core/endless.ts';
import { recommend, simulateGuided, estimateTicksToReach, actionToRaw, NEUTRAL_ACTION, type GuidedRun, type RollSet } from '../core/guide.ts';
import { NEUTRAL_RAW, isNeutral, processInput } from '../core/input.ts';
import { angleBetweenDeg, qFromPYR, pyrFromQ, qSlerp, type Quat, type Vec3 } from '../core/math.ts';
import { DT, SIM_VERSION, STATE_SIZE, TICK_RATE, makeState, stepRotation, stateQuat } from '../core/physics.ts';
import type { RingsMapId, RingsMode } from '../core/rings/index.ts';
import { Rng } from '../core/rng.ts';
import { GENERATOR_VERSION, POSE_LIBRARY, generateSession, nextWave, ghostPosition } from '../core/rounds.ts';
import { RoundSim, poseErrorDeg, type RoundSetup } from '../core/roundsim.ts';
import { ROUNDS_PER_MATCH, Scorer, matchPercent, thresholdDeg, hintLimits, type GuideMode, type Level } from '../core/scoring.ts';
import { nextTouch } from '../core/touch.ts';

/** The ticked air rolls changed: drop hints made with the old ones, and the rounds still to come in a match. */
function applyRolls() {
  resetGuide(); S.prac.demo = null;
  const demoBtn = document.getElementById('p-demo');
  if (demoBtn) demoBtn.textContent = t('prac.demo');
  if (!S.match) return;
  S.match.rolls = guideRolls();
  const { spec, idx } = S.match;
  if (!S.match.endless) spec.rounds = [...spec.rounds.slice(0, idx + 1), ...generateSession(spec.seed, spec.level, ROUNDS_PER_MATCH, S.match.rolls, spec.seconds).rounds.slice(idx + 1)];
}

// ---------- pad panel ----------

// ---------- screens ----------
function setScreen(s: Screen) {
  const prev = S.screen;
  S.screen = s;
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
const ENTER_SECTIONS: Record<Screen, string[]> = { loading: [], menu: ['menu'], summary: ['summary'], arcade: ['hud', 'padpanel'], practice: ['hud', 'padpanel', 'practice'], rings: ['hud'] };
let enterTimer = 0;
function enterScreen(s: Screen, prev: Screen) {
  if (store.prefs.reducedMotion) return; // the camera cuts on its own when the view changes
  const intro = s === 'menu' && prev === 'loading';
  if (intro) S.scene.flyTo('menu', true);
  clearEnter();
  for (const id of ENTER_SECTIONS[s]) $(id).classList.add('enter', ...(intro ? ['intro'] : []));
  enterTimer = window.setTimeout(clearEnter, intro ? 1800 : 900);
}
function clearEnter() {
  clearTimeout(enterTimer);
  for (const id of ['menu', 'summary', 'hud', 'padpanel', 'practice']) $(id).classList.remove('enter', 'intro');
}

// ---------- arcade ----------
function startMatch(seed?: number, seconds = store.prefs.timerSec) {
  const p = store.prefs;
  const s = seed ?? (Math.floor(Math.random() * 0xffffffff) >>> 0);
  S.match = { spec: generateSession(s, p.level, ROUNDS_PER_MATCH, guideRolls(), seconds), scorer: new Scorer(p.level), idx: 0, mode: p.guideMode, record: store.getRecord(p.level, p.guideMode), isNewRecord: false, rolls: guideRolls() };
  beginRound('arcade', S.match.spec.rounds[0], S.match.spec.rounds[0].thresholdPct);
  setScreen('arcade');
}

/**
 * Endless run: waves keep coming and are judged on contact without stopping the game.
 * It starts on easy, steps up to medium and then hard, and ends on the third miss.
 * With infinite tries a miss never ends it: the player stops it from the pause menu, and the run stays off the board.
 * With `touch`, a ball comes in with every ghost and the pose is the one that meets it.
 */
function startEndless(touch = false) {
  const p = store.prefs;
  const seed = Math.floor(Math.random() * 0xffffffff) >>> 0;
  const rolls = guideRolls();
  const rng = new Rng(seed);
  const run: RunKind = touch ? touchKind() : 'endless';
  const seconds = p.timerSec; // one timer for every mode
  const lives = p.endlessLives; // 0: infinite tries
  const level = endlessLevel(0, p.level); // the chosen difficulty is where the run starts
  const first = touch ? nextTouch(rng, level, makeState(), 0, rolls, store.profile.tuning, { free: run === 'touchFree', seconds }) : nextWave(rng, level, makeState(), 0, rolls, store.profile.tuning, seconds);
  S.scene.clearBallFx();
  S.match = { spec: { seed, level, generator: GENERATOR_VERSION, rounds: [first] }, scorer: new Scorer(level), idx: 0, mode: p.guideMode,
    record: store.endlessBest(p.guideMode, run), isNewRecord: false, rolls, endless: { rng, flash: null, misses: 0, levelUp: 0, rank: -1, touch, run, start: p.level, seconds, lives } };
  beginRound('arcade', first, first.thresholdPct);
  setScreen('arcade');
}
function nextEndlessWave() {
  const m = S.match!, e = m.endless!, r = S.round!;
  m.scorer.level = m.spec.level; // each wave scores with the level it was played at
  const res = m.scorer.apply(m.idx, r.sim.finalErrorDeg);
  e.flash = { hit: res.hit, pct: res.pct, t: 0 };
  S.scene.ringFx(res.hit, store.prefs.reducedMotion);
  const b = r.setup.ball;
  if (b && !store.prefs.reducedMotion) S.scene.ballFx(res.hit, b.free ? { ...b, car: stateQuat(r.sim.state) } : b);
  if (!res.hit && runOver(++e.misses, e.lives)) return showSummary();
  m.idx++;
  const level = endlessLevel(m.idx, e.start);
  if (level !== m.spec.level) { m.spec.level = level; e.levelUp = 2.4; }
  const w = e.touch ? nextTouch(e.rng, m.spec.level, r.sim.state, m.idx, m.rolls, store.profile.tuning, { free: e.run === 'touchFree', seconds: e.seconds }) : nextWave(e.rng, m.spec.level, r.sim.state, m.idx, m.rolls, store.profile.tuning, e.seconds);
  m.spec.rounds = [w]; // only the live wave is kept
  beginRound('arcade', w, w.thresholdPct);
  S.round!.phase = 'active';
}

function beginRound(kind: 'arcade' | 'timed', setup: RoundSetup, thresholdPct: number) {
  S.round = { kind, setup, thresholdPct, sim: new RoundSim(setup, store.profile.tuning, true), phase: 'prep', t: 0, alpha: 0 };
  resetGuide();
  show('result', false);
  controller.flushEdges();
}

function finishRound() {
  const r = S.round!;
  r.phase = 'result'; r.t = 0;
  const err = r.sim.finalErrorDeg;
  if (r.kind === 'arcade') r.result = S.match!.scorer.apply(S.match!.idx, err); // applied once per round
  else { const pct = matchPercent(err); r.result = { round: 0, errorDeg: err, pct, hit: pct >= r.thresholdPct, points: 0, bonus: 0, streak: 0 }; }
  S.scene.ringFx(r.result!.hit, store.prefs.reducedMotion);
  controller.holdNav();
  renderResult();
}

function nextRound() {
  if (!S.match || !S.round || S.round.phase !== 'result' || S.round.t < 0.8) return;
  if (S.match.idx >= ROUNDS_PER_MATCH - 1) return showSummary();
  S.match.idx++;
  beginRound('arcade', S.match.spec.rounds[S.match.idx], S.match.spec.rounds[S.match.idx].thresholdPct);
}

function retryRound() {
  if (!S.round || S.round.phase !== 'result' || S.round.t < 0.8) return;
  const setup = S.round.setup, threshold = S.round.thresholdPct;
  if (S.round.kind === 'arcade') {
    if (!S.match?.scorer.undo(S.match.idx)) return;
    beginRound('arcade', setup, threshold);
  } else beginRound('timed', setup, threshold);
  renderHud();
}

function showSummary() {
  const m = S.match!;
  const sum = m.scorer.summary();
  const log = {
    date: new Date().toISOString(), seed: m.spec.seed, generator: GENERATOR_VERSION, simVersion: SIM_VERSION,
    level: m.spec.level, guideMode: m.mode, score: sum.score, bestStreak: sum.bestStreak, rounds: m.scorer.results.slice(-60), rolls: m.rolls, endless: !!m.endless, run: m.endless?.run, seconds: m.endless ? m.endless.seconds : m.spec.seconds,
  };
  const ranked = !m.endless || m.endless.lives > 0; // infinite tries never take a place on the board
  if (m.endless) { m.endless.rank = store.finishEndless(log, sum.rounds, ranked); m.isNewRecord = m.endless.rank === 0 && sum.score > 0; }
  else m.isNewRecord = store.finishSession(log);
  const board = m.endless ? store.endlessBoard(m.mode, m.endless.run) : [];
  S.round = null;
  setScreen('summary');
  renderSummary(m, sum, board, ranked);
}

function updateRound(dt: number) {
  const r = S.round!;
  const mode: GuideMode | 'off' = r.kind === 'arcade' ? S.match!.mode : S.prac.guideOn ? 'learn' : 'off';
  if (r.phase === 'prep') {
    r.t += dt;
    S.eff = processInput(S.raw, store.profile.tuning);
    if (r.t >= 1.1) { r.phase = 'active'; r.t = 0; }
  } else if (r.phase === 'active') {
    r.sim.tuning = store.profile.tuning;
    r.alpha = r.sim.advance(dt, () => S.raw);
    S.eff = r.sim.lastEff;
    if (controller.took('hint')) S.guide.hintUntil = r.sim.tick + 2 * TICK_RATE;
    if (S.match?.endless?.flash && (S.match.endless.flash.t += dt) > 1.1) S.match.endless.flash = null;
    if (S.match?.endless && S.match.endless.levelUp > 0) S.match.endless.levelUp -= dt;
    if (r.sim.done) { if (r.kind === 'arcade' && S.match?.endless) nextEndlessWave(); else finishRound(); }
    else updateGuide(r.sim.tick, r.sim.state, r.setup.target, r.sim.remainingTicks(), mode, r.thresholdPct);
  } else {
    r.t += dt;
    S.eff = processInput(S.raw, store.profile.tuning);
    S.guide.visible = false;
    if (r.kind === 'arcade' && store.prefs.autoAdvance && r.t > 2.6) nextRound();
  }
  updateHud();
  drawPad(mode === 'brief' && r.phase === 'active');
}

// ---------- ice rings ----------
function startRings() {
  S.round = null; S.match = null; S.review = null;
  S.rings.start();
  setScreen('rings');
  controller.flushEdges();
}

function showRingsSummary() {
  if (!S.rings.lastRun) return;
  setScreen('summary');
  const view = S.rings.summaryView(navHint());
  if (view) mount($('summary'), view);
  focusFirst($('summary'));
}

function updateRings(dt: number) {
  if (!S.rings.running) return;
  S.eff = processInput(S.raw, store.profile.tuning);
  if (S.rings.update(dt, S.eff, controller.pollRingsControls())) showRingsSummary();
}

// ---------- practice ----------
function startPractice() {
  S.round = null; S.match = null;
  S.prac.state = makeState(); S.prac.prev = makeState(); S.prac.acc = 0; S.prac.tick = 0; S.prac.demo = null; S.prac.boost = makeBoost(); S.prac.boosting = false;
  resetGuide();
  setScreen('practice');
  estimate();
}
function setTarget(pyr: [number, number, number]) {
  S.prac.pyr = pyr; S.prac.target = qFromPYR(...pyr);
  resetGuide(); S.prac.demo = null;
  estimate();
}

function startDemo() {
  const snap = makeState(stateQuat(S.prac.state), [S.prac.state[4], S.prac.state[5], S.prac.state[6]]);
  const o = { tuning: store.profile.tuning, rolls: guideRolls() };
  const ticks = Math.min(720, estimateTicksToReach(snap, S.prac.target, 3, o) + 90);
  S.prac.demo = { run: simulateGuided(snap, S.prac.target, ticks, { ...o, clocked: false, ...hintLimits(practicePct()) }), t: 0 };
}

function updatePractice(dt: number) {
  S.prac.acc += dt;
  const tuning = store.profile.tuning;
  S.eff = processInput(S.raw, tuning);
  while (S.prac.acc >= DT) {
    S.prac.prev.set(S.prac.state);
    S.prac.boosting = stepBoost(S.prac.boost, S.raw.boost, DT); // shown as a flame; as in Rocket League it does not turn the car
    stepRotation(S.prac.state, S.eff.pitch, S.eff.yaw, S.eff.roll, DT);
    S.prac.tick++; S.prac.acc -= DT;
    if (S.prac.cal && S.prac.cal.samples.length < TICK_RATE * 120) {
      S.prac.cal.samples.push({
        t: +(S.prac.tick * DT).toFixed(5), rawStick: [controller.diag.rawX, controller.diag.rawY], effStick: [S.eff.ex, S.eff.ey],
        rollLeft: S.raw.rollLeft, rollRight: S.raw.rollRight, airRoll: S.raw.airRoll, boost: S.prac.boosting, controls: [S.eff.pitch, S.eff.yaw, S.eff.roll],
        angVel: [S.prac.state[4], S.prac.state[5], S.prac.state[6]], quat: Array.from(S.prac.state.slice(0, 4)), errorDeg: angleBetweenDeg(stateQuat(S.prac.state), S.prac.target),
      });
    }
  }
  updateGuide(S.prac.tick, S.prac.state, S.prac.target, null, S.prac.guideOn ? 'learn' : 'off', practicePct());
  const d = S.prac.demo;
  let ended = false;
  if (d) {
    d.t += dt * TICK_RATE * S.prac.demoSpeed;
    if (d.t >= d.run.ticks + TICK_RATE * S.prac.demoSpeed) { S.prac.demo = null; ended = true; }
  }
  drawPractice(d, ended);
  drawPad(false);
}

function exportCalibration() {
  const c = S.prac.cal!;
  S.prac.cal = null;
  const data = { kind: 'axis-calibration', started: c.started, simVersion: SIM_VERSION, tickRate: TICK_RATE, device: controller.deviceName() || 'keyboard', profile: store.profile, samples: c.samples };
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
  a.download = `axis-calibration-${c.started.replace(/[:.]/g, '-')}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ---------- review ----------
function openReview() {
  const r = S.round!;
  // The correction uses the roll inputs the round was built for, not whatever device was touched last.
  const rolls = r.kind === 'arcade' && S.match ? S.match.rolls : guideRolls();
  const v = { rec: r.sim.rec, setup: r.setup, thresholdPct: r.thresholdPct, rolls, branchStart: 0 };
  S.review = { ...v, branch: branchFrom(v), t: 0, playing: false, speed: 0.5 };
  renderReview(S.review);
}

/** The guide's own run from `branchStart` to contact: the same core simulator, starting from the recorded orientation and angular velocity at that tick. */
function branchFrom(v: Pick<ReviewCtx, 'rec' | 'setup' | 'thresholdPct' | 'rolls' | 'branchStart'>): GuidedRun {
  const left = v.rec.length - v.branchStart;
  return simulateGuided(v.rec.stateAt(v.branchStart), v.setup.target, left, { tuning: v.rec.meta.tuning, rolls: v.rolls, clocked: true, ...hintLimits(v.thresholdPct) });
}
/** Start the correction from the tick on screen. */
function branchFromHere() {
  const v = S.review!;
  v.branchStart = Math.min(v.rec.length - 1, Math.floor(v.t));
  v.branch = branchFrom(v);
}
function closeReview() {
  S.review = null;
  show('review', false); show('hud', true); show('padpanel', true); show('result', true);
  focusFirst($('result'));
}
function branchQuat(v: ReviewCtx, tick: number): Quat {
  const i = Math.max(0, Math.min(v.branch.ticks, tick - v.branchStart)) * STATE_SIZE;
  const s = v.branch.states;
  return [s[i], s[i + 1], s[i + 2], s[i + 3]];
}
function reviewQuats(v: ReviewCtx): { a: Quat; b: Quat } {
  const t0 = Math.floor(v.t), f = v.t - t0, t1 = Math.min(v.rec.length, t0 + 1);
  const a = qSlerp(v.rec.quatAt(t0), v.rec.quatAt(t1), f);
  const b = v.t <= v.branchStart ? a : qSlerp(branchQuat(v, t0), branchQuat(v, t1), f);
  return { a, b };
}

function updateReview(dt: number) {
  const v = S.review!;
  const moved = v.playing;
  if (v.playing) {
    v.t += dt * TICK_RATE * v.speed;
    if (v.t >= v.rec.length) { v.t = v.rec.length; v.playing = false; }
  }
  drawReview(v, reviewQuats(v), moved);
}

// ---------- overlays ----------
function openOverlay(id: OverlayId) {
  if (id === 'rings') S.ringsLevelOpen = false;
  S.overlays.push(id);
  clearEnter(); // the re-render on close must not replay the entrance
  controller.clear(); // drop any held input while in a menu
  renderOverlay();
}
function closeOverlay() {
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
function pause(reason: Key | null = null) {
  if (S.overlays.length || S.review || (S.screen !== 'arcade' && S.screen !== 'practice' && S.screen !== 'rings')) return;
  S.pauseReason = reason;
  openOverlay('pause');
}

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
function stepReview(d: number) {
  const v = S.review!;
  v.playing = false; $('rv-play').textContent = t('rev.play');
  v.t = Math.max(0, Math.min(v.rec.length, Math.floor(v.t) + d));
  $<HTMLInputElement>('rv-time').value = String(v.t);
}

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
function uiRoot(): HTMLElement | null {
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
function stickLocked(): boolean {
  if (S.review || S.overlays.length) return false;
  if (S.round?.phase === 'result') return true;
  return S.screen === 'practice' && !S.round;
}

function nudge(el: HTMLElement, h: number): boolean {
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
function activate(el: HTMLElement) {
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
function groupKey(el: HTMLElement): HTMLElement {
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
function settingGroups(items: HTMLElement[]): HTMLElement[][] {
  const groups: HTMLElement[][] = [];
  let key: HTMLElement | null = null;
  for (const el of items) {
    const next = groupKey(el);
    if (next !== key) { groups.push([]); key = next; }
    groups[groups.length - 1].push(el);
  }
  return groups;
}
function groupFocus(group: HTMLElement[]): HTMLElement {
  return group.find((e) => e.classList.contains('sel') || e.getAttribute('aria-pressed') === 'true') ?? group[0];
}
function moveSettings(items: HTMLElement[], cur: HTMLElement | null, vert: number, horiz: number): HTMLElement | null {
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
function navigate() {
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
