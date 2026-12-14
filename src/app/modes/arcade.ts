/**
 * Matches and endless runs (plain and ball-touch): starting one, moving from round to round,
 * scoring a round when it ends, and saving the result. The simulation itself is core/roundsim.
 */
import { controller } from '../controller.ts';
import { resetGuide, guideRolls, updateGuide } from '../hints.ts';
import { t } from '../i18n.ts';
import { setScreen } from '../nav/screens.ts';
import { S } from '../state.ts';
import { store, type RunKind } from '../store.ts';
import { touchKind } from '../ui-views.ts';
import { renderResult, renderSummary } from '../ui/cards.ts';
import { show } from '../ui/dom-util.ts';
import { drawPad, renderHud, updateHud } from '../ui/hud.ts';
import { endlessLevel, rateInfinite, runOver } from '../../core/endless.ts';
import { processInput } from '../../core/input.ts';
import { SIM_VERSION, TICK_RATE, makeState, stateQuat } from '../../core/physics.ts';
import { Rng } from '../../core/rng.ts';
import { GENERATOR_VERSION, generateSession, nextWave } from '../../core/rounds.ts';
import { RoundSim, type RoundSetup } from '../../core/roundsim.ts';
import { ROUNDS_PER_MATCH, Scorer, matchPercent, type GuideMode } from '../../core/scoring.ts';
import { nextTouch } from '../../core/touch.ts';

/** The ticked air rolls changed: drop hints made with the old ones, and the rounds still to come in a match. */
export function applyRolls() {
  resetGuide(); S.prac.demo = null;
  const demoBtn = document.getElementById('p-demo');
  if (demoBtn) demoBtn.textContent = t('prac.demo');
  if (!S.match) return;
  S.match.rolls = guideRolls();
  const { spec, idx } = S.match;
  if (!S.match.endless) spec.rounds = [...spec.rounds.slice(0, idx + 1), ...generateSession(spec.seed, spec.level, ROUNDS_PER_MATCH, S.match.rolls, spec.seconds).rounds.slice(idx + 1)];
}

export function startMatch(seed?: number, seconds = store.prefs.timerSec) {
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
export function startEndless(touch = false) {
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
    record: store.endlessBest(p.guideMode, run), isNewRecord: false, rolls, endless: { rng, flash: null, misses: 0, levelUp: 0, rank: -1, touch, run, start: p.level, seconds, lives, rating: rateInfinite([], p.level) } };
  beginRound('arcade', first, first.thresholdPct);
  setScreen('arcade');
}

export function nextEndlessWave() {
  const m = S.match!, e = m.endless!, r = S.round!;
  m.scorer.level = m.spec.level; // each wave scores with the level it was played at
  const res = m.scorer.apply(m.idx, r.sim.finalErrorDeg);
  if (e.lives === 0) e.rating = rateInfinite(m.scorer.results, e.start);
  e.flash = { hit: res.hit, pct: res.pct, t: 0 };
  S.scene.ringFx(res.hit, store.prefs.reducedMotion);
  const b = r.setup.ball;
  if (b) {
    S.audio.playCarAction('bounce');
    if (!store.prefs.reducedMotion) S.scene.ballFx(res.hit, b.free ? { ...b, car: stateQuat(r.sim.state) } : b);
  }
  if (!res.hit && runOver(++e.misses, e.lives)) return showSummary();
  m.idx++;
  const level = endlessLevel(m.idx, e.start);
  if (level !== m.spec.level) { m.spec.level = level; e.levelUp = 2.4; }
  const w = e.touch ? nextTouch(e.rng, m.spec.level, r.sim.state, m.idx, m.rolls, store.profile.tuning, { free: e.run === 'touchFree', seconds: e.seconds }) : nextWave(e.rng, m.spec.level, r.sim.state, m.idx, m.rolls, store.profile.tuning, e.seconds);
  m.spec.rounds = [w]; // only the live wave is kept
  beginRound('arcade', w, w.thresholdPct);
  S.round!.phase = 'active';
}

export function beginRound(kind: 'arcade' | 'timed', setup: RoundSetup, thresholdPct: number) {
  S.round = { kind, setup, thresholdPct, sim: new RoundSim(setup, store.profile.tuning, true), phase: 'prep', t: 0, alpha: 0 };
  resetGuide();
  show('result', false);
  controller.flushEdges();
}

export function finishRound() {
  const r = S.round!;
  r.phase = 'result'; r.t = 0;
  const err = r.sim.finalErrorDeg;
  if (r.kind === 'arcade') r.result = S.match!.scorer.apply(S.match!.idx, err); // applied once per round
  else { const pct = matchPercent(err); r.result = { round: 0, errorDeg: err, pct, hit: pct >= r.thresholdPct, points: 0, bonus: 0, streak: 0 }; }
  S.scene.ringFx(r.result!.hit, store.prefs.reducedMotion);
  controller.holdNav();
  renderResult();
}

export function nextRound() {
  if (!S.match || !S.round || S.round.phase !== 'result' || S.round.t < 0.8) return;
  if (S.match.idx >= ROUNDS_PER_MATCH - 1) return showSummary();
  S.match.idx++;
  beginRound('arcade', S.match.spec.rounds[S.match.idx], S.match.spec.rounds[S.match.idx].thresholdPct);
}

export function retryRound() {
  if (!S.round || S.round.phase !== 'result' || S.round.t < 0.8) return;
  const setup = S.round.setup, threshold = S.round.thresholdPct;
  if (S.round.kind === 'arcade') {
    if (!S.match?.scorer.undo(S.match.idx)) return;
    beginRound('arcade', setup, threshold);
  } else beginRound('timed', setup, threshold);
  renderHud();
}

export function showSummary() {
  const m = S.match!;
  const sum = m.scorer.summary();
  const log = {
    date: new Date().toISOString(), seed: m.spec.seed, generator: GENERATOR_VERSION, simVersion: SIM_VERSION,
    level: m.spec.level, guideMode: m.mode, score: sum.score, bestStreak: sum.bestStreak, rounds: m.scorer.results.slice(-60), rolls: m.rolls, endless: !!m.endless, run: m.endless?.run, seconds: m.endless ? m.endless.seconds : m.spec.seconds, lives: m.endless?.lives, hits: sum.hits, poses: sum.rounds,
  };
  const ranked = !m.endless || m.endless.lives > 0; // infinite tries never take a place on the board: the run is rated on accuracy instead
  if (m.endless) { m.endless.rank = store.finishEndless(log, sum.rounds, ranked); m.isNewRecord = m.endless.rank === 0 && sum.score > 0; }
  else m.isNewRecord = store.finishSession(log);
  const board = m.endless ? store.endlessBoard(m.mode, m.endless.run) : [];
  S.round = null;
  setScreen('summary');
  renderSummary(m, sum, board, ranked);
}

export function updateRound(dt: number) {
  const r = S.round!;
  const mode: GuideMode | 'off' = r.kind === 'arcade' ? S.match!.mode : S.prac.guideOn ? 'learn' : 'off';
  if (r.phase === 'prep') {
    r.t += dt;
    S.eff = processInput(S.raw, store.profile.tuning);
    if (r.t >= 1.1) { r.phase = 'active'; r.t = 0; }
  } else if (r.phase === 'active' && S.awaitNeutral) {
    // Play resumed with something still held: the HUD asks to let go, and until then the round
    // waits with its clock stopped. Running it with dead inputs would only cost the player time.
    S.eff = processInput(S.raw, store.profile.tuning);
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
