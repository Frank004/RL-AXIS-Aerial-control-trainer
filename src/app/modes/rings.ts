/**
 * Rings as a mode of the app: when a run starts, what advances it each frame and where the
 * player lands when the course is finished. Everything Rings-specific is behind `S.rings`
 * (rings/index.ts); this file only connects it to the screens.
 */
import { controller } from '../controller.ts';
import { mount } from '../dom.ts';
import { setScreen } from '../nav/screens.ts';
import { S } from '../state.ts';
import { store } from '../store.ts';
import { navHint } from '../ui-views.ts';
import { $, focusFirst } from '../ui/dom-util.ts';
import { processInput } from '../../core/input.ts';

export function startRings() {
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

export function updateRings(dt: number) {
  if (!S.rings.running) return;
  S.eff = processInput(S.raw, store.profile.tuning);
  if (S.rings.update(dt, S.eff, controller.pollRingsControls())) showRingsSummary();
}
