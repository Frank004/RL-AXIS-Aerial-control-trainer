/** Review of a finished round: playback of the recording, and the guide's correction from any tick. */
import { guideRolls } from '../hints.ts';
import { t } from '../i18n.ts';
import { S, type ReviewCtx } from '../state.ts';
import { $, show, focusFirst } from '../ui/dom-util.ts';
import { renderReview, drawReview } from '../ui/review-panel.ts';
import { simulateGuided, type GuidedRun } from '../../core/guide.ts';
import { qSlerp, type Quat } from '../../core/math.ts';
import { STATE_SIZE, TICK_RATE } from '../../core/physics.ts';
import { hintLimits } from '../../core/scoring.ts';

export function openReview() {
  const r = S.round!;
  // The correction uses the roll inputs the round was built for, not whatever device was touched last.
  const rolls = r.kind === 'arcade' && S.match ? S.match.rolls : guideRolls();
  const v = { rec: r.sim.rec, setup: r.setup, thresholdPct: r.thresholdPct, rolls, branchStart: 0 };
  S.review = { ...v, branch: branchFrom(v), t: 0, playing: false, speed: 0.5 };
  renderReview(S.review);
}

/** The guide's own run from `branchStart` to contact: the same core simulator, starting from the recorded orientation and angular velocity at that tick. */
export function branchFrom(v: Pick<ReviewCtx, 'rec' | 'setup' | 'thresholdPct' | 'rolls' | 'branchStart'>): GuidedRun {
  const left = v.rec.length - v.branchStart;
  return simulateGuided(v.rec.stateAt(v.branchStart), v.setup.target, left, { tuning: v.rec.meta.tuning, rolls: v.rolls, clocked: true, ...hintLimits(v.thresholdPct) });
}

/** Start the correction from the tick on screen. */
export function branchFromHere() {
  const v = S.review!;
  v.branchStart = Math.min(v.rec.length - 1, Math.floor(v.t));
  v.branch = branchFrom(v);
}

export function closeReview() {
  S.review = null;
  show('review', false); show('hud', true); show('padpanel', true); show('result', true);
  focusFirst($('result'));
}

export function branchQuat(v: ReviewCtx, tick: number): Quat {
  const i = Math.max(0, Math.min(v.branch.ticks, tick - v.branchStart)) * STATE_SIZE;
  const s = v.branch.states;
  return [s[i], s[i + 1], s[i + 2], s[i + 3]];
}

export function reviewQuats(v: ReviewCtx): { a: Quat; b: Quat } {
  const t0 = Math.floor(v.t), f = v.t - t0, t1 = Math.min(v.rec.length, t0 + 1);
  const a = qSlerp(v.rec.quatAt(t0), v.rec.quatAt(t1), f);
  const b = v.t <= v.branchStart ? a : qSlerp(branchQuat(v, t0), branchQuat(v, t1), f);
  return { a, b };
}

export function updateReview(dt: number) {
  const v = S.review!;
  const moved = v.playing;
  if (v.playing) {
    v.t += dt * TICK_RATE * v.speed;
    if (v.t >= v.rec.length) { v.t = v.rec.length; v.playing = false; }
  }
  drawReview(v, reviewQuats(v), moved);
}

export function stepReview(d: number) {
  const v = S.review!;
  v.playing = false; $('rv-play').textContent = t('rev.play');
  v.t = Math.max(0, Math.min(v.rec.length, Math.floor(v.t) + d));
  $<HTMLInputElement>('rv-time').value = String(v.t);
}
