import pkg from '../../package.json';
import { Scene3D, type View, type Tint, type CamId, type BallView, type ZoneState } from './scene.ts';
import { StickWidget } from './stick.ts';
import { controller, bindingLabel, keyLabel } from './controller.ts';
import { store, ACTIONS, GUIDE_POS, BALL_SKINS, type ActionId, type GuidePos, type RunKind, type BallSkin } from './store.ts';
import { t, fmt, fmtPct, setLang, getLang, type Key } from './i18n.ts';
import { CAR_KINDS, type CarKind } from './cars.ts';
import { NEUTRAL_RAW, isNeutral, processInput, type Effective, type RawInput } from '../core/input.ts';
import { DT, SIM_VERSION, STATE_SIZE, TICK_RATE, makeState, stepRotation, stateQuat, type RotState } from '../core/physics.ts';
import { makeBoost, stepBoost } from '../core/boost.ts';
import { angleBetweenDeg, qFromPYR, pyrFromQ, qRotate, qSlerp, DEG, type Quat, type Vec3 } from '../core/math.ts';
import { GUIDE_MODES, LEVELS, LEVEL_CONFIG, ROUNDS_PER_MATCH, Scorer, matchPercent, thresholdDeg, hintLimits, type GuideMode, type Level, type RoundResult } from '../core/scoring.ts';
import { GENERATOR_VERSION, POSE_LIBRARY, generateSession, nextWave, ghostPosition, REACTION_SEC, type SessionSpec } from '../core/rounds.ts';
import { Rng } from '../core/rng.ts';
import { ENDLESS_LIVES_OPTIONS, RECENT_WINDOW, endlessLevel, rateInfinite, runOver, type InfiniteRating } from '../core/endless.ts';
import { nextTouch, TOUCH_PARTS, TOUCH_SECONDS } from '../core/touch.ts';
import { RoundSim, poseErrorDeg, type Recording, type RoundSetup } from '../core/roundsim.ts';
import { recommend, simulateGuided, estimateTicksToReach, actionToRaw, sameAction, NEUTRAL_ACTION, type GuideAction, type GuidePhase, type GuidePlan, type GuidedRun, type RollSet } from '../core/guide.ts';
import { RingsSim, formatRingsTime, type RingsMapId, type RingsMode } from '../core/rings/index.ts';
import { RingsWorld } from './rings/rings-scene.ts';
import { renderRingsHudHtml, renderRingsSetupHtml, renderRingsSummaryHtml, resetReasonText, updateRingsHud, type RingsBannerState } from './rings/rings-ui.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const show = (id: string, v: boolean) => { $(id).hidden = !v; };

type Screen = 'loading' | 'menu' | 'arcade' | 'summary' | 'practice' | 'rings';
type OverlayId = 'pause' | 'settings' | 'cars' | 'credits' | 'touch' | 'rings';
/** Settings are grouped the way Rocket League does it: how the game plays, how it is controlled, how it looks. */
const SETTINGS_TABS = ['gameplay', 'controls', 'interface'] as const;
type SettingsTab = (typeof SETTINGS_TABS)[number];
interface RoundCtx {
  kind: 'arcade' | 'timed';
  setup: RoundSetup; thresholdPct: number;
  sim: RoundSim; phase: 'prep' | 'active' | 'result'; t: number; alpha: number;
  result?: RoundResult;
}
interface ReviewCtx {
  rec: Recording; setup: RoundSetup; thresholdPct: number; rolls: RollSet;
  branchStart: number; branch: GuidedRun; t: number; playing: boolean; speed: number;
}

let scene: Scene3D;
let ringsWorld: RingsWorld;
let ringsCtx: { sim: RingsSim; alpha: number; banner: RingsBannerState | null; bannerT: number; lastRun: { mapId: RingsMapId; elapsedSec: number; deaths: number; ringsPassed: number; mode: RingsMode; ranked: boolean; isNewBest: boolean } | null } | null = null;
let screen: Screen = 'loading';
const overlays: OverlayId[] = [];
let settingsTab: SettingsTab = 'gameplay';
let pauseReason: Key | null = null;
let awaitNeutral = false;
let raw: RawInput = { ...NEUTRAL_RAW };
let eff: Effective = { pitch: 0, yaw: 0, roll: 0, ex: 0, ey: 0 };
let round: RoundCtx | null = null;
let review: ReviewCtx | null = null;
let match: { spec: SessionSpec; scorer: Scorer; idx: number; mode: GuideMode; record: number; isNewRecord: boolean; rolls: RollSet; endless?: { rng: Rng; flash: { hit: boolean; pct: number; t: number } | null; misses: number; levelUp: number; rank: number; touch: boolean; run: RunKind; start: Level; seconds: number; lives: number; rating: InfiniteRating } } | null = null;
let spin = 0;
let padStick: StickWidget, diagStick: StickWidget | null = null;

const IDENT: Quat = [0, 0, 0, 1];
const prac = {
  state: makeState(), prev: makeState(), acc: 0, tick: 0,
  pyr: [...POSE_LIBRARY[0].pyr] as [number, number, number], target: qFromPYR(...POSE_LIBRARY[0].pyr),
  guideOn: true, side: false, demoSpeed: 0.5, estTicks: 0, collapsed: false,
  boost: makeBoost(), boosting: false,
  demo: null as null | { run: GuidedRun; t: number },
  cal: null as null | { samples: unknown[]; started: string },
};
const showcase = { state: makeState(), target: qFromPYR(30, 20, 40), tick: 0, act: NEUTRAL_ACTION as GuideAction, until: 0, settled: 0, seed: 1 };

const guide = {
  shown: null as GuideAction | null, phase: 'rotate' as GuidePhase, lastSwitch: -999, next: 0,
  visible: false, hintUntil: -1, bestErr: 999, lastImprove: 0, ms: 0, plan: null as GuidePlan | null,
};
function resetGuide() { Object.assign(guide, { shown: null, phase: 'rotate', lastSwitch: -999, next: 0, visible: false, hintUntil: -1, bestErr: 999, lastImprove: 0, plan: null }); }

/** Roll inputs the guide may suggest: the ones the player says they use, if the device in use has them bound. */
function guideRolls(): RollSet {
  const b = controller.boundRolls(), u = store.prefs.rolls;
  return { left: b.left && u.left, right: b.right && u.right, mod: b.mod && u.mod };
}
/** The ticked air rolls changed: drop hints made with the old ones, and the rounds still to come in a match. */
function applyRolls() {
  resetGuide(); prac.demo = null;
  const demoBtn = document.getElementById('p-demo');
  if (demoBtn) demoBtn.textContent = t('prac.demo');
  if (!match) return;
  match.rolls = guideRolls();
  const { spec, idx } = match;
  if (!match.endless) spec.rounds = [...spec.rounds.slice(0, idx + 1), ...generateSession(spec.seed, spec.level, ROUNDS_PER_MATCH, match.rolls, spec.seconds).rounds.slice(idx + 1)];
}
/** Free practice uses the safe zone of the chosen difficulty. */
const practicePct = () => LEVEL_CONFIG[store.prefs.level].thresholdPct;
/** Which board the ball-touch run goes on with the current settings. */
const touchKind = (): RunKind => (store.prefs.touchGhost ? 'touch' : 'touchFree');

function updateGuide(tick: number, state: RotState, target: Quat, remaining: number | null, mode: GuideMode | 'off', thresholdPct: number) {
  const err = angleBetweenDeg(stateQuat(state), target);
  if (err < guide.bestErr - 1) { guide.bestErr = err; guide.lastImprove = tick; }
  if (tick >= guide.next) {
    const t0 = performance.now();
    const r = recommend(state, target, { tuning: store.profile.tuning, rolls: guideRolls(), ...hintLimits(thresholdPct), remainingTicks: remaining, prev: guide.shown, plan: guide.plan });
    guide.plan = r.plan;
    guide.ms = guide.ms * 0.9 + (performance.now() - t0) * 0.1; // measured apart from rendering
    guide.next = tick + 12; // about 10 times per second
    const urgent = remaining !== null && remaining < 36;
    const changed = !guide.shown || !sameAction(r.action, guide.shown);
    // keep an instruction on screen for at least 150 ms unless time is nearly up
    if (!changed || tick - guide.lastSwitch >= 18 || urgent || r.phase === 'hold') {
      if (changed) guide.lastSwitch = tick;
      guide.shown = r.action; guide.phase = r.phase;
    }
  }
  guide.visible = mode === 'learn' || (mode === 'brief' && (tick < guide.hintUntil || tick - guide.lastImprove > store.prefs.briefDelaySec * TICK_RATE));
}

// ---------- pad panel ----------
const ARROWS = ['→', '↗', '↑', '↖', '←', '↙', '↓', '↘'];
function instruction(a: GuideAction, phase: GuidePhase, holdingRoll: boolean): string {
  if (phase === 'hold') return `${t('guide.center')} · ${t('guide.release')}`;
  const mag = Math.hypot(a.sx, a.sy);
  const parts: string[] = [];
  if (mag < 0.05) parts.push(t('guide.center'));
  else parts.push(`${t('guide.push')} ${ARROWS[(Math.round(Math.atan2(a.sy, a.sx) / (Math.PI / 4)) + 8) % 8]}${mag < 0.75 ? ' ½' : ''}`);
  if (a.roll === 'left') parts.push(t('act.rollLeft'));
  else if (a.roll === 'right') parts.push(t('act.rollRight'));
  else if (a.roll === 'mod') parts.push(t('act.airRoll'));
  else if (holdingRoll) parts.push(t('guide.release'));
  return parts.join(' + ');
}
/** One chip per roll input in `rolls`: the ones unticked in Settings are left out. */
function chipsHtml(on: { l: boolean; m: boolean; r: boolean }, rec: GuideAction | null, rolls: RollSet, labels = true) {
  const chip = (a: ActionId, isOn: boolean, isRec: boolean) => {
    const k = labels ? controller.actionLabel(a) : null;
    return `<span class="chip${isOn ? ' on' : ''}${isRec ? ' rec' : ''}">${t(`act.${a}` as Key)}${k ? `<span class="kbd">${k}</span>` : ''}</span>`;
  };
  return (rolls.left ? chip('rollLeft', on.l, rec?.roll === 'left') : '') + (rolls.mod ? chip('airRoll', on.m, rec?.roll === 'mod') : '') + (rolls.right ? chip('rollRight', on.r, rec?.roll === 'right') : '');
}
let padKey = '';
/** The stylesheet moves the guide, and whatever it would cover, from this attribute. */
function placeGuide() { document.documentElement.dataset.guide = store.prefs.guidePos; }
function renderPadPanel() {
  $('padpanel').innerHTML = `<div class="pad"><canvas id="stick" width="150" height="150"></canvas><div class="info">
    <div class="phase" id="g-phase"></div><div class="text" id="g-text"></div><div class="chips" id="g-chips"></div>
    <div class="legend"><span class="you"><i></i>${t('guide.you')}</span><span class="sug"><i></i>${t('guide.suggested')}</span>
    <button class="link" data-act="hint" id="g-hint" hidden>${t('hud.hint')}</button></div></div></div>`;
  padStick = new StickWidget($<HTMLCanvasElement>('stick'));
  padKey = '';
}
function drawPad(hintButton: boolean) {
  const rec = guide.visible ? guide.shown : null;
  padStick.draw({ x: eff.ex, y: eff.ey }, rec ? { x: rec.sx, y: rec.sy } : null, { center: true });
  const on = { l: raw.rollLeft > 0.05, m: raw.airRoll, r: raw.rollRight > 0.05 };
  const rolls = guideRolls();
  const text = rec ? instruction(rec, guide.phase, on.l || on.m || on.r) : '';
  const key = `${text}|${rec ? guide.phase : ''}|${on.l}${on.m}${on.r}|${rec?.roll}|${rolls.left}${rolls.mod}${rolls.right}|${controller.lastDevice}|${hintButton}`;
  if (key === padKey) return;
  padKey = key;
  $('g-phase').textContent = rec ? t(`guide.${guide.phase}` as Key) : '';
  $('g-text').textContent = text;
  $('g-chips').innerHTML = chipsHtml(on, rec, rolls);
  $('g-hint').hidden = !hintButton;
}

// ---------- screens ----------
function setScreen(s: Screen) {
  const prev = screen;
  screen = s;
  controller.holdNav();
  show('loading', s === 'loading'); show('menu', s === 'menu'); show('summary', s === 'summary');
  show('hud', s === 'arcade' || s === 'rings' || (s === 'practice' && !!round));
  show('practice', s === 'practice' && !round);
  show('padpanel', s === 'arcade' || s === 'practice');
  show('result', false);
  const inRings = s === 'rings';
  if (ringsWorld) ringsWorld.setActive(inRings);
  if (scene) scene.setTheme(inRings && ringsCtx ? RingsWorld.themeFor(ringsCtx.sim.mapId) : null);
  if (s === 'menu') renderMenu();
  if (s === 'practice') renderPractice();
  if (s === 'arcade' || s === 'practice') { renderPadPanel(); renderHud(); }
  if (s === 'rings' && ringsCtx) { $('hud').innerHTML = renderRingsHudHtml(ringsCtx.sim.mapId, ringsCtx.sim.mode, store.prefs.ringsCamera); updateRingsHud(ringsCtx.sim, store.prefs.ringsCamera, ringsCtx.banner); }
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
  if (intro) scene.flyTo('menu', true);
  clearEnter();
  for (const id of ENTER_SECTIONS[s]) $(id).classList.add('enter', ...(intro ? ['intro'] : []));
  enterTimer = window.setTimeout(clearEnter, intro ? 1800 : 900);
}
function clearEnter() {
  clearTimeout(enterTimer);
  for (const id of ['menu', 'summary', 'hud', 'padpanel', 'practice']) $(id).classList.remove('enter', 'intro');
}

const touchOnly = () => typeof matchMedia !== 'undefined' && matchMedia('(hover: none) and (pointer: coarse)').matches;
function deviceLine(): string {
  const k = controller.deviceKind();
  document.documentElement.classList.toggle('nopad', !k);
  return k ? t(`dev.${k}` as Key) : t(touchOnly() ? 'dev.touchNone' : 'dev.none');
}

function renderMenu() {
  const p = store.prefs;
  $('menu').innerHTML = `<div class="menu-col">
    <div><h1 class="logo">${t('app.title')}</h1><p class="sub">${t('app.subtitle')}</p></div>
    <p>${t('menu.hint')}</p>
    <nav>
      <button class="btn primary" data-act="start" data-focus>${t('menu.start')}<span class="val">${t(`level.${p.level}` as Key)} · ${t(`mode.${p.guideMode}` as Key)}${p.timerSec ? ` · ${fmt(p.timerSec, 1)} s` : ''}</span></button>
      <button class="btn" data-act="endless">${t('menu.endless')}<span class="val">${recordTag('endless')}</span></button>
      <button class="btn" data-act="touch">${t('menu.touch')}<span class="val">${recordTag(touchKind())}</span></button>
      <button class="btn menu-rings-btn" data-act="rings"><span class="badge-new">${t('menu.new')}</span>${t('menu.rings')}<span class="val">${t(`rings.map.${p.ringsMap}` as Key)} · ${store.ringsBest(p.ringsMode, p.ringsMap) ? formatRingsTime(store.ringsBest(p.ringsMode, p.ringsMap)!.timeSec) : t(`rings.mode.${p.ringsMode}` as Key)}</span></button>
      <button class="btn" data-act="practice">${t('menu.practice')}</button>
      <button class="btn" data-act="cars">${t('menu.car')}<span class="val">${t(`car.${p.car}` as Key)}</span></button>
      <button class="btn" data-act="settings">${t('menu.settings')}</button>
    </nav>
    <div class="meta"><span>${t('menu.record')} · ${t(`level.${p.level}` as Key)} · ${t(`mode.${p.guideMode}` as Key)}: <b class="num">${store.getRecord(p.level, p.guideMode)}</b></span>
    <span id="menu-device">${deviceLine()}</span><span class="dim navhint">${navHint()}</span></div>
  </div>
  <aside class="corner"><strong>${t('credits.by')}</strong><span class="dim num">v${pkg.version}</span><button class="link" data-act="credits">${t('credits.sources')}</button></aside>`;
  focusFirst($('menu'));
}

/** Next to a run button: the top score to beat, or, with infinite tries, that the run is judged on accuracy instead. */
const recordTag = (run: RunKind) => (store.prefs.endlessLives > 0 ? `${t('menu.record')} ${store.endlessBest(store.prefs.guideMode, run)}` : `${t('lives.inf')} · ${t('menu.accuracy')}`);
/** True while an infinite run is being played: it is rated on accuracy, never on score or record. */
const infiniteRun = () => !!match?.endless && match.endless.lives === 0;

function renderHud() {
  const arcade = round?.kind === 'arcade';
  $('hud').innerHTML = `<div class="hud-top">
    ${arcade ? `<div class="stat"><label>${t('hud.round')}</label><b id="h-round"></b></div>
    ${infiniteRun() ? `<div class="stat"><label>${t('hud.accuracy')}</label><b id="h-acc"></b></div>` : `<div class="stat"><label>${t('hud.score')}</label><b id="h-score"></b></div>`}
    <div class="stat"><label>${t('hud.streak')}</label><b id="h-streak"></b></div>
    ${infiniteRun() ? `<div class="stat"><label>${t('hud.recent', RECENT_WINDOW)}</label><b id="h-recent"></b></div>` : `<div class="stat"><label>${t('hud.record')}</label><b id="h-record"></b></div>`}
    ${match?.endless ? `<div class="stat"><label>${t('hud.level')}</label><b id="h-level"></b></div>
    <div class="stat"><label>${t('hud.lives')}</label><b id="h-lives" class="lives"></b></div>` : ''}
    ${match?.endless?.touch ? `<div class="stat"><label>${t('hud.touch')}</label><b id="h-touch" class="touch"></b></div>` : ''}` : ''}
    <div class="clock" id="h-clockbox"><div class="stat"><label>${t('hud.contact')}</label></div><b id="h-clock" class="num"></b><div class="bar"><i id="h-bar"></i></div></div>
    <div class="stat" id="h-matchbox"><label>${t('hud.match')}</label><b id="h-match"></b></div>
    <div class="stat boost" id="h-boostbox"><label>${t('hud.boost')}</label><b id="h-boost">○</b></div>
    <button class="btn small" data-act="pause">${t('hud.pause')}</button>
  </div><div class="banner" id="h-banner"></div><div class="balltag" id="h-balltag" hidden></div>`;
}

function updateHud() {
  if (!round) return;
  const set = (id: string, v: string) => { const e = document.getElementById(id); if (e && e.textContent !== v) e.textContent = v; };
  if (match && round.kind === 'arcade') {
    set('h-round', match.endless ? String(match.idx + 1) : `${match.idx + 1}/${ROUNDS_PER_MATCH}`); set('h-streak', String(match.scorer.streak));
    if (infiniteRun()) { // rates, not totals: a run that never ends on its own has no score or record worth reading
      const r = match.endless!.rating;
      set('h-acc', r.poses ? `${fmtPct(r.accuracy, 0)}%` : '–'); set('h-recent', r.poses ? `${fmtPct(r.recent, 0)}%` : '–');
    } else { set('h-score', String(match.scorer.score)); set('h-record', String(Math.max(match.record, match.endless ? match.scorer.score : 0))); } // a plain match keeps the stored record on screen
    if (match.endless) {
      const lives = match.endless.lives, left = Math.max(0, lives - match.endless.misses);
      set('h-level', t(`level.${match.spec.level}` as Key)); set('h-lives', lives > 0 ? '●'.repeat(left) + '○'.repeat(lives - left) : '∞');
      if (round.setup.ball) set('h-touch', t(`touch.${round.setup.ball.part}` as Key));
    }
  }
  const rem = Math.max(0, round.sim.remainingTicks() - (round.phase === 'active' ? round.alpha : 0)) / TICK_RATE;
  set('h-clock', fmt(rem, 2));
  $('h-bar').style.width = `${(100 * rem * TICK_RATE) / round.setup.durationTicks}%`;
  $('h-clockbox').classList.toggle('urgent', rem < 1 && round.phase === 'active');
  const bb = document.getElementById('h-boostbox');
  if (bb) { const on = round.phase === 'active' && round.sim.boosting; set('h-boost', on ? '●' : '○'); bb.classList.toggle('on', on); }
  const mode = round.kind === 'arcade' ? match!.mode : 'learn';
  const live = mode !== 'eval' || round.phase === 'result';
  $('h-matchbox').style.visibility = live ? 'visible' : 'hidden';
  if (live) set('h-match', `${fmtPct(matchPercent(round.phase === 'result' ? round.sim.finalErrorDeg : round.sim.errorDeg()), 1)}%`);
  const fl = match?.endless?.flash ?? null;
  const up = (match?.endless?.levelUp ?? 0) > 0;
  const banner = round.phase === 'prep'
    ? `${round.kind === 'arcade' ? `${t('hud.round')} ${match!.idx + 1}` : t('prac.timed')}<small>${t('hud.ready')}</small>`
    : awaitNeutral && round.phase === 'active' ? `<small>${t('pause.neutral')}</small>`
    : `${fl ? `<span class="wave ${fl.hit ? 'hit' : 'miss'}">${fl.hit ? '✓' : '✕'} ${fmtPct(fl.pct, 0)}%</span>` : ''}${up ? `<small class="up">${t('hud.levelUp')} · ${t(`level.${match!.spec.level}` as Key)}</small>` : ''}`;
  const b = $('h-banner');
  b.classList.toggle('side', !!round.setup.ball); // out of the way of the label on the ball
  if (b.innerHTML !== banner) b.innerHTML = banner;
}

// ---------- arcade ----------
function startMatch(seed?: number, seconds = store.prefs.timerSec) {
  const p = store.prefs;
  const s = seed ?? (Math.floor(Math.random() * 0xffffffff) >>> 0);
  match = { spec: generateSession(s, p.level, ROUNDS_PER_MATCH, guideRolls(), seconds), scorer: new Scorer(p.level), idx: 0, mode: p.guideMode, record: store.getRecord(p.level, p.guideMode), isNewRecord: false, rolls: guideRolls() };
  beginRound('arcade', match.spec.rounds[0], match.spec.rounds[0].thresholdPct);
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
  scene.clearBallFx();
  match = { spec: { seed, level, generator: GENERATOR_VERSION, rounds: [first] }, scorer: new Scorer(level), idx: 0, mode: p.guideMode,
    record: store.endlessBest(p.guideMode, run), isNewRecord: false, rolls, endless: { rng, flash: null, misses: 0, levelUp: 0, rank: -1, touch, run, start: p.level, seconds, lives, rating: rateInfinite([], p.level) } };
  beginRound('arcade', first, first.thresholdPct);
  setScreen('arcade');
}
function nextEndlessWave() {
  const m = match!, e = m.endless!, r = round!;
  m.scorer.level = m.spec.level; // each wave scores with the level it was played at
  const res = m.scorer.apply(m.idx, r.sim.finalErrorDeg);
  if (e.lives === 0) e.rating = rateInfinite(m.scorer.results, e.start);
  e.flash = { hit: res.hit, pct: res.pct, t: 0 };
  scene.ringFx(res.hit, store.prefs.reducedMotion);
  const b = r.setup.ball;
  if (b && !store.prefs.reducedMotion) scene.ballFx(res.hit, b.free ? { ...b, car: stateQuat(r.sim.state) } : b);
  if (!res.hit && runOver(++e.misses, e.lives)) return showSummary();
  m.idx++;
  const level = endlessLevel(m.idx, e.start);
  if (level !== m.spec.level) { m.spec.level = level; e.levelUp = 2.4; }
  const w = e.touch ? nextTouch(e.rng, m.spec.level, r.sim.state, m.idx, m.rolls, store.profile.tuning, { free: e.run === 'touchFree', seconds: e.seconds }) : nextWave(e.rng, m.spec.level, r.sim.state, m.idx, m.rolls, store.profile.tuning, e.seconds);
  m.spec.rounds = [w]; // only the live wave is kept
  beginRound('arcade', w, w.thresholdPct);
  round!.phase = 'active';
}

function beginRound(kind: 'arcade' | 'timed', setup: RoundSetup, thresholdPct: number) {
  round = { kind, setup, thresholdPct, sim: new RoundSim(setup, store.profile.tuning, true), phase: 'prep', t: 0, alpha: 0 };
  resetGuide();
  show('result', false);
  controller.flushEdges();
}

function finishRound() {
  const r = round!;
  r.phase = 'result'; r.t = 0;
  const err = r.sim.finalErrorDeg;
  if (r.kind === 'arcade') r.result = match!.scorer.apply(match!.idx, err); // applied once per round
  else { const pct = matchPercent(err); r.result = { round: 0, errorDeg: err, pct, hit: pct >= r.thresholdPct, points: 0, bonus: 0, streak: 0 }; }
  scene.ringFx(r.result!.hit, store.prefs.reducedMotion);
  controller.holdNav();
  renderResult();
}

function renderResult() {
  const r = round!, res = r.result!;
  const qp = stateQuat(r.sim.state), qt = r.setup.target;
  const vecAngle = (v: Vec3) => { const a = qRotate(qp, v), b = qRotate(qt, v); return Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))) * DEG; };
  const last = r.kind === 'arcade' && match!.idx >= ROUNDS_PER_MATCH - 1;
  $('result').innerHTML = `<div class="card${res.hit ? ' hit' : ''}" role="status">
    <div class="verdict">${t(res.hit ? 'res.hit' : 'res.miss')}</div>
    <div class="bigpct">${fmtPct(res.pct, 2)}%</div>
    <div class="kv"><span>${t('hud.error')}</span><b>${fmt(res.errorDeg, 2)}°</b></div>
    <div class="kv"><span>${t('res.threshold')}</span><b>${r.thresholdPct}% (${fmt(thresholdDeg(r.thresholdPct), 1)}°)</b></div>
    <div class="kv"><span>${t('res.nose')}</span><b>${fmt(vecAngle([0, 0, 1]), 1)}°</b></div>
    <div class="kv"><span>${t('res.roof')}</span><b>${fmt(vecAngle([0, 1, 0]), 1)}°</b></div>
    ${r.kind === 'arcade' ? `<div class="kv"><span>${t('res.points')}</span><b>+${res.points}${res.bonus ? ` +${res.bonus} ${t('res.bonus')}` : ''}</b></div>` : ''}
    <div class="thumbs"><figure><div class="vp" id="th-you"></div><figcaption>${t('res.you')}</figcaption></figure>
      <figure><div class="vp" id="th-target"></div><figcaption>${t('res.target')}</figcaption></figure></div>
    <div class="stack">
      ${r.kind === 'arcade'
        ? `<button class="btn primary" data-act="next" data-focus>${t(last ? 'res.finish' : 'res.next')}</button>`
        : `<button class="btn primary" data-act="retry" data-focus>${t('res.retry')}</button>`}
      <button class="btn" data-act="review">${t('res.review')}</button>
      ${r.kind === 'arcade' ? `<button class="btn" data-act="retry">${t('res.retry')}</button>` : ''}
      ${r.kind === 'timed' ? `<button class="btn" data-act="timed-exit" data-back>${t('common.back')}</button>` : ''}
    </div>
    <p class="msg navhint">${t('res.switch', ...menuGlyphs())}</p></div>`;
  show('result', true);
  focusFirst($('result'));
}

function nextRound() {
  if (!match || !round || round.phase !== 'result' || round.t < 0.8) return;
  if (match.idx >= ROUNDS_PER_MATCH - 1) return showSummary();
  match.idx++;
  beginRound('arcade', match.spec.rounds[match.idx], match.spec.rounds[match.idx].thresholdPct);
}

function retryRound() {
  if (!round || round.phase !== 'result' || round.t < 0.8) return;
  const setup = round.setup, threshold = round.thresholdPct;
  if (round.kind === 'arcade') {
    if (!match?.scorer.undo(match.idx)) return;
    beginRound('arcade', setup, threshold);
  } else beginRound('timed', setup, threshold);
  renderHud();
}

function showSummary() {
  const m = match!;
  const sum = m.scorer.summary();
  const log = {
    date: new Date().toISOString(), seed: m.spec.seed, generator: GENERATOR_VERSION, simVersion: SIM_VERSION,
    level: m.spec.level, guideMode: m.mode, score: sum.score, bestStreak: sum.bestStreak, rounds: m.scorer.results.slice(-60), rolls: m.rolls, endless: !!m.endless, run: m.endless?.run, seconds: m.endless ? m.endless.seconds : m.spec.seconds, lives: m.endless?.lives, hits: sum.hits, poses: sum.rounds,
  };
  const inf = !!m.endless && m.endless.lives === 0;
  const ranked = !inf; // infinite tries never take a place on the board: the run is rated on accuracy instead
  const rating = inf ? rateInfinite(m.scorer.results, m.endless!.start) : null;
  if (m.endless) { m.endless.rank = store.finishEndless(log, sum.rounds, ranked); m.isNewRecord = m.endless.rank === 0 && sum.score > 0; }
  else m.isNewRecord = store.finishSession(log);
  const board = m.endless ? store.endlessBoard(m.mode, m.endless.run) : [];
  const day = (iso: string) => new Date(iso).toLocaleDateString(getLang(), { day: 'numeric', month: 'short' });
  round = null;
  setScreen('summary');
  const tile = (label: string, v: string, cls = '') => `<div class="tile ${cls}"><label>${label}</label><b>${v}</b></div>`;
  $('summary').innerHTML = `<div class="card wide">
    <header><h2>${t(m.endless?.touch ? 'sum.touch' : m.endless ? 'sum.endless' : 'sum.title')}</h2><span class="dim">${t(`level.${m.spec.level}` as Key)} · ${t(`mode.${m.mode}` as Key)}${m.endless?.touch ? ` · ${t(m.endless.run === 'touch' ? 'touch.ghost.on' : 'touch.ghost.off')}` : ''}${(m.endless ? m.endless.seconds : m.spec.seconds) ? ` · ${fmt((m.endless ? m.endless.seconds : m.spec.seconds)!, 1)} s` : ''}${ranked ? '' : ` · ${t('lives.inf')}`}</span></header>
    <div class="tiles">
      ${tile(t('sum.hits'), `${sum.hits}/${sum.rounds}`)}${tile(t('sum.avg'), `${fmt(sum.avgPct, 2)}%`)}${tile(t('sum.median'), `${fmt(sum.medianErrDeg, 1)}°`)}
      ${tile(t('sum.best'), String(sum.bestStreak))}
      ${rating
        ? `${tile(t('sum.accuracy'), rating.poses ? `${fmtPct(rating.accuracy, 1)}%` : '–', 'new')}${tile(t('sum.recent', RECENT_WINDOW), rating.poses ? `${fmtPct(rating.recent, 1)}%` : '–')}`
        : tile(t('sum.score'), String(sum.score))}
      ${rating ? '' : m.endless
        ? tile(t('sum.reached'), t(`level.${m.spec.level}` as Key))
        : tile(m.isNewRecord ? t('sum.newRecord') : t('sum.record'), String(store.getRecord(m.spec.level, m.mode)), m.isNewRecord ? 'new' : '')}
    </div>
    ${rating ? `<h3>${t('sum.byLevel')}</h3>
    ${rating.byLevel.length === 0 ? `<p class="msg">${t('sum.noPoses')}</p>` : `<table class="board"><thead><tr><th>${t('sum.level')}</th><th>${t('sum.poses')}</th><th>${t('sum.hits')}</th><th>${t('sum.accuracy')}</th></tr></thead>
    <tbody>${rating.byLevel.map((l) => `<tr><td>${t(`level.${l.level}` as Key)}</td><td>${l.poses}</td><td>${l.hits}</td><td>${fmtPct(l.accuracy, 1)}%</td></tr>`).join('')}</tbody></table>`}
    <p class="msg">${t('sum.infNote')}</p>` : m.endless ? `<h3>${t('sum.board')}${m.isNewRecord ? ` <span class="tag">${t('sum.newRecord')}</span>` : ''}</h3>
    ${board.length === 0 ? `<p class="msg">${t('sum.emptyBoard')}</p>` : `<table class="board"><thead><tr><th>#</th><th>${t('sum.score')}</th><th>${t('sum.poses')}</th><th>${t('sum.reached')}</th><th>${t('sum.best')}</th><th>${t('sum.date')}</th></tr></thead>
    <tbody>${board.map((b, i) => `<tr class="${i === m.endless!.rank ? 'me' : ''}"><td>${i + 1}</td><td>${b.score}</td><td>${b.waves}</td><td>${t(`level.${b.level}` as Key)}</td><td>${b.bestStreak}</td><td>${i === m.endless!.rank ? t('sum.thisRun') : day(b.date)}</td></tr>`).join('')}</tbody></table>`}
    ${m.endless.rank < 0 && sum.score > 0 ? `<p class="msg">${t('sum.offBoard')}</p>` : ''}` : ''}
    <div class="rounds">${m.scorer.results.slice(-40).map((r) => `<div class="${r.hit ? 'hit' : ''}" title="${fmt(r.errorDeg, 1)}°">${r.hit ? '✓' : '✕'}<br>${fmtPct(r.pct, 0)}</div>`).join('')}</div>
    <p class="msg">${t('sum.seed')} <span class="num">${m.spec.seed}</span> · ${GENERATOR_VERSION} · ${SIM_VERSION}</p>
    <div class="row">
      <button class="btn primary" data-act="again" data-focus>${t('sum.again')}</button>
      ${m.endless ? '' : `<button class="btn" data-act="repeat">${t('sum.repeat')}</button>`}
      <button class="btn" data-act="menu" data-back>${t('sum.menu')}</button>
    </div>
    <p class="msg navhint">${navHint()}</p></div>`;
  focusFirst($('summary'));
}

function updateRound(dt: number) {
  const r = round!;
  const mode: GuideMode | 'off' = r.kind === 'arcade' ? match!.mode : prac.guideOn ? 'learn' : 'off';
  if (r.phase === 'prep') {
    r.t += dt;
    eff = processInput(raw, store.profile.tuning);
    if (r.t >= 1.1) { r.phase = 'active'; r.t = 0; }
  } else if (r.phase === 'active') {
    r.sim.tuning = store.profile.tuning;
    r.alpha = r.sim.advance(dt, () => raw);
    eff = r.sim.lastEff;
    if (controller.took('hint')) guide.hintUntil = r.sim.tick + 2 * TICK_RATE;
    if (match?.endless?.flash && (match.endless.flash.t += dt) > 1.1) match.endless.flash = null;
    if (match?.endless && match.endless.levelUp > 0) match.endless.levelUp -= dt;
    if (r.sim.done) { if (r.kind === 'arcade' && match?.endless) nextEndlessWave(); else finishRound(); }
    else updateGuide(r.sim.tick, r.sim.state, r.setup.target, r.sim.remainingTicks(), mode, r.thresholdPct);
  } else {
    r.t += dt;
    eff = processInput(raw, store.profile.tuning);
    guide.visible = false;
    if (r.kind === 'arcade' && store.prefs.autoAdvance && r.t > 2.6) nextRound();
  }
  updateHud();
  drawPad(mode === 'brief' && r.phase === 'active');
}

// ---------- ice rings ----------
function startRings() {
  const p = store.prefs;
  round = null; match = null; review = null;
  const sim = new RingsSim({ mapId: p.ringsMap, mode: p.ringsMode, startLevel: p.ringsStartLevel });
  ringsCtx = { sim, alpha: 0, banner: null, bannerT: 0, lastRun: null };
  setScreen('rings');
  controller.flushEdges();
}

function showRingsSummary() {
  if (!ringsCtx?.lastRun) return;
  const r = ringsCtx.lastRun;
  setScreen('summary');
  $('summary').innerHTML = renderRingsSummaryHtml({
    ...r,
    best: store.ringsBest(r.mode, r.mapId),
    navHint: navHint(),
  });
  focusFirst($('summary'));
}

function updateRings(dt: number) {
  const ctx = ringsCtx;
  if (!ctx) return;
  if (controller.took('ringsCam')) {
    store.prefs.ringsCamera = store.prefs.ringsCamera === 'chase' ? 'beacon' : 'chase';
    store.savePrefs();
  }
  if (controller.took('ringsReset')) {
    ctx.sim.triggerReset('manual');
  }
  eff = processInput(raw, store.profile.tuning);
  const rc = controller.pollRingsControls();
  const dodgeDeadzone = store.profile.dodgeDeadzone;
  ctx.alpha = ctx.sim.advance(dt, () => ({
    pitch: eff.pitch,
    yaw: eff.yaw,
    roll: eff.roll,
    steer: eff.ex,
    stickY: eff.ey,
    gas: rc.gas,
    brake: rc.brake,
    jump: rc.jump,
    boost: rc.boost,
    dodgeDeadzone,
  }));

  if (ctx.banner) {
    ctx.bannerT -= dt;
    if (ctx.bannerT <= 0) ctx.banner = null;
  }

  for (const ev of ctx.sim.drainEvents()) {
    if (ev.type === 'level_clear') {
      const lang = getLang();
      ctx.banner = { text: ev.title[lang], sub: t('rings.levelClear', ev.completedLevel), kind: 'pass' };
      ctx.bannerT = 2.4;
    } else if (ev.type === 'reset') {
      const dropped = ctx.sim.mode !== 'normal' && ev.nextLevel < ctx.sim.level + 1 && ev.reason !== 'manual';
      ctx.banner = {
        text: resetReasonText(ev.reason, ctx.sim.mapId),
        sub: t(dropped ? 'rings.resetSub.drop' : 'rings.resetSub.same', ev.nextLevel),
        kind: 'fail',
      };
      ctx.bannerT = 1.4;
    } else if (ev.type === 'finish') {
      const isNewBest = store.finishRings(ev.mode, ev.elapsedSec, ev.deaths, ev.ranked, ev.mapId);
      ctx.lastRun = {
        mapId: ev.mapId, elapsedSec: ev.elapsedSec, deaths: ev.deaths, ringsPassed: ctx.sim.ringsPassed,
        mode: ev.mode, ranked: ev.ranked, isNewBest,
      };
      showRingsSummary();
      return;
    }
  }
  updateRingsHud(ctx.sim, store.prefs.ringsCamera, ctx.banner);
}

// ---------- practice ----------
function startPractice() {
  round = null; match = null;
  prac.state = makeState(); prac.prev = makeState(); prac.acc = 0; prac.tick = 0; prac.demo = null; prac.boost = makeBoost(); prac.boosting = false;
  resetGuide();
  setScreen('practice');
  estimate();
}
function setTarget(pyr: [number, number, number]) {
  prac.pyr = pyr; prac.target = qFromPYR(...pyr);
  resetGuide(); prac.demo = null;
  estimate();
}
function estimate() {
  prac.estTicks = estimateTicksToReach(makeState(stateQuat(prac.state)), prac.target, 3, { tuning: store.profile.tuning, rolls: guideRolls() });
  const el = document.getElementById('p-est');
  if (!el) return;
  const need = prac.estTicks / TICK_RATE + REACTION_SEC;
  const short = need > store.prefs.practiceArrivalSec;
  el.className = `msg${short ? ' warn' : ''}`;
  el.textContent = t(short ? 'prac.needs' : 'prac.fits', fmt(need, 1));
}
function renderPractice() {
  const s = (i: number, key: Key) => `<div class="slider"><label for="p-s${i}">${t(key)}</label><input id="p-s${i}" type="range" min="-180" max="180" step="1" value="${Math.round(prac.pyr[i])}" data-in="pyr" data-i="${i}"><span class="num" id="p-v${i}">${Math.round(prac.pyr[i])}°</span></div>`;
  $('practice').innerHTML = `<div class="panel${prac.collapsed ? ' collapsed' : ''}">
    <div class="phead"><h2>${t('prac.title')}</h2><button class="btn small" data-act="p-toggle" aria-label="${t('prac.toggle')}" aria-expanded="${!prac.collapsed}">${prac.collapsed ? '▾' : '▴'}</button></div>
    <h3>${t('prac.library')}</h3>
    <select id="p-lib" data-in="lib" style="width:100%" data-focus>${POSE_LIBRARY.map((p, i) => `<option value="${i}">${t(`pose.${p.id}` as Key)}</option>`).join('')}</select>
    <h3>${t('prac.editor')}</h3>
    ${s(0, 'prac.pitch')}${s(1, 'prac.yaw')}${s(2, 'prac.roll')}
    <p id="p-est" class="msg"></p>
    <button class="btn small" data-act="p-capture">${t('prac.capture')}</button>
    <button class="btn small" data-act="p-reset">${t('prac.reset')}</button>
    <h3>${t('prac.guide')}</h3>
    <label class="row"><input type="checkbox" data-in="p-guide" ${prac.guideOn ? 'checked' : ''}>${t('prac.guide')}</label>
    <label class="row"><input type="checkbox" data-in="p-side" ${prac.side ? 'checked' : ''}>${t('prac.side')}</label>
    <div class="row"><button class="btn small" data-act="p-demo" id="p-demo">${t(prac.demo ? 'prac.demoStop' : 'prac.demo')}</button>
      <select data-in="p-speed" aria-label="${t('prac.speed')}">${[1, 0.5, 0.25].map((v) => `<option value="${v}" ${v === prac.demoSpeed ? 'selected' : ''}>${v}×</option>`).join('')}</select></div>
    <h3>${t('prac.timed')}</h3>
    <div class="row"><input type="number" min="1" max="10" step="0.5" value="${store.prefs.practiceArrivalSec}" data-in="p-arrival" aria-label="${t('set.practiceArrival')}"><span class="msg">s</span>
      <button class="btn small primary" data-act="p-timed">${t('prac.timed')}</button></div>
    <h3>${t('set.diag')}</h3>
    <button class="btn small" data-act="p-cal" id="p-cal">${t(prac.cal ? 'prac.recStop' : 'prac.rec')}</button>
    <button class="btn small" data-act="pause">${t('hud.pause')}</button>
    <button class="btn small" data-act="menu">${t('prac.exit')}</button>
  </div>
  <div class="live"><div class="stat"><label>${t('hud.error')}</label></div><b id="p-err"></b><div class="num dim" id="p-pct"></div><div class="num dim boostnum" id="p-boost"></div></div>
  <div class="demo" id="p-demobox" hidden><div class="vp" id="p-demoview"></div>
    <div class="drow"><canvas id="p-demostick" width="70" height="70"></canvas><div><b>${t('prac.demoLabel')}</b><div id="p-demotext"></div></div></div></div>`;
  demoStick = new StickWidget($<HTMLCanvasElement>('p-demostick'));
}
let demoStick: StickWidget;

function startDemo() {
  const snap = makeState(stateQuat(prac.state), [prac.state[4], prac.state[5], prac.state[6]]);
  const o = { tuning: store.profile.tuning, rolls: guideRolls() };
  const ticks = Math.min(720, estimateTicksToReach(snap, prac.target, 3, o) + 90);
  prac.demo = { run: simulateGuided(snap, prac.target, ticks, { ...o, clocked: false, ...hintLimits(practicePct()) }), t: 0 };
}

function updatePractice(dt: number) {
  prac.acc += dt;
  const tuning = store.profile.tuning;
  eff = processInput(raw, tuning);
  while (prac.acc >= DT) {
    prac.prev.set(prac.state);
    prac.boosting = stepBoost(prac.boost, raw.boost, DT); // shown as a flame; as in Rocket League it does not turn the car
    stepRotation(prac.state, eff.pitch, eff.yaw, eff.roll, DT);
    prac.tick++; prac.acc -= DT;
    if (prac.cal && prac.cal.samples.length < TICK_RATE * 120) {
      prac.cal.samples.push({
        t: +(prac.tick * DT).toFixed(5), rawStick: [controller.diag.rawX, controller.diag.rawY], effStick: [eff.ex, eff.ey],
        rollLeft: raw.rollLeft, rollRight: raw.rollRight, airRoll: raw.airRoll, boost: prac.boosting, controls: [eff.pitch, eff.yaw, eff.roll],
        angVel: [prac.state[4], prac.state[5], prac.state[6]], quat: Array.from(prac.state.slice(0, 4)), errorDeg: angleBetweenDeg(stateQuat(prac.state), prac.target),
      });
    }
  }
  updateGuide(prac.tick, prac.state, prac.target, null, prac.guideOn ? 'learn' : 'off', practicePct());
  const err = angleBetweenDeg(stateQuat(prac.state), prac.target);
  $('p-err').textContent = `${fmt(err, 1)}°`;
  $('p-pct').textContent = `${fmtPct(matchPercent(err), 2)}%`;
  const pb = document.getElementById('p-boost');
  if (pb) { pb.textContent = `${t('hud.boost')} ${prac.boosting ? '●' : '○'}`; pb.classList.toggle('on', prac.boosting); }
  const d = prac.demo;
  $('p-demobox').hidden = !d;
  if (d) {
    d.t += dt * TICK_RATE * prac.demoSpeed;
    if (d.t >= d.run.ticks + TICK_RATE * prac.demoSpeed) { prac.demo = null; $('p-demo').textContent = t('prac.demo'); }
    else {
      const a = d.run.actions[Math.min(d.run.ticks - 1, Math.floor(d.t))];
      const e = processInput(actionToRaw(a), tuning);
      demoStick.draw({ x: e.ex, y: e.ey }, null);
      $('p-demotext').textContent = instruction(a, 'rotate', false);
    }
  }
  drawPad(false);
}

function exportCalibration() {
  const c = prac.cal!;
  prac.cal = null;
  const data = { kind: 'axis-calibration', started: c.started, simVersion: SIM_VERSION, tickRate: TICK_RATE, device: controller.deviceName() || 'keyboard', profile: store.profile, samples: c.samples };
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
  a.download = `axis-calibration-${c.started.replace(/[:.]/g, '-')}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ---------- review ----------
let revSticks: [StickWidget, StickWidget];
function openReview() {
  const r = round!;
  // The correction uses the roll inputs the round was built for, not whatever device was touched last.
  review = { rec: r.sim.rec, setup: r.setup, thresholdPct: r.thresholdPct, rolls: r.kind === 'arcade' && match ? match.rolls : guideRolls(), branchStart: 0, branch: null as unknown as GuidedRun, t: 0, playing: false, speed: 0.5 };
  computeBranch();
  show('result', false); show('hud', false); show('padpanel', false);
  const col = (id: string, title: string, cls = '') => `<div class="rev-col ${cls}"><div class="row"><b>${title}</b><span class="msg" id="rv-note-${id}"></span></div><div class="vp" id="rv-view-${id}"></div>
    <div class="foot"><canvas id="rv-stick-${id}" width="92" height="92"></canvas><div class="data"><div class="chips" id="rv-chips-${id}"></div>
    <div>${t('hud.error')} <b class="num" id="rv-err-${id}"></b> · ${t('rev.atContact')} <b class="num" id="rv-final-${id}"></b></div></div></div></div>`;
  $('review').innerHTML = `<header><h2>${t('rev.title')}</h2><button class="btn small" data-act="rev-done" data-back>${t('rev.done')}</button></header>
    <div class="rev-views">${col('a', t('rev.attempt'))}${col('b', t('rev.correction'), 'corr')}</div>
    <div class="rev-bar"><input type="range" id="rv-time" min="0" max="${review.rec.length}" step="1" value="0" data-in="rv-time" aria-label="${t('rev.tick')}">
      <div class="row"><button class="btn small primary" data-act="rev-play" id="rv-play" data-focus>${t('rev.play')}</button>
        <button class="btn small" data-act="rev-prev">−1 ${t('rev.step')}</button><button class="btn small" data-act="rev-next">+1 ${t('rev.step')}</button>
        <label class="row">${t('rev.speed')} <select data-in="rv-speed">${[1, 0.5, 0.25, 0.1].map((v) => `<option value="${v}" ${v === 0.5 ? 'selected' : ''}>${v}×</option>`).join('')}</select></label>
        <span class="num" id="rv-tick"></span>
        <button class="btn small" data-act="rev-from">${t('rev.from')}</button><span class="msg" id="rv-from"></span></div></div>`;
  show('review', true);
  revSticks = [new StickWidget($<HTMLCanvasElement>('rv-stick-a')), new StickWidget($<HTMLCanvasElement>('rv-stick-b'))];
  focusFirst($('review'));
}
function computeBranch() {
  const v = review!;
  const left = v.rec.length - v.branchStart;
  // Same core simulator, starting from the recorded orientation and angular velocity at that tick.
  v.branch = simulateGuided(v.rec.stateAt(v.branchStart), v.setup.target, left, { tuning: v.rec.meta.tuning, rolls: v.rolls, clocked: true, ...hintLimits(v.thresholdPct) });
}
function closeReview() {
  review = null;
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
  const v = review!;
  if (v.playing) {
    v.t += dt * TICK_RATE * v.speed;
    if (v.t >= v.rec.length) { v.t = v.rec.length; v.playing = false; $('rv-play').textContent = t('rev.play'); }
    $<HTMLInputElement>('rv-time').value = String(Math.floor(v.t));
  }
  const tick = Math.floor(v.t);
  const q = reviewQuats(v);
  const ea = v.rec.effAt(tick), ra = v.rec.rawAt(tick);
  revSticks[0].draw({ x: ea.ex, y: ea.ey }, null);
  // What the player pressed is always shown, even a roll that is not ticked in Settings.
  const on = { l: ra.rollLeft > 0.05, m: ra.airRoll, r: ra.rollRight > 0.05 };
  const pressed = chipsHtml(on, null, { left: v.rolls.left || on.l, mod: v.rolls.mod || on.m, right: v.rolls.right || on.r }, false);
  $('rv-chips-a').innerHTML = pressed;
  // At the contact tick the last action of the correction stays up, not what the player pressed.
  const inBranch = tick >= v.branchStart && v.branch.ticks > 0;
  const act = inBranch ? v.branch.actions[Math.min(v.branch.ticks - 1, tick - v.branchStart)] : null;
  if (act) {
    // The suggestion is drawn as in the HUD: hollow ring and arrow, with the centre mark when the stick should rest.
    revSticks[1].draw(null, { x: act.sx, y: act.sy }, { center: true });
    $('rv-chips-b').innerHTML = chipsHtml({ l: act.roll === 'left', m: act.roll === 'mod', r: act.roll === 'right' }, null, v.rolls, false);
  } else { revSticks[1].draw({ x: ea.ex, y: ea.ey }, null); $('rv-chips-b').innerHTML = pressed; }
  $('rv-err-a').textContent = `${fmt(angleBetweenDeg(q.a, v.setup.target), 1)}°`;
  $('rv-err-b').textContent = `${fmt(angleBetweenDeg(q.b, v.setup.target), 1)}°`;
  $('rv-final-a').textContent = `${fmt(v.rec.errorAt(v.rec.length), 2)}°`;
  $('rv-final-b').textContent = `${fmt(v.branch.finalErrDeg, 2)}°`;
  $('rv-tick').textContent = `${t('rev.tick')} ${tick}/${v.rec.length}`;
  $('rv-from').textContent = t('rev.fromTick', v.branchStart);
  $('rv-note-b').textContent = v.branch.finalErrDeg > thresholdDeg(v.thresholdPct) ? t('rev.partial') : tick < v.branchStart ? t('rev.same') : '';
}

// ---------- overlays ----------
function openOverlay(id: OverlayId) {
  if (id === 'rings') ringsLevelOpen = false;
  overlays.push(id);
  clearEnter(); // the re-render on close must not replay the entrance
  controller.clear(); // drop any held input while in a menu
  renderOverlay();
}
function closeOverlay() {
  const id = overlays.pop();
  if (id === 'rings') ringsLevelOpen = false;
  diagStick = null;
  if (id === 'pause' || (overlays.length === 0 && (screen === 'arcade' || screen === 'practice' || screen === 'rings'))) { awaitNeutral = true; pauseReason = null; }
  renderOverlay();
  if (!overlays.length) {
    if (screen === 'menu') renderMenu();
    if (screen === 'practice' && !round) { renderPractice(); estimate(); }
    if (screen === 'arcade' || screen === 'practice') { renderPadPanel(); renderHud(); if (round?.phase === 'result') renderResult(); }
    if (screen === 'rings' && ringsCtx) { $('hud').innerHTML = renderRingsHudHtml(ringsCtx.sim.mapId, ringsCtx.sim.mode, store.prefs.ringsCamera); updateRingsHud(ringsCtx.sim, store.prefs.ringsCamera, ringsCtx.banner); }
  }
}
function pause(reason: Key | null = null) {
  if (overlays.length || review || (screen !== 'arcade' && screen !== 'practice' && screen !== 'rings')) return;
  pauseReason = reason;
  openOverlay('pause');
}

let overlayShown = '';
let ringsLevelOpen = false;
function renderOverlay() {
  const top = overlays[overlays.length - 1];
  show('overlay', !!top);
  const el = $('overlay');
  if (!top) { el.innerHTML = ''; overlayShown = ''; ringsLevelOpen = false; return; }
  // Re-rendering the same overlay (an option was picked) keeps the focus and scroll where they were.
  const key = `${overlays.length}:${top}${top === 'settings' ? `:${settingsTab}` : ''}${top === 'rings' ? `:${ringsLevelOpen ? 'lvl' : 'main'}` : ''}`; // a tab switch or level-list toggle moves focus intentionally
  const same = overlayShown === key;
  const keepCardScroll = same || (top === 'rings' && overlayShown.startsWith(`${overlays.length}:rings:`));
  overlayShown = key;
  const NAV = 'button, input, select, a';
  const keepIdx = same ? [...el.querySelectorAll(NAV)].indexOf(document.activeElement as Element) : -1;
  const keepScroll = keepCardScroll ? [el.scrollTop, el.firstElementChild?.scrollTop ?? 0] : null;
  const back = `<button class="btn small" data-act="close" data-back>${t(overlays.length > 1 || top !== 'pause' ? 'common.back' : 'pause.continue')}</button>`;
  const p = store.prefs;
  if (top === 'pause') {
    const arcade = screen === 'arcade';
    const inRings = screen === 'rings';
    el.innerHTML = `<div class="card"><header><h2>${t('pause.title')}</h2></header>
      ${pauseReason ? `<p class="msg warn">${t(pauseReason)}</p>` : ''}
      <div class="stack">
        <button class="btn primary" data-act="close" data-back data-focus>${t('pause.continue')}</button>
        <button class="btn" data-act="cars">${t('pause.car')}<span class="val">${t(`car.${p.car}` as Key)}</span></button>
        ${arcade ? `<button class="btn" data-act="difficulty">${t('pause.difficulty')}<span class="val">${t(`level.${p.level}` as Key)}</span></button>` : ''}
        ${inRings ? `<button class="btn" data-act="rings-setup">${t('rings.pause.setup')}</button>` : ''}
        <button class="btn" data-act="settings">${t('pause.settings')}</button>
        ${arcade && match?.endless ? `<button class="btn" data-act="end-run">${t('pause.endRun')}</button>` : ''}
        ${arcade || inRings ? `<button class="btn" data-act="restart">${t('pause.restart')}</button>` : ''}
        <button class="btn" data-act="menu">${t('pause.menu')}</button>
      </div></div>`;
  } else if (top === 'rings') {
    el.innerHTML = renderRingsSetupHtml({
      mapId: p.ringsMap,
      mode: p.ringsMode,
      startLevel: p.ringsStartLevel,
      levelPickerOpen: ringsLevelOpen,
      best: store.ringsBest(p.ringsMode, p.ringsMap),
      backButtonHtml: back,
    });
  } else if (top === 'touch') {
    // Difficulty and timer are set once in Settings › Gameplay; here they are only shown.
    const now = `${t(`level.${p.level}` as Key)} · ${TOUCH_PARTS[p.level].map((x) => t(`touch.${x}` as Key)).join(' / ')} · ${fmt(p.timerSec || LEVEL_CONFIG[p.level].arrivalSec, 1)} s · ${p.endlessLives ? t('lives.n', String(p.endlessLives)) : t('lives.inf')}`;
    const pick = (act: string, v: string, on: boolean, title: string, sub: string) => `<button class="btn${on ? ' sel' : ''}" data-act="${act}" data-v="${v}" aria-pressed="${on}"><span class="opt">${title}<small>${sub}</small></span></button>`;
    el.innerHTML = `<div class="card wide"><header><h2>${t('menu.touch')}</h2>${back}</header>
      <p class="msg">${t('touch.intro')}</p>
      <h3>${t('touch.ghost')}</h3>
      <div class="grid2">${pick('touch-ghost', 'on', p.touchGhost, t('touch.ghost.on'), t('touch.ghost.on.d'))}${pick('touch-ghost', 'off', !p.touchGhost, t('touch.ghost.off'), t('touch.ghost.off.d'))}</div>
      <h3>${t('skin.title')}</h3>
      <div class="grid3">${BALL_SKINS.map((k) => `<button class="vp skinpick${p.ballSkin === k ? ' sel' : ''}" data-act="set-skin" data-v="${k}" data-skin="${k}" aria-pressed="${p.ballSkin === k}" aria-label="${t(`skin.${k}` as Key)}" title="${t(`skin.${k}` as Key)}"></button>`).join('')}</div>
      <p class="msg" style="margin-top:14px">${t('touch.using', now)}</p>
      <div class="row"><button class="btn primary" data-act="touch-go" data-focus>${t('menu.start')}<span class="val">${t('menu.record')} ${store.endlessBest(p.guideMode, touchKind())}</span></button></div></div>`;
  } else if (top === 'cars') {
    el.innerHTML = `<div class="card wide"><header><h2>${t('menu.car')}</h2>${back}</header>
      <div class="grid2">${CAR_KINDS.map((k) => `<div class="carpick"><div class="vp" data-car="${k}"></div>
        <button class="btn${p.car === k ? ' sel' : ''}" data-act="set-car" data-v="${k}" ${p.car === k ? 'data-focus' : ''}><span class="opt">${t(`car.${k}` as Key)}<small>${t(`car.${k}.d` as Key)}</small></span>
        <span class="val">${t(p.car === k ? 'car.selected' : 'car.select')}</span></button></div>`).join('')}</div></div>`;
  } else if (top === 'credits') {
    el.innerHTML = `<div class="card credits"><header><h2>${t('credits.title')}</h2>${back}</header>
      <p><strong>${t('credits.xl')}</strong></p>
      <ul>
        <li>${t('credits.rocketsim')} <a class="link" href="https://github.com/ZealanL/RocketSim" target="_blank" rel="noopener">github.com/ZealanL/RocketSim</a></li>
        <li>${t('credits.netick')} <a class="link" href="https://github.com/NetickNetworking/NetickRocketCars" target="_blank" rel="noopener">github.com/NetickNetworking/NetickRocketCars</a></li>
        <li>${t('credits.tko')} <a class="link" href="https://bakkesplugins.com/plugin/924" target="_blank" rel="noopener">bakkesplugins.com/plugin/924</a></li>
        <li>${t('credits.three')}</li>
      </ul>
      <p class="msg">${t('credits.disclaimer')}</p></div>`;
  } else el.innerHTML = settingsHtml(back);
  diagStick = top === 'settings' && document.getElementById('diag-stick') ? new StickWidget($<HTMLCanvasElement>('diag-stick')) : null; // only the Controls tab has the canvas
  const kept = keepIdx >= 0 ? el.querySelectorAll<HTMLElement>(NAV)[keepIdx] : null;
  if (keepScroll) { el.scrollTop = keepScroll[0]; if (el.firstElementChild) el.firstElementChild.scrollTop = keepScroll[1]; }
  if (kept) kept.focus({ preventScroll: true }); else focusFirst(el);
}

function rollsNote(): string {
  const u = store.prefs.rolls, b = controller.boundRolls();
  if (!u.left && !u.right && !u.mod) return t('set.rolls.none');
  const missing = (['left', 'right', 'mod'] as const).filter((k) => u[k] && !b[k]).map((k) => t(k === 'left' ? 'act.rollLeft' : k === 'right' ? 'act.rollRight' : 'act.airRoll'));
  return missing.length ? t('set.rolls.unbound', missing.join(', ')) : '';
}

function settingsHtml(back: string): string {
  const pr = store.profile, p = store.prefs, tu = pr.tuning;
  const kind = controller.deviceKind();
  const nAxes = Math.max(4, controller.pad()?.axes.length ?? 4);
  const axisSel = (id: 'axisX' | 'axisY') => `<select data-in="axis" data-k="${id}">${Array.from({ length: nAxes }, (_, i) => `<option value="${i}" ${pr[id] === i ? 'selected' : ''}>${i}</option>`).join('')}</select>`;
  const pair = (k: 'sensitivity' | 'deadzone', min: number, max: number, step: number) =>
    `<input type="range" min="${min}" max="${max}" step="${step}" value="${tu[k]}" data-in="tune" data-k="${k}"><input type="number" min="${min}" max="${max}" step="${step}" value="${tu[k]}" data-in="tune" data-k="${k}">`;
  const check = (inp: string, v: boolean) => `<input type="checkbox" data-in="${inp}" ${v ? 'checked' : ''}>`;
  const bind = (a: ActionId) => {
    const padL = kind ? bindingLabel(pr.pad[a], kind) : bindingLabel(pr.pad[a], 'generic');
    const dupP = controller.duplicatesOf(a, 'pad'), dupK = controller.duplicatesOf(a, 'key');
    const dups = [...new Set([...dupP, ...dupK])];
    return `<div class="bindrow"><b>${t(`act.${a}` as Key)}</b>
      <span class="slot"><span class="kbd">${padL ?? '—'}</span><button class="btn small" data-act="bind-pad" data-v="${a}">${t('set.assign')}</button><button class="btn small ghost" data-act="clear-pad" data-v="${a}" aria-label="${t('set.clear')} ${t('set.pad')}">✕</button></span>
      <span class="slot"><span class="kbd">${keyLabel(pr.keys[a]) ?? '—'}</span><button class="btn small" data-act="bind-key" data-v="${a}">${t('set.assign')}</button><button class="btn small ghost" data-act="clear-key" data-v="${a}" aria-label="${t('set.clear')} ${t('set.key')}">✕</button></span>
      ${dups.length ? `<span class="msg warn" style="grid-column:1/-1">${t('set.dup', dups.map((d) => t(`act.${d}` as Key)).join(', '))}</span>` : ''}</div>`;
  };
  const lv = LEVELS.map((l) => `${t(`level.${l}` as Key)} ${LEVEL_CONFIG[l].arrivalSec} s`).join(' · ');
  const inRun = screen === 'arcade' && !!match; // from pause: a level change restarts the match, and the run keeps its timer, tries and guide
  const tabs = `<div class="tabs" role="tablist">${SETTINGS_TABS.map((k) => `<button class="btn small tab${settingsTab === k ? ' sel' : ''}" role="tab" aria-selected="${settingsTab === k}" data-act="set-tab" data-v="${k}" ${settingsTab === k ? 'data-focus' : ''}>${t(`set.tab.${k}` as Key)}</button>`).join('')}</div>`;
  const gameplay = () => `
    ${inRun ? `<p class="msg warn">${t('pause.diffNote')}</p>` : ''}
    <h3>${t('menu.difficulty')}</h3>
    <div class="stack">${LEVELS.map((l) => `<button class="btn${p.level === l ? ' sel' : ''}" data-act="set-level" data-v="${l}">
      <span class="opt">${t(`level.${l}` as Key)}<small>${p.timerSec ? t(`level.${l}.d` as Key).replace(/· [\d.,]+ s ·/, `· ${fmt(p.timerSec, 1)} s ·`) : t(`level.${l}.d` as Key)}</small></span><span class="val">${t('menu.record')} ${store.getRecord(l, p.guideMode)}</span></button>`).join('')}</div>
    ${inRun ? `<div class="field"><label>${t('set.ghostSpeed')}</label><div class="ctl msg">${lv}</div></div>` : `<h3>${t('timer.title')}</h3>
    <div class="row">${[0, ...TOUCH_SECONDS].map((v) => `<button class="btn small${p.timerSec === v ? ' sel' : ''}" data-act="set-timer" data-v="${v}" aria-pressed="${p.timerSec === v}">${v ? `${fmt(v, 1)} s` : t('touch.speed.auto')}</button>`).join('')}</div>
    <p class="msg">${p.timerSec ? t('timer.fixed', fmt(p.timerSec, 1)) : t('touch.speed.d', LEVELS.map((l) => `${t(`level.${l}` as Key)} ${fmt(LEVEL_CONFIG[l].arrivalSec, 1)} s`).join(' · '))}</p>
    <h3>${t('lives.title')}</h3>
    <div class="row">${ENDLESS_LIVES_OPTIONS.map((v) => `<button class="btn small${p.endlessLives === v ? ' sel' : ''}" data-act="set-lives" data-v="${v}" aria-pressed="${p.endlessLives === v}">${v ? t('lives.n', String(v)) : t('lives.inf')}</button>`).join('')}</div>
    <p class="msg">${p.endlessLives ? t('lives.n.d', String(p.endlessLives)) : t('lives.inf.d', RECENT_WINDOW)}</p>
    <h3>${t('menu.guide')}</h3>
    <div class="stack">${GUIDE_MODES.map((m) => `<button class="btn${p.guideMode === m ? ' sel' : ''}" data-act="set-mode" data-v="${m}">
      <span class="opt">${t(`mode.${m}` as Key)}<small>${t(`mode.${m}.d` as Key)}</small></span></button>`).join('')}</div>`}
    <h3>${t('set.game')}</h3>
    <div class="field"><label>${t('set.practiceArrival')}</label><div class="ctl"><input type="number" min="1" max="10" step="0.5" value="${p.practiceArrivalSec}" data-in="p-arrival"></div></div>
    <div class="field"><label>${t('set.briefDelay')}</label><div class="ctl"><input type="number" min="0.5" max="5" step="0.5" value="${p.briefDelaySec}" data-in="brief"></div></div>
    <div class="field"><label>${t('set.auto')}</label><div class="ctl">${check('auto', p.autoAdvance)}</div></div>
    <div class="row" style="margin-top:8px"><button class="btn small danger" data-act="reset-stats">${t('set.resetStats')}</button></div>`;
  const iface = () => `
    <div class="field"><label>${t('set.language')}</label><div class="ctl"><button class="btn small" data-act="lang">${t('set.langSwitch')}</button></div></div>
    <div class="field"><label>${t('set.guidePos')}</label><div class="ctl">${GUIDE_POS.map((v) => `<button class="btn small${p.guidePos === v ? ' sel' : ''}" data-act="guide-pos" data-v="${v}" aria-pressed="${p.guidePos === v}">${t(`set.guidePos.${v}` as Key)}</button>`).join('')}</div></div>
    <div class="field"><label>${t('set.zone')}</label><div class="ctl">${check('zone', p.zoneBox)}</div></div>
    <div class="field"><label>${t('set.hitbox')}</label><div class="ctl">${check('hitbox', p.showHitbox)}</div></div>
    <div class="field"><label>${t('set.reduced')}</label><div class="ctl">${check('reduced', p.reducedMotion)}</div></div>`;
  const controls = () => `
    <p class="msg" id="set-device">${t('set.device')}: ${deviceLine()}${controller.deviceName() ? ` — <span class="num">${controller.deviceName().slice(0, 60)}</span>` : ''}</p>
    <div class="field"><label>${t('set.sens')}</label><div class="ctl">${pair('sensitivity', 0.5, 5, 0.05)}</div></div>
    <div class="field"><label>${t('set.dead')}</label><div class="ctl">${pair('deadzone', 0, 0.5, 0.01)}</div></div>
    <div class="field"><label>${t('set.dodgeDead')}</label><div class="ctl"><input type="range" min="0.1" max="0.95" step="0.05" value="${pr.dodgeDeadzone}" data-in="dodge-dead"><input type="number" min="0.1" max="0.95" step="0.05" value="${pr.dodgeDeadzone}" data-in="dodge-dead"></div></div>
    <div class="field"><label>${t('set.invert')}</label><div class="ctl">${check('invert', tu.invertPitch)}</div></div>
    <div class="field"><label>${t('set.stick')}</label><div class="ctl"><select data-in="stick"><option value="left" ${pr.axisX === 0 ? 'selected' : ''}>${t('set.stick.left')}</option><option value="right" ${pr.axisX === 2 ? 'selected' : ''}>${t('set.stick.right')}</option></select>
      <span class="msg">${t('set.axisX')}</span>${axisSel('axisX')}<span class="msg">${t('set.axisY')}</span>${axisSel('axisY')}</div></div>
    <h3>${t('set.rolls')}</h3>
    <p class="msg">${t('set.rolls.d')}</p>
    <div class="field"><label>${t('act.rollLeft')}</label><div class="ctl">${check('use-roll', p.rolls.left).replace('<input', '<input data-k="left"')}</div></div>
    <div class="field"><label>${t('act.rollRight')}</label><div class="ctl">${check('use-roll', p.rolls.right).replace('<input', '<input data-k="right"')}</div></div>
    <div class="field"><label>${t('set.rolls.mod')}</label><div class="ctl">${check('use-roll', p.rolls.mod).replace('<input', '<input data-k="mod"')}</div></div>
    <p class="msg" id="rolls-note">${rollsNote()}</p>
    <h3>${t('set.bindings')}</h3>
    <div class="bindrow dim"><span></span><span>${t('set.pad')}</span><span>${t('set.key')}</span></div>
    ${ACTIONS.map(bind).join('')}
    <p class="msg" id="cap-status">${t('set.keys')}</p>
    <h3>${t('set.diag')}</h3>
    <div class="diag"><canvas id="diag-stick" width="110" height="110"></canvas><dl>
      <dt>${t('set.raw')}</dt><dd id="d-raw"></dd><dt>${t('set.eff')}</dt><dd id="d-eff"></dd><dt>${t('set.out')}</dt><dd id="d-out"></dd><dt>${t('menu.guide')}</dt><dd id="d-ms"></dd></dl></div>
    <div class="row" style="margin-top:8px"><button class="btn small danger" data-act="reset-profile">${t('set.reset')}</button></div>`;
  const body = settingsTab === 'gameplay' ? gameplay() : settingsTab === 'controls' ? controls() : iface();
  return `<div class="card wide"><header><h2>${t('set.title')}</h2>${back}${tabs}</header><div class="tabpage" role="tabpanel">${body}</div></div>`;
}

function updateSettingsDiag() {
  if (!diagStick || !document.getElementById('d-raw')) return;
  const e = processInput(raw, store.profile.tuning);
  diagStick.draw({ x: e.ex, y: e.ey }, { x: controller.diag.rawX, y: controller.diag.rawY }, { recColor: '#4fe3ff' });
  $('d-raw').textContent = `${fmt(controller.diag.rawX, 2)}, ${fmt(controller.diag.rawY, 2)}`;
  $('d-eff').textContent = `${fmt(e.ex, 2)}, ${fmt(e.ey, 2)}`;
  $('d-out').textContent = `${fmt(e.pitch, 2)} / ${fmt(e.yaw, 2)} / ${fmt(e.roll, 2)}`;
  $('d-ms').textContent = `${fmt(guide.ms, 2)} ms`;
}

// ---------- actions ----------
const actions: Record<string, (el: HTMLElement) => void> = {
  start: () => startMatch(),
  endless: () => startEndless(),
  touch: () => openOverlay('touch'),
  rings: () => openOverlay('rings'),
  'rings-setup': () => openOverlay('rings'),
  'rings-controls': () => { settingsTab = 'controls'; openOverlay('settings'); },
  'rings-map': (el) => { store.prefs.ringsMap = el.dataset.v as RingsMapId; store.savePrefs(); renderOverlay(); },
  'rings-mode': (el) => { store.prefs.ringsMode = el.dataset.v as RingsMode; store.savePrefs(); renderOverlay(); },
  'rings-lvl-toggle': () => {
    ringsLevelOpen = !ringsLevelOpen;
    renderOverlay();
    if (!ringsLevelOpen) {
      const btn = document.getElementById('rings-lvl-btn');
      if (btn) markNav(btn);
    }
  },
  'rings-lvl-pick': (el) => {
    store.prefs.ringsStartLevel = Math.max(1, Math.min(20, +el.dataset.v! || 1));
    store.savePrefs();
    ringsLevelOpen = false;
    renderOverlay();
    const btn = document.getElementById('rings-lvl-btn');
    if (btn) markNav(btn);
  },
  'rings-go': () => { ringsLevelOpen = false; overlays.length = 0; renderOverlay(); startRings(); awaitNeutral = true; },
  'rings-again': () => { startRings(); awaitNeutral = true; },
  'rings-reset': () => { if (ringsCtx) ringsCtx.sim.triggerReset('manual'); },
  'rings-cam': () => {
    store.prefs.ringsCamera = store.prefs.ringsCamera === 'chase' ? 'beacon' : 'chase';
    store.savePrefs();
    if (ringsCtx) updateRingsHud(ringsCtx.sim, store.prefs.ringsCamera, ringsCtx.banner);
  },
  'touch-ghost': (el) => { store.prefs.touchGhost = el.dataset.v === 'on'; store.savePrefs(); renderOverlay(); },
  'set-timer': (el) => { store.prefs.timerSec = +el.dataset.v!; store.savePrefs(); renderOverlay(); },
  'set-lives': (el) => { store.prefs.endlessLives = +el.dataset.v!; store.savePrefs(); renderOverlay(); },
  'touch-go': () => { overlays.length = 0; renderOverlay(); startEndless(true); awaitNeutral = true; },
  'end-run': () => { overlays.length = 0; renderOverlay(); if (match?.scorer.results.length) showSummary(); else { round = null; match = null; setScreen('menu'); } },
  practice: () => startPractice(),
  difficulty: () => { settingsTab = 'gameplay'; openOverlay('settings'); },
  'set-tab': (el) => { if (controller.capturing) return; settingsTab = el.dataset.v as SettingsTab; renderOverlay(); },
  cars: () => openOverlay('cars'),
  settings: () => openOverlay('settings'),
  credits: () => openOverlay('credits'),
  close: () => closeOverlay(),
  pause: () => pause(),
  hint: () => { if (round) guide.hintUntil = round.sim.tick + 2 * TICK_RATE; },
  'set-level': (el) => {
    store.prefs.level = el.dataset.v as Level; store.savePrefs();
    if (screen === 'arcade' && match) { overlays.length = 0; renderOverlay(); if (match.endless) startEndless(match.endless.touch); else startMatch(); awaitNeutral = true; } // new match keeps records comparable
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
  restart: () => { overlays.length = 0; renderOverlay(); if (screen === 'rings') startRings(); else if (match?.endless) startEndless(match.endless.touch); else startMatch(); awaitNeutral = true; },
  menu: () => { overlays.length = 0; renderOverlay(); round = null; match = null; review = null; ringsCtx = null; prac.cal = null; setScreen('menu'); },
  next: () => nextRound(),
  again: () => (match?.endless ? startEndless(match.endless.touch) : startMatch()),
  repeat: () => startMatch(match?.spec.seed, match?.spec.seconds), // same poses, same timer
  review: () => { if (round?.phase === 'result') openReview(); },
  retry: () => retryRound(),
  'timed-exit': () => { round = null; setScreen('practice'); estimate(); },
  'rev-done': () => closeReview(),
  'rev-play': (el) => { const v = review!; if (v.t >= v.rec.length) v.t = 0; v.playing = !v.playing; el.textContent = t(v.playing ? 'rev.pause' : 'rev.play'); },
  'rev-prev': () => stepReview(-1), 'rev-next': () => stepReview(1),
  'rev-from': () => { const v = review!; v.branchStart = Math.min(v.rec.length - 1, Math.floor(v.t)); computeBranch(); },
  'p-capture': () => { const e = pyrFromQ(stateQuat(prac.state)); setTarget([e.pitch, e.yaw, e.roll]); renderPractice(); estimate(); },
  'p-toggle': (el) => { prac.collapsed = !prac.collapsed; el.closest('.panel')!.classList.toggle('collapsed', prac.collapsed); el.textContent = prac.collapsed ? '▾' : '▴'; el.setAttribute('aria-expanded', String(!prac.collapsed)); },
  'p-reset': () => { prac.state = makeState(); prac.prev = makeState(); resetGuide(); estimate(); },
  'p-demo': (el) => { if (prac.demo) prac.demo = null; else startDemo(); el.textContent = t(prac.demo ? 'prac.demoStop' : 'prac.demo'); },
  'p-timed': () => {
    const setup: RoundSetup = { start: stateQuat(prac.state), target: prac.target, durationTicks: Math.round(store.prefs.practiceArrivalSec * TICK_RATE), ghostFrom: [0, 5, 45], seed: 0, index: 0 };
    beginRound('timed', setup, practicePct());
    setScreen('practice');
  },
  'p-cal': (el) => { if (prac.cal) exportCalibration(); else prac.cal = { samples: [], started: new Date().toISOString() }; el.textContent = t(prac.cal ? 'prac.recStop' : 'prac.rec'); },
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
  'reset-stats': (el) => { store.resetStats(); if (match) match.record = 0; el.textContent = t('set.resetDone'); },
};
function stepReview(d: number) {
  const v = review!;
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
  'p-arrival': (el) => { store.prefs.practiceArrivalSec = Math.min(10, Math.max(1, +el.value || 3)); store.savePrefs(); if (screen === 'practice') estimate(); },
  brief: (el) => { store.prefs.briefDelaySec = Math.min(5, Math.max(0.5, +el.value || 1.5)); store.savePrefs(); },
  'use-roll': (el) => {
    store.prefs.rolls = { ...store.prefs.rolls, [el.dataset.k as keyof RollSet]: el.checked }; store.savePrefs();
    $('rolls-note').textContent = rollsNote();
    applyRolls();
    if (screen === 'practice') estimate();
  },
  hitbox: (el) => { store.prefs.showHitbox = el.checked; store.savePrefs(); },
  zone: (el) => { store.prefs.zoneBox = el.checked; store.savePrefs(); },
  auto: (el) => { store.prefs.autoAdvance = el.checked; store.savePrefs(); },
  reduced: (el) => { store.prefs.reducedMotion = el.checked; store.savePrefs(); scene.motion = !el.checked; document.documentElement.classList.toggle('reduced', el.checked); },
  pyr: (el) => {
    const i = +el.dataset.i!;
    const n = [...prac.pyr] as [number, number, number]; n[i] = +el.value;
    setTarget(n); $(`p-v${i}`).textContent = `${el.value}°`;
  },
  lib: (el) => { setTarget([...POSE_LIBRARY[+el.value].pyr] as [number, number, number]); const keep = el.value; renderPractice(); $<HTMLSelectElement>('p-lib').value = keep; estimate(); },
  'p-guide': (el) => { prac.guideOn = el.checked; },
  'p-side': (el) => { prac.side = el.checked; scene.cutTo(el.checked ? 'side' : 'practice'); }, // the ghost jumps with the view, so the camera cuts too
  'p-speed': (el) => { prac.demoSpeed = +el.value; },
  'rv-time': (el) => { const v = review!; v.t = +el.value; v.playing = false; $('rv-play').textContent = t('rev.play'); },
  'rv-speed': (el) => { review!.speed = +el.value; },
};

// ---------- focus + controller navigation ----------
function uiRoot(): HTMLElement | null {
  if (overlays.length) return $('overlay');
  if (review) return $('review');
  if (screen === 'loading' && !$('load-retry').hidden) return $('loading');
  if (screen === 'menu') return $('menu');
  if (screen === 'summary') return $('summary');
  if (round?.phase === 'result') return $('result');
  if (screen === 'practice' && !round) return $('practice');
  return null;
}

/** Face buttons that match T / X / back on the device in hand. Keyboard names stay in front. */
function menuGlyphs(): [string, string, string] {
  const k = controller.lastDevice === 'pad' ? controller.deviceKind() : null;
  if (k === 'xbox') return ['T · Y', 'X · A', 'B'];
  if (k === 'ps4' || k === 'ps5') return ['T · △', 'X · ✕', '○'];
  return ['T', 'X', 'Esc'];
}
function navHint(): string { return t('menu.nav', ...menuGlyphs()); }

function menuItems(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>('button, input, select, a')].filter((e) => {
    if ((e as HTMLButtonElement).disabled) return false;
    return e.getClientRects().length > 0;
  });
}

/**
 * The result card and the free-practice panel ignore the analog stick. The D-pad, arrows and T
 * still move. After an aerial the stick is often still pushed, and in practice it flies the car.
 */
function stickLocked(): boolean {
  if (review || overlays.length) return false;
  if (round?.phase === 'result') return true;
  return screen === 'practice' && !round;
}

function markNav(el: HTMLElement) {
  el.focus({ preventScroll: true });
  el.scrollIntoView({ block: 'nearest' });
}
function focusFirst(root: HTMLElement) {
  const el = root.querySelector<HTMLElement>('[data-focus]') ?? menuItems(root)[0];
  if (el) markNav(el);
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
  if (overlays[overlays.length - 1] === 'settings' && (vert || horiz)) cur = moveSettings(items, cur, vert, horiz);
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
    if (overlays[overlays.length - 1] === 'rings' && ringsLevelOpen) {
      ringsLevelOpen = false;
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
  scene.setCar(o.car ?? store.prefs.car);
  scene.setBallSkin(store.prefs.ballSkin);
  scene.setEnv(o.env ?? true);
  scene.setPlayer(o.player ?? IDENT, o.player !== null, o.playerPos);
  scene.setGhost(o.ghost?.q ?? IDENT, o.ghost?.pos ?? [0, 0, 0], !!o.ghost);
  scene.setPath(o.path ?? null, o.ghost ? null : o.ball ?? null);
  scene.showBallFx(o.ballFx ?? false);
  scene.setTint(o.tint ?? 'ghost');
  const z = o.zone;
  const tol = z ? thresholdDeg(z.pct) : 0;
  // Same rule as the score: inside means the angle is within the level's tolerance.
  scene.setZone(z && store.prefs.zoneBox && z.box !== false ? { q: z.q, tolDeg: tol } : null);
  // The painted zone on the ball follows the same rule as the outline.
  scene.setBall(o.ball ?? null, o.ball?.at, o.ball?.patch ? (z && z.err <= tol ? 'in' : 'out') : null);
  const touching: ZoneState = z ? (z.err <= tol ? 'in' : z.final ? 'fail' : 'out') : 'out';
  scene.setHitbox(o.ball && store.prefs.showHitbox ? touching : null);
  scene.setOutline(touching);
}
const STATIC_GHOST: Vec3 = [-5.2, 0.6, 2];
/** A screen taller than it is wide: the panels stack at the top and the scene is pushed down. */
const UPRIGHT = matchMedia('(max-width: 860px) and (orientation: portrait)');
const upright = () => UPRIGHT.matches;
/** A phone held sideways: the menu list fills the left, so the cars move right (same test as the stylesheet). */
const SIDEWAYS = matchMedia('(max-height: 520px) and (orientation: landscape)');
const sideways = () => SIDEWAYS.matches;

let lastDt = 1 / 60;
function buildViews(): View[] {
  const views: View[] = [];
  if (review) {
    const v = review, q = reviewQuats(v);
    const gp = ghostPosition(v.setup, v.t);
    for (const [id, pq] of [['a', q.a], ['b', q.b]] as const) {
      views.push({ el: $(`rv-view-${id}`), cam: 'main', before: () => sceneState({ player: pq, ghost: { q: v.setup.target, pos: gp }, path: null, zone: { q: v.setup.target, pct: v.thresholdPct, err: angleBetweenDeg(pq, v.setup.target) } }) });
    }
    return views;
  }
  if (screen === 'menu' || screen === 'loading' || screen === 'summary') {
    views.push({ el: null, cam: 'menu', shiftX: sideways() ? 0.2 : 0, shiftY: upright() ? 0.3 : 0, before: () => sceneState({ player: stateQuat(showcase.state), ghost: { q: showcase.target, pos: [-4.8, 0, 0] } }) });
  } else if (screen === 'rings' && ringsCtx) {
    const f = ringsWorld.sync(ringsCtx.sim, ringsCtx.alpha, store.prefs.ringsCamera, spin, lastDt);
    views.push({
      el: null,
      cam: 'rings',
      shiftY: upright() ? 0.05 : 0,
      before: () => {
        sceneState({ env: false, player: f.playerQuat, playerPos: f.playerPos, ghost: null });
        scene.setRingsCamera(f.camPos, f.camLook, f.fov);
      },
    });
  } else if (round) {
    const r = round;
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
  } else if (screen === 'practice') {
    const a = prac.acc / DT;
    const q = qSlerp(stateQuat(prac.prev), stateQuat(prac.state), Math.min(1, a));
    const gpos: Vec3 = prac.side ? [0, 0, 5.6] : [-4.8, 0, 0];
    const cam: CamId = prac.side ? 'side' : 'practice';
    views.push({ el: null, cam, shiftY: upright() && !prac.collapsed ? 0.12 : 0, before: () => sceneState({ player: q, ghost: { q: prac.target, pos: gpos }, zone: { q: prac.target, pct: practicePct(), err: angleBetweenDeg(q, prac.target) } }) });
    const d = prac.demo;
    if (d) {
      const i = Math.min(d.run.ticks, Math.floor(d.t)) * STATE_SIZE, s = d.run.states;
      views.push({ el: $('p-demoview'), cam: 'thumb', before: () => sceneState({ env: false, player: [s[i], s[i + 1], s[i + 2], s[i + 3]], ghost: { q: prac.target, pos: [0, 0, 0] } }) });
    }
  }
  if (overlays[overlays.length - 1] === 'touch') {
    document.querySelectorAll<HTMLElement>('#overlay [data-skin]').forEach((el) => {
      views.push({ el, cam: 'ballpick', before: () => scene.previewBall(el.dataset.skin as BallSkin, spin * 0.7) });
    });
  }
  if (overlays[overlays.length - 1] === 'cars') {
    const q = qFromPYR(0, spin * 40, 0);
    document.querySelectorAll<HTMLElement>('#overlay [data-car]').forEach((el) => {
      views.push({ el, cam: 'preview', before: () => sceneState({ car: el.dataset.car as CarKind, env: false, player: q, ghost: null }) });
    });
  }
  return views;
}

function updateShowcase(dt: number) {
  const sc = showcase;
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

/** A label rides above the ball naming the part of the car to hit it with. */
function placeBallTag() {
  const el = document.getElementById('h-balltag');
  if (!el) return;
  const b = round?.setup.ball;
  const at = b && !review && !$('hud').hidden ? scene.ballAnchor() : null;
  el.hidden = !at;
  if (!at || !b) return;
  const text = t(`touch.${b.part}` as Key);
  if (el.textContent !== text) el.textContent = text;
  const hudBottom = ($('hud').firstElementChild?.getBoundingClientRect().bottom ?? 60) + 36; // label height and its arrow
  el.style.transform = `translate(-50%, -100%) translate(${Math.round(at.x)}px, ${Math.round(Math.max(hudBottom, at.y))}px)`;
  el.classList.toggle('ok', round!.phase === 'active' && round!.sim.errorDeg() <= thresholdDeg(round!.thresholdPct));
}

let last = 0;
function frame(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000 || 0);
  last = now;
  lastDt = dt || 1 / 60;
  spin += dt;
  const polled = controller.poll();
  if (awaitNeutral && isNeutral(polled)) awaitNeutral = false;
  raw = awaitNeutral ? { ...NEUTRAL_RAW } : polled;

  if (controller.took('pause')) {
    if (overlays.length) { if (!controller.capturing) closeOverlay(); }
    else if (review) closeReview();
    else if (screen === 'summary') $('summary').querySelector<HTMLElement>('[data-back]')?.click();
    else pause();
  }
  navigate();

  if (overlays.length) { raw = polled; updateSettingsDiag(); }
  else if (review) updateReview(dt);
  else if (screen === 'rings') updateRings(dt);
  else if (round) updateRound(dt);
  else if (screen === 'practice') updatePractice(dt);
  if (screen === 'menu' || screen === 'summary') { if (!store.prefs.reducedMotion) updateShowcase(dt); }
  controller.flushEdges();
  scene.setBoost(
    overlays.length || review
      ? false
      : screen === 'rings' && ringsCtx
        ? ringsCtx.sim.phase !== 'resetting' && ringsCtx.sim.state.boosting
        : round
          ? round.phase === 'active' && round.sim.boosting
          : screen === 'practice' && prac.boosting,
  ); // the review draws the same car twice (attempt and correction), so no flame there
  scene.render(buildViews());
  placeBallTag();
  requestAnimationFrame(frame);
}

// ---------- boot ----------
async function loadAll() {
  const bar = $('load-bar'), label = $('load-label'), err = $('load-error'), retry = $('load-retry');
  err.hidden = true; retry.hidden = true; bar.style.width = '0%';
  label.textContent = t('load.title');
  try {
    await scene.load((done, total, what) => {
      const pct = Math.round((100 * done) / total);
      bar.style.width = `${pct}%`;
      bar.parentElement!.setAttribute('aria-valuenow', String(pct));
      label.textContent = `${t('load.title')} · ${t(what === 'cars' ? 'load.cars' : 'load.arena')} ${done}/${total}`;
    });
    scene.setCar(store.prefs.car);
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
  scene = new Scene3D($<HTMLCanvasElement>('scene'));
  scene.motion = !store.prefs.reducedMotion;
  ringsWorld = new RingsWorld(scene.scene, scene.playerGroup);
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
  controller.onDisconnect = () => pause('pause.disc');
  controller.onChange = () => {
    const d = document.getElementById('menu-device');
    if (d && screen === 'menu') d.textContent = deviceLine(); else deviceLine();
    const topOv = overlays[overlays.length - 1];
    if ((topOv === 'settings' && !controller.capturing) || topOv === 'rings') renderOverlay();
    padKey = '';
  };
  requestAnimationFrame((n) => { last = n; requestAnimationFrame(frame); });
  loadAll();
}
