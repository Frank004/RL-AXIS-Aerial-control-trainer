/**
 * The Rings mode, whole, behind one door.
 *
 * Everything the rest of the app needs from Rings goes through the `RingsRuntime` made here:
 * the 3D world (rings-scene, rings-props, rings-themes), the views (rings-ui) and the run itself.
 * No other file under src/app imports those modules, and the app takes this one through a single
 * `import()` (rings/lazy.ts): everything here, and the simulation under core/rings, is fetched
 * after the menu is up. Elsewhere in src/app this file may be imported for its types only; a
 * value imported from it would put the whole mode back on the start-up path.
 *
 * The runtime does not navigate. It says when a run has finished and hands back views; the mode
 * coordinator (modes/rings.ts) decides which screen is shown.
 */
import type * as THREE from 'three';
import { FLIGHT, RL_SCALE, RingsSim, forwardSpeed, sideSpeed, wheelSteerAngle, type RingsCamera, type RingsConfig, type RingsMapId, type RingsMode, type RingsRoute } from '../../core/rings/index.ts';
import { applyDeadzone, type Effective } from '../../core/input.ts';
import { ringCamOn } from '../../core/rings/camera.ts';
import { RESET_CONFIRM_SEC, ResetConfirm } from '../../core/rings/reset-confirm.ts';
import { qRotate, type Quat, type Vec3 } from '../../core/math.ts';
import { touchdownIntensity, type CarSoundAction, type DriveAudioState } from '../audio.ts';
import type { LightRig } from '../light-rig.ts';
import type { SuspensionView, WheelState } from '../scene.ts';
import { controller } from '../controller.ts';
import { getLang, t } from '../i18n.ts';
import { store } from '../store.ts';
import { landingDustStrength } from './landing-dust.ts';
import { RingsWorld, type RingsCamSettings } from './rings-scene.ts';
import { worldKitAhead } from './rings-themes.ts';
import { setSceneryDetail } from './scenery-detail.ts';
import { mistShown, pictureOf } from '../picture.ts';
import type { TelemetryInput } from './dev-telemetry.ts';
import { renderRingsHud, renderRingsSetup, renderRingsSummary, resetReasonText, updateRingsHud, type RingsBannerState } from './rings-ui.ts';

/** Sky and fog of a Rings map, for the scene that draws it. */
export interface RingsTheme { bg: number; fogNear: number; fogFar: number; light: LightRig }
/** A finished course, as the summary shows it. */
export interface RingsRunResult { mapId: RingsMapId; elapsedSec: number; deaths: number; ringsPassed: number; mode: RingsMode; route: RingsRoute; ranked: boolean; isNewBest: boolean }
/** Where the car and the camera are this frame. */
export interface RingsFrame {
  playerPos: Vec3; playerQuat: Quat; susp?: SuspensionView; camPos: Vec3; camLook: Vec3; fov: number;
  /** This frame did some of the work of making a level: it took longer than drawing alone would. */
  building?: boolean;
  /** The light where the car is: the map's, or in the Gauntlet the blend of two worlds'. */
  light?: LightRig;
}
/** What the driving controls read this frame. */
/**
 * The engine in the air with the gas held (this game's values, from the owner's ear for the real
 * game): it revs for `revSec`, then drops over `fallSec` to an idle that keeps running.
 */
export const AIR_ENGINE = { revSec: 1, fallSec: 0.35, idle: 0.08 } as const;
/** How much of the throttle the engine still answers `airSec` after the wheels left: 1, then down to 0. */
export function airEngineRev(airSec: number): number {
  return Math.max(0, Math.min(1, 1 - (airSec - AIR_ENGINE.revSec) / AIR_ENGINE.fallSec));
}
let airSec = 0;

/** Development only (`?telemetry` on the dev server): the car's readout and run recording. */
let telemetry: ((sim: RingsSim, input: TelemetryInput) => void) | null = null;
if (import.meta.env.DEV && typeof location !== 'undefined' && new URLSearchParams(location.search).has('telemetry')) {
  void import('./dev-telemetry.ts').then((m) => { telemetry = m.makeTelemetry(); });
}

export interface RingsControls { gas: number; brake: number; jump: boolean; boost: number; handbrake: number }

/** The part of the 3D world the runtime uses. `RingsWorld` is the real one; tests pass a stand-in. */
export interface RingsWorldLike {
  setActive(on: boolean): void;
  setLowDetail(low: boolean): void;
  /** Shows or hides the far landscape (the player's setting). */
  setLandscape(on: boolean): void;
  /** Shows or hides the mist on the floor, in the maps that have it (the player's setting). */
  setMist(on: boolean): void;
  setRealistic(on: boolean): void;
  sync(sim: RingsSim, alpha: number, cameraMode: RingsCamera, timeSec: number, dtSec?: number, cam?: RingsCamSettings, look?: { x: number; y: number }): RingsFrame;
  dispose(): void;
}

/** Replaceable parts and callbacks. The app passes event hooks; tests may also stand in for sim/world. */
export interface RingsRuntimeParts {
  makeSim?: (cfg: RingsConfig) => RingsSim;
  makeWorld?: (scene: THREE.Scene) => RingsWorldLike;
  onRingHit?: (impactSpeed: number) => void;
  onCarAction?: (action: CarSoundAction, intensity?: number) => void;
  /** The car came down hard enough on a deck to raise dust, at a strength in (0, 1]. */
  onLanding?: (strength: number) => void;
}

export interface RingsRuntime {
  /** A run is in progress, or finished and not yet left. */
  readonly running: boolean;
  /** The map of the run in progress: the one it started on, whatever the setup says since. Null with no run. */
  readonly mapId: RingsMapId | null;
  /** The last finished course of this run, if it was finished. */
  readonly lastRun: RingsRunResult | null;
  /** Begin a run with the map, mode and start level chosen in the setup. */
  start(): void;
  /** Leave the run. */
  stop(): void;
  /** Show or hide the world. Returns the sky to draw it under, or null for the arena's own. */
  setActive(on: boolean): RingsTheme | null;
  /** The setup overlay (map, mode, start level). */
  setupView(o: { levelPickerOpen: boolean; backButton: Node }): DocumentFragment;
  /** The HUD of the run in progress, to be mounted; null with no run. Call `refreshHud` once mounted. */
  hudView(): DocumentFragment | null;
  refreshHud(): void;
  /** The completion card of the last finished course; null if there is none. */
  summaryView(navHint: string): DocumentFragment | null;
  /**
   * One frame of the run: reads the camera and reset presses, advances the simulation with the
   * stick and the driving controls, and updates the HUD. Returns the result on the frame the
   * course is finished, otherwise null.
   */
  update(dt: number, stick: Effective, controls: RingsControls): RingsRunResult | null;
  /** Put the car back on the current level's platform. */
  reset(): void;
  toggleCamera(): void;
  /** Car and camera for this frame. `lowDetail` drops the decorative clutter; `realistic` says the frame is drawn with the world's shadows. Null with no run. */
  frame(timeSec: number, dtSec: number, lowDetail: boolean, realistic?: boolean): RingsFrame | null;
  /** The boost flame is on. */
  boosting(): boolean;
  /** Whether to show the supersonic streaks off the rear wheels: supersonic with the wheels on something. */
  supersonic(): boolean;
  /** Ground driving telemetry for engine audio, or null when airborne / idle. */
  driving(): DriveAudioState | null;
  /** What the car's wheels do: front-wheel angle, rolling speed and rear-tyre smoke. Null with no run. */
  wheels(): WheelState | null;
  /** Free the world's own GPU resources and take it out of the scene. Models cached for the session stay. Idempotent. */
  dispose(): void;
}

/**
 * Sideways sliding speed (u/s) -> tyre squeal in [0, 1]. Steering at full lock slips the tyres by up to
 * 105 UU/s across the nose, so only a powerslide squeals: from 120 UU/s, fully at 700 (half a second into one).
 */
function slideAmount(sideUps: number): number {
  const uu = sideUps / RL_SCALE;
  return Math.min(1, Math.max(0, (uu - 120) / (700 - 120)));
}

interface RunCtx {
  sim: RingsSim; alpha: number; banner: RingsBannerState | null; bannerT: number; lastRun: RingsRunResult | null; throttle: number; steer: number; confirm: ResetConfirm;
  /**
   * The car's velocity in the air before a wheel was in reach (u/s). On a tilted landing the springs take most
   * of it before the wheels take the car, so the sim's record of the impact alone reads low.
   */
  fall: Vec3;
}

export function createRingsRuntime(scene: THREE.Scene, parts: RingsRuntimeParts = {}): RingsRuntime {
  const world: RingsWorldLike = parts.makeWorld ? parts.makeWorld(scene) : new RingsWorld(scene);
  const makeSim = parts.makeSim ?? ((cfg: RingsConfig) => new RingsSim(cfg));
  let ctx: RunCtx | null = null;
  let disposed = false;

  // What the camera reads from the controls, kept for the frames drawn between updates.
  let camHeld = false, camLatched = false, look = { x: 0, y: 0 };
  const releaseCamera = () => { camHeld = false; camLatched = false; look = { x: 0, y: 0 }; };
  const cameraNow = (): RingsCamera => (ringCamOn(store.prefs.ringCamMode, store.prefs.ringsCamera === 'beacon', camHeld, camLatched) ? 'beacon' : 'chase');
  const refreshHud = () => { if (ctx) updateRingsHud(ctx.sim, cameraNow(), ctx.banner); };
  /** The on-screen button. In hold mode it cannot be held, so it latches, and nothing is stored. */
  const toggleCamera = () => {
    if (store.prefs.ringCamMode === 'hold') { camLatched = !camLatched; return; }
    store.prefs.ringsCamera = store.prefs.ringsCamera === 'chase' ? 'beacon' : 'chase';
    store.savePrefs();
  };

  // The chosen map's models are made while its setup is on screen, so a run's first level does not wait for them.
  let ahead: { mapId: RingsMapId; off: () => void } | null = null;
  const makeAhead = (mapId: RingsMapId | null): void => {
    if (ahead?.mapId === mapId) return;
    ahead?.off();
    ahead = mapId && !disposed ? { mapId, off: worldKitAhead(mapId) } : null;
  };

  return {
    get running() { return !!ctx; },
    get mapId() { return ctx?.sim.mapId ?? null; },
    get lastRun() { return ctx?.lastRun ?? null; },

    start() {
      makeAhead(null); // whatever is left of them is made with the level
      setSceneryDetail(pictureOf(store.prefs).scenery); // a run keeps the scenery it begins with
      releaseCamera();
      const p = store.prefs;
      // Endless is the whole map from Level 1; the start level is for the level-by-level route.
      const startLevel = p.ringsRoute === 'endless' ? 1 : p.ringsStartLevel;
      ctx = { sim: makeSim({ mapId: p.ringsMap, mode: p.ringsMode, route: p.ringsRoute, startLevel, boostTank: p.ringsBoostTank }), alpha: 0, banner: null, bannerT: 0, lastRun: null, throttle: 0, steer: 0, confirm: new ResetConfirm(), fall: [0, 0, 0] };
    },
    stop() { ctx = null; },

    setActive(on) {
      world.setActive(on);
      return on && ctx ? RingsWorld.themeFor(ctx.sim.currentLevel) : null;
    },

    setupView(o) {
      const p = store.prefs;
      setSceneryDetail(pictureOf(p).scenery);
      makeAhead(p.ringsMap);
      return renderRingsSetup({
        mapId: p.ringsMap,
        mode: p.ringsMode,
        route: p.ringsRoute,
        startLevel: p.ringsStartLevel,
        boostTank: p.ringsBoostTank,
        levelPickerOpen: o.levelPickerOpen,
        best: store.ringsBest(p.ringsMode, p.ringsMap, p.ringsRoute),
        backButton: o.backButton,
      });
    },
    hudView() { return ctx ? renderRingsHud(ctx.sim.mapId, ctx.sim.mode, cameraNow(), ctx.sim.route) : null; },
    refreshHud,
    summaryView(navHint) {
      const r = ctx?.lastRun;
      return r ? renderRingsSummary({ ...r, best: store.ringsBest(r.mode, r.mapId, r.route), navHint }) : null;
    },

    update(dt, stick, controls) {
      if (!ctx) return null;
      const run = ctx;
      // The press is read in both modes, so none is left over for later.
      if (controller.took('ringsCam') && store.prefs.ringCamMode === 'toggle') toggleCamera();
      camHeld = controller.held('ringsCam');
      const stickLook = controller.freeLookStick(), lookDead = store.profile.freeLookDeadzone;
      look = { x: applyDeadzone(stickLook.x, lookDead), y: applyDeadzone(stickLook.y, lookDead) };
      // Reset by button or key asks first and resets on the second press: see ResetConfirm.
      run.confirm.tick(dt);
      if (controller.took('reset') && run.sim.phase !== 'resetting' && run.sim.phase !== 'finished') {
        if (run.confirm.press()) run.sim.triggerReset('manual');
        else {
          run.banner = { text: t('rings.resetAsk'), sub: t('rings.resetAsk.sub', controller.actionLabel('reset') ?? t('rings.hud.reset')), kind: 'ask' };
          run.bannerT = RESET_CONFIRM_SEC;
        }
      }
      const dodgeDeadzone = store.profile.dodgeDeadzone;
      run.throttle = Math.max(controls.gas, controls.brake);
      run.steer = Math.max(-1, Math.min(1, stick.ex));
      run.alpha = run.sim.advance(dt, () => ({
        pitch: stick.pitch,
        yaw: stick.yaw,
        roll: stick.roll,
        steer: stick.ex,
        stickY: stick.ey,
        gas: controls.gas,
        brake: controls.brake,
        jump: controls.jump,
        boost: controls.boost,
        handbrake: controls.handbrake,
        dodgeDeadzone,
      }));
      airSec = run.sim.state.grounded ? 0 : airSec + dt;
      telemetry?.(run.sim, { gas: controls.gas, brake: controls.brake, steer: stick.ex, jump: controls.jump, boost: controls.boost, handbrake: controls.handbrake });

      if (run.banner) {
        run.bannerT -= dt;
        if (run.bannerT <= 0) run.banner = null;
      }

      for (const ev of run.sim.drainEvents()) {
        if (ev.type === 'ring_hit') {
          parts.onRingHit?.(ev.impactSpeed);
        } else if (ev.type === 'jump_action') {
          const s = run.sim.state;
          const up = qRotate([s.rot[0], s.rot[1], s.rot[2], s.rot[3]], [0, 1, 0]);
          // Into the deck, not straight down: a car coming along a ramp falls without hitting it.
          const into = -(run.fall[0] * up[0] + run.fall[1] * up[1] + run.fall[2] * up[2]);
          if (ev.action === 'land' || ev.action === 'screech') {
            const fallUps = ev.action === 'land' ? Math.max(s.landImpactSpeed, into) : s.touchImpactSpeed;
            const v = ev.action === 'land' && s.landSeq > 0 ? s.vel : run.fall;
            const speedSq = v[0] * v[0] + v[1] * v[1] + v[2] * v[2];
            const tangSpeed = ev.action === 'land' && s.landSeq > 0 ? Math.sqrt(speedSq) : Math.sqrt(Math.max(0, speedSq - fallUps * fallUps));
            parts.onCarAction?.(ev.action, touchdownIntensity(fallUps, tangSpeed));
          } else {
            parts.onCarAction?.(ev.action);
          }
          // A landing that clears a level can put the car on the next one at once: that state has landed nowhere.
          if (ev.action === 'land' && s.landSeq > 0) {
            const strength = landingDustStrength(Math.max(s.landImpactSpeed, into), up[1]);
            if (strength > 0) parts.onLanding?.(strength);
          }
        } else if (ev.type === 'level_clear') {
          run.banner = { text: ev.title[getLang()], sub: t('rings.levelClear', ev.completedLevel), kind: 'pass' };
          run.bannerT = 2.4;
        } else if (ev.type === 'reset') {
          run.confirm.cancel();
          // Endless never drops a level: a death goes back to the last pad landed on.
          const dropped = run.sim.route !== 'endless' && run.sim.mode !== 'normal' && ev.nextLevel < run.sim.level + 1 && ev.reason !== 'manual';
          run.banner = {
            text: resetReasonText(ev.reason, run.sim.mapId),
            sub: t(dropped ? 'rings.resetSub.drop' : 'rings.resetSub.same', ev.nextLevel),
            kind: 'fail',
          };
          run.bannerT = 1.4;
        } else if (ev.type === 'finish') {
          const isNewBest = store.finishRings(ev.mode, ev.elapsedSec, ev.deaths, ev.ranked, ev.mapId, ev.route);
          run.lastRun = {
            mapId: ev.mapId, elapsedSec: ev.elapsedSec, deaths: ev.deaths, ringsPassed: run.sim.ringsPassed,
            mode: ev.mode, route: ev.route, ranked: ev.ranked, isNewBest,
          };
          releaseCamera();
          return run.lastRun;
        }
      }
      const now = run.sim.state;
      if (now.grounded) run.fall = [0, 0, 0];
      else if (now.wheels === 0) run.fall = [now.vel[0], now.vel[1], now.vel[2]];
      refreshHud();
      return null;
    },

    reset() { ctx?.sim.triggerReset('manual'); },
    toggleCamera() { toggleCamera(); refreshHud(); },

    frame(timeSec, dtSec, lowDetail, realistic = false) {
      if (!ctx) return null;
      world.setLowDetail(lowDetail); // already at the lowest resolutions: drop the decorative clutter too
      const p = store.prefs;
      world.setLandscape(p.landscape);
      world.setMist(mistShown(p, lowDetail));
      world.setRealistic(realistic);
      return world.sync(ctx.sim, ctx.alpha, cameraNow(), timeSec, dtSec, {
        fov: p.camFov, distance: p.camDistance, height: p.camHeight, angle: p.camAngle, stiffness: p.camStiffness,
        swivel: p.camSwivel, transition: p.camTransition, invertSwivel: p.camInvertSwivel,
      }, look);
    },
    boosting() { return !!ctx && ctx.sim.phase !== 'resetting' && ctx.sim.state.boosting; },
    // The streaks are a trail the tyres leave: only with the wheels on a pad, wall, curve or ceiling.
    supersonic() { return !!ctx && ctx.sim.phase === 'flying' && ctx.sim.supersonic.on && ctx.sim.state.grounded; },
    driving() {
      if (!ctx || ctx.sim.phase === 'resetting' || ctx.sim.phase === 'finished') return null;
      // In the air the engine still answers the throttle: it revs free, with no tyres on anything.
      if (!ctx.sim.state.grounded) {
        if (ctx.throttle < 0.05) return null;
        const rev = airEngineRev(airSec);
        const level = AIR_ENGINE.idle + (ctx.throttle - AIR_ENGINE.idle) * rev;
        return { active: true, speedRatio: level, throttle: level, airborne: true };
      }
      const v = ctx.sim.state.vel;
      const speedRatio = Math.min(1, Math.hypot(v[0], v[1], v[2]) / FLIGHT.maxThrottleSpeed);
      if (speedRatio < 0.02 && ctx.throttle < 0.05) return null;
      return { active: true, speedRatio, throttle: ctx.throttle, slide: slideAmount(sideSpeed(ctx.sim.state)) };
    },
    wheels() {
      if (!ctx) return null;
      const s = ctx.sim.state;
      if (ctx.sim.phase === 'resetting') return { steer: 0, speed: 0, grounded: s.grounded, smoke: 0 };
      const speed = forwardSpeed(s);
      // The front wheels show the angle the physics steers by; the rear tyres smoke as the squeal sounds.
      return {
        steer: wheelSteerAngle(Math.abs(speed), s.handbrakeVal) * ctx.steer,
        speed,
        grounded: s.grounded,
        smoke: s.grounded && ctx.sim.phase !== 'finished' ? slideAmount(sideSpeed(s)) : 0,
      };
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      ctx = null;
      makeAhead(null);
      world.dispose();
    },
  };
}
