/**
 * What the running app remembers between frames: which screen and overlays are up, the round,
 * match or review in progress, free practice, the hint being shown, and the last input read.
 *
 * One object, made new by every `initState`, so starting the app again never inherits a run.
 * This file holds data only: it imports types and the constructors of that data, never the DOM,
 * the renderer or another part of the app.
 */
import type { AudioApi } from './audio.ts';
import type { Scene3D } from './scene.ts';
import type { StickWidget } from './stick.ts';
import type { SettingsTab } from './ui-views.ts';
import type { RunKind } from './store.ts';
import type { Key } from './i18n.ts';
import type { LazyRings } from './rings/lazy.ts';
import type { Scope } from './lifecycle.ts';
import type { ScreenMode } from './screen-input.ts';
import type { LayoutItem } from './screen-layout.ts';
import { NEUTRAL_RAW, type Effective, type RawInput } from '../core/input.ts';
import { makeState, type RotState } from '../core/physics.ts';
import { makeBoost, type BoostState } from '../core/boost.ts';
import { qFromPYR, type Quat } from '../core/math.ts';
import type { InfiniteRating } from '../core/endless.ts';
import type { GuideMode, Level, RoundResult, Scorer } from '../core/scoring.ts';
import { POSE_LIBRARY, type SessionSpec } from '../core/rounds.ts';
import type { Rng } from '../core/rng.ts';
import type { RoundSim, Recording, RoundSetup } from '../core/roundsim.ts';
import { NEUTRAL_ACTION, type GuideAction, type GuidePhase, type GuidePlan, type GuidedRun, type RollSet } from '../core/guide.ts';

export type Screen = 'loading' | 'menu' | 'arcade' | 'summary' | 'practice' | 'rings';
export type OverlayId = 'pause' | 'settings' | 'cars' | 'credits' | 'touch' | 'rings' | 'layout';

/** The round being played: one pose of a match, one wave of an endless run, or a timed practice attempt. */
export interface RoundCtx {
  kind: 'arcade' | 'timed';
  setup: RoundSetup; thresholdPct: number;
  sim: RoundSim; phase: 'prep' | 'active' | 'result'; t: number; alpha: number;
  result?: RoundResult;
}
/** A finished round being replayed next to the guide's correction from `branchStart`. */
export interface ReviewCtx {
  rec: Recording; setup: RoundSetup; thresholdPct: number; rolls: RollSet;
  branchStart: number; branch: GuidedRun; t: number; playing: boolean; speed: number;
}
/** Extra state of an endless or ball-touch run. */
export interface EndlessCtx {
  rng: Rng; flash: { hit: boolean; pct: number; t: number } | null; misses: number; levelUp: number; rank: number;
  touch: boolean; run: RunKind; start: Level; seconds: number; lives: number;
  /** Set for the whole run. With infinite tries (`lives === 0`) the HUD and the summary read this instead of the score. */
  rating: InfiniteRating;
}
/** A ten-round match, or an endless run when `endless` is set. */
export interface MatchCtx {
  spec: SessionSpec; scorer: Scorer; idx: number; mode: GuideMode; record: number; isNewRecord: boolean; rolls: RollSet;
  endless?: EndlessCtx;
}
/** Free practice: the car the player turns, the target pose and the panel's switches. */
export interface PracticeState {
  state: RotState; prev: RotState; acc: number; tick: number;
  pyr: [number, number, number]; target: Quat;
  guideOn: boolean; side: boolean; demoSpeed: number; estTicks: number; collapsed: boolean;
  boost: BoostState; boosting: boolean;
  demo: { run: GuidedRun; t: number } | null;
  /** Diagnostics recording: samples are taken in the practice update, there is no loop of its own. */
  cal: { samples: unknown[]; started: string } | null;
}
/** The car that turns by itself behind the menu. */
export interface ShowcaseState { state: RotState; target: Quat; tick: number; act: GuideAction; until: number; settled: number; seed: number }
/** The hint on screen and the bookkeeping that decides when it may change. */
export interface GuideState {
  shown: GuideAction | null; phase: GuidePhase; lastSwitch: number; next: number;
  visible: boolean; hintUntil: number; bestErr: number; lastImprove: number; ms: number; plan: GuidePlan | null;
}

/** The scene as the app uses it: every public member of `Scene3D`, so a test can stand in for the renderer. */
export type SceneApi = Pick<Scene3D, keyof Scene3D>;

export interface AppState {
  /** Lifetime of this run of the app: its listeners, frames and timers end with it. */
  scope: Scope;
  scene: SceneApi;
  /** Game sound effects (boost loop and ring collisions). */
  audio: AudioApi;
  /** The Rings mode: its world, its run and its views, fetched when first needed. See rings/lazy.ts. */
  rings: LazyRings;
  screen: Screen;
  overlays: OverlayId[];
  settingsTab: SettingsTab;
  /** The layout editor: which play it arranges, and the control its size slider is for. */
  layout: { mode: ScreenMode; pick: LayoutItem | 'all' };
  pauseReason: Key | null;
  /** Set when play resumes: inputs read as neutral until the player lets go of everything. */
  awaitNeutral: boolean;
  raw: RawInput;
  eff: Effective;
  round: RoundCtx | null;
  review: ReviewCtx | null;
  match: MatchCtx | null;
  /** Seconds since start, for things that just turn (car and ball previews). */
  spin: number;
  /** Stick instruments, made when their canvas is rendered. */
  padStick: StickWidget | null;
  diagStick: StickWidget | null;
  demoStick: StickWidget | null;
  revSticks: [StickWidget, StickWidget] | null;
  /** What the pad panel shows now: it is rebuilt only when this changes. */
  padKey: string;
  /** Which overlay is drawn, so re-rendering the same one keeps focus and scroll. */
  overlayShown: string;
  ringsLevelOpen: boolean;
  prac: PracticeState;
  showcase: ShowcaseState;
  guide: GuideState;
  /** Clears the entrance animation classes of the screen that just came in. */
  enterTimer: ReturnType<typeof setTimeout> | undefined;
  /** Time of the previous frame and its length in seconds. */
  lastFrame: number;
  lastDt: number;
}

export const IDENT: Quat = [0, 0, 0, 1];

export function freshGuide(): GuideState {
  return { shown: null, phase: 'rotate', lastSwitch: -999, next: 0, visible: false, hintUntil: -1, bestErr: 999, lastImprove: 0, ms: 0, plan: null };
}

function freshState(scope: Scope, scene: SceneApi, rings: LazyRings, audio: AudioApi): AppState {
  const pyr: [number, number, number] = [...POSE_LIBRARY[0].pyr];
  return {
    scope, scene, audio, rings,
    screen: 'loading',
    overlays: [],
    settingsTab: 'gameplay',
    layout: { mode: 'drive', pick: 'all' },
    pauseReason: null,
    awaitNeutral: false,
    raw: { ...NEUTRAL_RAW },
    eff: { pitch: 0, yaw: 0, roll: 0, ex: 0, ey: 0 },
    round: null, review: null, match: null,
    spin: 0,
    padStick: null, diagStick: null, demoStick: null, revSticks: null,
    padKey: '',
    overlayShown: '',
    ringsLevelOpen: false,
    prac: {
      state: makeState(), prev: makeState(), acc: 0, tick: 0,
      pyr, target: qFromPYR(...pyr),
      guideOn: true, side: false, demoSpeed: 0.5, estTicks: 0, collapsed: false,
      boost: makeBoost(), boosting: false,
      demo: null, cal: null,
    },
    showcase: { state: makeState(), target: qFromPYR(30, 20, 40), tick: 0, act: NEUTRAL_ACTION, until: 0, settled: 0, seed: 1 },
    guide: freshGuide(),
    enterTimer: undefined,
    lastFrame: 0,
    lastDt: 1 / 60,
  };
}

/**
 * The state of the running app. It exists from `initState` (the first thing the app does when it
 * starts) until the next one; nothing reads it before that, because nothing runs before that.
 */
export let S!: AppState;

/** Start from nothing: called once per app start, with the scope, the scene, the Rings mode and the audio engine that start made. */
export function initState(scope: Scope, scene: SceneApi, rings: LazyRings, audio: AudioApi): AppState {
  S = freshState(scope, scene, rings, audio);
  return S;
}
