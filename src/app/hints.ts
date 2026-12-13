/**
 * The hint the guide shows: which roll inputs it may suggest, when it is recomputed, how long an
 * instruction stays up, and the words for it. Shared by matches, free practice and the review.
 */
import { controller } from './controller.ts';
import { t } from './i18n.ts';
import { S, freshGuide } from './state.ts';
import { store } from './store.ts';
import { recommend, sameAction, type GuideAction, type GuidePhase, type RollSet } from '../core/guide.ts';
import { angleBetweenDeg, type Quat } from '../core/math.ts';
import { TICK_RATE, stateQuat, type RotState } from '../core/physics.ts';
import { LEVEL_CONFIG, hintLimits, type GuideMode } from '../core/scoring.ts';

export function resetGuide() { Object.assign(S.guide, freshGuide(), { ms: S.guide.ms }); }

/** Roll inputs the guide may suggest: the ones the player says they use, if the device in use has them bound. */
export function guideRolls(): RollSet {
  const b = controller.boundRolls(), u = store.prefs.rolls;
  return { left: b.left && u.left, right: b.right && u.right, mod: b.mod && u.mod };
}

/** Free practice uses the safe zone of the chosen difficulty. */
export const practicePct = () => LEVEL_CONFIG[store.prefs.level].thresholdPct;

export function updateGuide(tick: number, state: RotState, target: Quat, remaining: number | null, mode: GuideMode | 'off', thresholdPct: number) {
  const err = angleBetweenDeg(stateQuat(state), target);
  if (err < S.guide.bestErr - 1) { S.guide.bestErr = err; S.guide.lastImprove = tick; }
  if (tick >= S.guide.next) {
    const t0 = performance.now();
    const r = recommend(state, target, { tuning: store.profile.tuning, rolls: guideRolls(), ...hintLimits(thresholdPct), remainingTicks: remaining, prev: S.guide.shown, plan: S.guide.plan });
    S.guide.plan = r.plan;
    S.guide.ms = S.guide.ms * 0.9 + (performance.now() - t0) * 0.1; // measured apart from rendering
    S.guide.next = tick + 12; // about 10 times per second
    const urgent = remaining !== null && remaining < 36;
    const changed = !S.guide.shown || !sameAction(r.action, S.guide.shown);
    // keep an instruction on screen for at least 150 ms unless time is nearly up
    if (!changed || tick - S.guide.lastSwitch >= 18 || urgent || r.phase === 'hold') {
      if (changed) S.guide.lastSwitch = tick;
      S.guide.shown = r.action; S.guide.phase = r.phase;
    }
  }
  S.guide.visible = mode === 'learn' || (mode === 'brief' && (tick < S.guide.hintUntil || tick - S.guide.lastImprove > store.prefs.briefDelaySec * TICK_RATE));
}

export const ARROWS = ['→', '↗', '↑', '↖', '←', '↙', '↓', '↘'];

export function instruction(a: GuideAction, phase: GuidePhase, holdingRoll: boolean): string {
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
