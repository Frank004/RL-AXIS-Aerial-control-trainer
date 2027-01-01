/**
 * One frame: read the input, let the menus and the mode in play advance, then draw.
 * The order of the steps is the order they have always run in.
 */
import { controller } from './controller.ts';
import { updateRound } from './modes/arcade.ts';
import { updatePractice } from './modes/practice.ts';
import { closeReview, updateReview } from './modes/review.ts';
import { NEUTRAL_DRIVE, driveNeutral, updateRings } from './modes/rings.ts';
import { updateShowcase } from './modes/showcase.ts';
import { navigate } from './nav/pad-nav.ts';
import { closeOverlay, pause } from './nav/screens.ts';
import { buildViews } from './render-views.ts';
import type { ScreenMode } from './screen-input.ts';
import { S } from './state.ts';
import { store } from './store.ts';
import { $ } from './ui/dom-util.ts';
import { placeBallTag } from './ui/hud.ts';
import { syncScreenControls } from './ui/screen-controls.ts';
import { updateSettingsDiag } from './ui/overlays.ts';
import { NEUTRAL_RAW, isNeutral } from '../core/input.ts';

/** Which on-screen controls the screen in front calls for: none over a menu, a review or a result. */
function screenMode(): ScreenMode | null {
  if (S.overlays.length || S.review) return null;
  if (S.screen === 'rings') return S.rings.running ? 'drive' : null;
  if (S.round) return S.round.phase === 'result' ? null : 'air';
  return S.screen === 'practice' ? 'air' : null;
}

function frame(now: number) {
  const dt = Math.min(0.1, (now - S.lastFrame) / 1000 || 0);
  S.lastFrame = now;
  S.lastDt = dt || 1 / 60;
  S.spin += dt;
  const polled = controller.poll();
  // Gas, brake and jump are not part of the stick-and-rolls input: in Rings they are read here,
  // so they wait for neutral like everything else and a button held through a pause does not act.
  const drive = S.screen === 'rings' ? controller.pollRingsControls() : null;
  if (S.awaitNeutral && isNeutral(polled) && (!drive || driveNeutral(drive))) S.awaitNeutral = false;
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
  else if (S.screen === 'rings') updateRings(dt, drive && !S.awaitNeutral ? drive : NEUTRAL_DRIVE);
  else if (S.round) updateRound(dt);
  else if (S.screen === 'practice') updatePractice(dt);
  if (S.screen === 'menu' || S.screen === 'summary') { if (!store.prefs.reducedMotion) updateShowcase(dt); }
  controller.flushEdges();
  const boosting = S.overlays.length || S.review
    ? false
    : S.screen === 'rings' && S.rings.running
      ? S.rings.boosting()
      : S.round
        ? S.round.phase === 'active' && S.round.sim.boosting
        : S.screen === 'practice' && S.prac.boosting; // the review draws the same car twice (attempt and correction), so no flame there
  const driving = S.overlays.length || S.review || S.screen !== 'rings' || !S.rings.running ? null : S.rings.driving();
  S.scene.setBoost(boosting);
  S.scene.setSupersonic(!S.overlays.length && !S.review && S.screen === 'rings' && S.rings.running && S.rings.supersonic());
  // The wheels hold their pose through a pause; any other screen gets them back straight.
  S.scene.setWheels(S.review || S.screen !== 'rings' || !S.rings.running ? null : S.rings.wheels(), S.overlays.length ? 0 : S.lastDt);
  S.audio.setBoost(boosting);
  S.audio.setDrive(driving);
  // The map's background air plays only while a run is on screen and nothing covers it. It is the
  // map the run started on: the setup can be opened from the pause and left on another one.
  S.audio.setAmbient(S.overlays.length || S.review || S.screen !== 'rings' ? null : S.rings.mapId);
  S.scene.render(buildViews());
  placeBallTag();
  syncScreenControls(screenMode());
  S.scope.frame(frame);
}

/** Start the frame loop of this run of the app. It ends when the app's scope is disposed. */
export function startLoop() {
  S.scope.frame((n) => { S.lastFrame = n; S.scope.frame(frame); });
}
