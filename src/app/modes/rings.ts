/**
 * Rings as a mode of the app: asking for the mode's code when it is first opened, when a run
 * starts, what advances it each frame and where the player lands when the course is finished.
 * Everything Rings-specific is behind `S.rings` (rings/lazy.ts, then rings/index.ts); this file
 * only connects it to the screens.
 */
import { controller } from '../controller.ts';
import { mount } from '../dom.ts';
import { openOverlay, setScreen } from '../nav/screens.ts';
import type { RingsControls } from '../rings/index.ts';
import { S } from '../state.ts';
import { store } from '../store.ts';
import { navHint } from '../ui-views.ts';
import { $, focusFirst } from '../ui/dom-util.ts';
import { processInput, steerValue } from '../../core/input.ts';

/**
 * The setup overlay. The mode's code is fetched after the menu shows; if it is not in yet (or the
 * fetch failed), this asks for it and the overlay says so until it arrives.
 */
export function openRingsSetup() {
  void S.rings.load(true);
  openOverlay('rings');
}

export function startRings() {
  if (S.rings.state !== 'ready') return; // nothing to start: the setup overlay is still waiting for the mode
  S.round = null; S.match = null; S.review = null;
  S.rings.start();
  setScreen('rings');
  controller.flushEdges();
}

export function showRingsSummary() {
  if (!S.rings.lastRun) return;
  setScreen('summary');
  const view = S.rings.summaryView(navHint());
  if (view) mount($('summary'), view);
  focusFirst($('summary'));
}

/** Nothing pressed on the driving controls. */
export const NEUTRAL_DRIVE: RingsControls = { gas: 0, brake: 0, jump: false, boost: 0, handbrake: 0 };
/** The driving controls are let go: the same slack as `isNeutral` gives the triggers. */
export function driveNeutral(c: RingsControls): boolean {
  return c.gas < 0.2 && c.brake < 0.2 && !c.jump && c.boost < 0.2 && c.handbrake < 0.2;
}

/** `drive`: what the driving controls read this frame, already neutral while play waits for them to be let go. */
export function updateRings(dt: number, drive: RingsControls) {
  if (!S.rings.running) return;
  S.eff = processInput(S.raw, store.profile.tuning);
  // Rings reads `ex` for the ground steering only, which has its own sensitivity.
  const pr = store.profile;
  const ex = steerValue(S.raw.sx, pr.tuning.deadzone, pr.steeringSensitivity);
  if (S.rings.update(dt, { ...S.eff, ex }, drive)) showRingsSummary();
}
