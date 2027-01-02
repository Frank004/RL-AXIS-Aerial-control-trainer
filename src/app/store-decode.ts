/**
 * Shapes, defaults and decoders of everything the app keeps in localStorage.
 *
 * Stored text is untrusted: it may be corrupt, hand-edited, written by an older build or by another
 * page on the same origin. Every decoder takes `unknown` and rebuilds its section from scratch,
 * reading only the properties it knows. Nothing parsed is ever spread or copied wholesale, so unknown
 * keys (`__proto__`, `constructor`, `prototype` included) cannot reach the app state.
 *
 * A setting that is missing or invalid takes its default and the valid ones are kept. List entries
 * (sessions, board rows, records) have no sensible default, so an invalid one is dropped.
 */
import { DEFAULT_TUNING, type InputTuning } from '../core/input.ts';
import { GUIDE_MODES, LEVELS, type GuideMode, type Level, type RoundResult } from '../core/scoring.ts';
import { ENDLESS_BOARD_SIZE, ENDLESS_LIVES, ENDLESS_LIVES_OPTIONS, type BoardEntry } from '../core/endless.ts';
import { TIMER_SECONDS } from '../core/rounds.ts';
import { RINGS_CAMERAS, RINGS_MAPS, RINGS_MODES, RINGS_ROUTES, type RingsCamera, type RingsMapId, type RingsMode, type RingsRoute } from '../core/rings/constants.ts';
import { RING_CAM_MODES, type RingCamMode } from '../core/rings/camera.ts';
import type { RollSet } from '../core/guide.ts';
import { LAYOUT_ITEMS, LAYOUT_KEYS, SIZE_LIMITS, defaultSizes, type ScreenLayout, type ScreenSizes } from './screen-layout.ts';
import { SCENERY_DETAILS, type SceneryDetail } from './rings/scenery-detail.ts';
import type { Lang } from './i18n.ts';
import type { CarKind } from './cars.ts';

export type PadBinding = { kind: 'button'; index: number } | { kind: 'axis'; index: number; dir: 1 | -1 } | null;
export type ActionId = 'rollLeft' | 'rollRight' | 'airRoll' | 'boost' | 'gas' | 'brake' | 'jump' | 'handbrake' | 'pause' | 'hint' | 'reset';
export const ACTIONS: ActionId[] = ['rollLeft', 'rollRight', 'airRoll', 'boost', 'gas', 'brake', 'jump', 'handbrake', 'pause', 'hint', 'reset'];
/** Actions that never act at the same time, so one button can hold both without a warning: the handbrake works on the ground, the rolls in the air. */
export const SHARED_ACTIONS: readonly (readonly [ActionId, ActionId])[] = [['handbrake', 'airRoll'], ['handbrake', 'rollLeft'], ['handbrake', 'rollRight']];

export const PROFILE_VERSION = 1;
export interface Profile {
  version: number;
  tuning: InputTuning;
  /** Stick magnitude threshold that turns a 2nd jump into a directional flip/dodge (0.1..0.95, RL default 0.5). */
  dodgeDeadzone: number;
  /** Rings ground steering, apart from the aerial sensitivity. */
  steeringSensitivity: number;
  /** Right-stick travel ignored by the Rings free look. */
  freeLookDeadzone: number;
  axisX: number; axisY: number;
  pad: Record<ActionId, PadBinding>;
  keys: Record<ActionId, string | null>;
}
export function defaultProfile(): Profile {
  return {
    version: PROFILE_VERSION,
    tuning: { ...DEFAULT_TUNING },
    dodgeDeadzone: 0.5,
    steeringSensitivity: 1,
    freeLookDeadzone: 0.1,
    axisX: 0, axisY: 1,
    // Standard RL-friendly mapping (every action remappable in Settings › Controls):
    // 2=X/□, 1=B/○, 4=LB/L1, 5=RB/R1 (boost), 7=RT/R2 (gas), 6=LT/L2 (brake), 0=A/✕ (jump), 9=Menu, 3=Y/△, 8=View/Share (reset the try in Rings).
    // The handbrake shares the Air Roll button, as in Rocket League: it works on the ground, the roll in the air.
    pad: {
      rollLeft: { kind: 'button', index: 2 },
      rollRight: { kind: 'button', index: 1 },
      airRoll: { kind: 'button', index: 4 },
      boost: { kind: 'button', index: 5 },
      gas: { kind: 'button', index: 7 },
      brake: { kind: 'button', index: 6 },
      jump: { kind: 'button', index: 0 },
      handbrake: { kind: 'button', index: 4 },
      pause: { kind: 'button', index: 9 },
      hint: { kind: 'button', index: 3 },
      reset: { kind: 'button', index: 8 },
    },
    keys: {
      rollLeft: 'KeyQ',
      rollRight: 'KeyE',
      airRoll: 'ShiftLeft',
      boost: 'KeyF',
      gas: 'KeyW',
      brake: 'KeyS',
      jump: 'Space',
      handbrake: 'ShiftLeft',
      pause: 'Escape',
      hint: 'KeyH',
      reset: 'KeyR',
    },
  };
}

export interface Prefs {
  lang: Lang; car: CarKind; level: Level; guideMode: GuideMode;
  reducedMotion: boolean; sound: boolean; autoAdvance: boolean; briefDelaySec: number; practiceArrivalSec: number;
  /** Roll inputs the player actually uses; hints and generated rounds stick to these. */
  rolls: RollSet;
  /** Draw the see-through safe zone box around the car. */
  zoneBox: boolean;
  /** Ball touches: show the ghost car (full pose) or only the ball with its painted contact zone. */
  touchGhost: boolean;
  /** Every mode: seconds per pose; 0 keeps each difficulty's own time. */
  timerSec: number;
  /** Ball touches: draw the car's hitbox. Off by default. */
  showHitbox: boolean;
  /** Cast shadow, surface roughness and fine scenery detail. Off draws the lighter version a struggling machine falls back to. */
  effects: boolean;
  /** Rings: ambient occlusion, bloom and the scenery's shadows over the picture. For a machine with a graphics card; off by default. */
  realistic: boolean;
  /** The far landscape of the Rings maps: the land round a course and the rows on the horizon. Off for a lighter picture. */
  landscape: boolean;
  /** How finely the Rings maps' scenery is made; null, as the device is advised (picture.ts). */
  scenery: SceneryDetail | null;
  /** Mist on the floor of the Rings maps that have it; null, as the device is advised. */
  mist: boolean | null;
  /** Where the stick guide sits while playing. An upright phone always uses the bottom; a sideways one always uses a side. */
  guidePos: GuidePos;
  /** The stick and buttons drawn over the game for touch screens. Off by default. */
  screenControls: boolean;
  /** The way the on-screen Air Roll button rolls. */
  screenRoll: ScreenRoll;
  /** The on-screen controls mirrored for a left-handed player: stick on the right, buttons on the left. */
  screenMirror: boolean;
  /** Where the player moved the on-screen controls; empty while all are in their factory places. */
  screenLayout: ScreenLayout;
  /** How big each on-screen control is, 1 being the factory size. */
  screenSizes: ScreenSizes;
  /** What is printed on the ball's hexagons. */
  ballSkin: BallSkin;
  /** Endless runs and ball touches: misses that end the run, or 0 to keep going until the player stops. */
  endlessLives: number;
  /** Rings mode settings. */
  ringsMap: RingsMapId;
  ringsMode: RingsMode;
  /** Level by level, or the 20 levels joined into one Endless run. */
  ringsRoute: RingsRoute;
  ringsCamera: RingsCamera;
  ringsStartLevel: number;
  /** The boost is spent and refilled at every ring. Off by default: infinite boost. */
  ringsBoostTank: boolean;
  /** Rings camera, in Rocket League's own settings and units (see `CAM_LIMITS`). */
  camFov: number;
  camDistance: number;
  camHeight: number;
  camAngle: number;
  camStiffness: number;
  camSwivel: number;
  camTransition: number;
  camInvertSwivel: boolean;
  /** The ring camera button switches it, or holds it on. */
  ringCamMode: RingCamMode;
}
/** The Rings camera settings: Rocket League's ranges and its factory values. */
export const CAM_KEYS = ['camFov', 'camDistance', 'camHeight', 'camAngle', 'camStiffness', 'camSwivel', 'camTransition'] as const;
export type CamKey = (typeof CAM_KEYS)[number];
export const CAM_LIMITS: Record<CamKey, { min: number; max: number; step: number; def: number }> = {
  /** Field of view, degrees across the screen. */
  camFov: { min: 60, max: 110, step: 1, def: 90 },
  /** How far behind the car, in the game's units (uu). */
  camDistance: { min: 100, max: 400, step: 10, def: 270 },
  /** How far above the car, uu. */
  camHeight: { min: 40, max: 200, step: 10, def: 100 },
  /** Tilt of the view, degrees: negative looks down on the car. */
  camAngle: { min: -15, max: 0, step: 1, def: -3 },
  /** 0 lets the camera fall back as the car speeds up, 1 holds it at its distance. */
  camStiffness: { min: 0, max: 1, step: 0.05, def: 0 },
  /** How fast the free look swings. */
  camSwivel: { min: 1, max: 10, step: 0.1, def: 2.5 },
  /** How fast the view moves between the car camera and the ring camera. */
  camTransition: { min: 1, max: 2, step: 0.1, def: 1 },
};
/** Every camera setting at its factory value: the "Default" camera preset. */
export const defaultCamPrefs = () => ({
  ...(Object.fromEntries(CAM_KEYS.map((k) => [k, CAM_LIMITS[k].def])) as Record<CamKey, number>),
  camInvertSwivel: false,
  ringCamMode: 'toggle' as RingCamMode,
});
/** Whether every camera setting is at its factory value; otherwise the preset reads "Custom". */
export function isDefaultCam(p: Prefs): boolean {
  const d = defaultCamPrefs();
  return (Object.keys(d) as (keyof typeof d)[]).every((k) => p[k] === d[k]);
}
/** Ball skins: the classic white ball, or a flag on every hexagon. */
export const BALL_SKINS = ['classic', 'pr', 'us'] as const;
export type BallSkin = (typeof BALL_SKINS)[number];
export const GUIDE_POS = ['left', 'bottom', 'right'] as const;
export type GuidePos = (typeof GUIDE_POS)[number];
export const SCREEN_ROLLS = ['left', 'right'] as const;
export type ScreenRoll = (typeof SCREEN_ROLLS)[number];
/** Runs that keep a top-score board. Touches without the ghost are judged by another rule, so they have their own. */
export type RunKind = 'endless' | 'touch' | 'touchFree';
export const RUN_KINDS: readonly RunKind[] = ['endless', 'touch', 'touchFree'];
export const defaultPrefs = (): Prefs => ({
  lang: 'en', car: 'rally', level: 'easy', guideMode: 'learn',
  reducedMotion: typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches,
  sound: true, autoAdvance: false, briefDelaySec: 1.5, practiceArrivalSec: 3,
  rolls: { left: true, right: true, mod: true }, zoneBox: false, touchGhost: true, timerSec: 0, guidePos: 'right', screenControls: false, screenRoll: 'left', screenMirror: false, screenLayout: {}, screenSizes: defaultSizes(), showHitbox: false, effects: true, realistic: false, landscape: true, scenery: null, mist: null, ballSkin: 'classic', endlessLives: ENDLESS_LIVES,
  ringsMap: 'beach', ringsMode: 'normal', ringsRoute: 'course', ringsCamera: 'chase', ringsStartLevel: 1, ringsBoostTank: false,
  ...defaultCamPrefs(),
});

export interface RecordEntry { score: number; date: string; seed: number }
export interface SessionLog {
  date: string; seed: number; generator: string; simVersion: string; level: Level; guideMode: GuideMode;
  score: number; bestStreak: number; rounds: RoundResult[]; rolls?: RollSet; endless?: boolean; run?: RunKind; seconds?: number;
  /** Endless runs: tries the run had, 0 for infinite. An infinite run is rated on accuracy, not score. */
  lives?: number;
  /** Hits and poses of the whole run: `rounds` keeps only the last 60, so a long run's accuracy comes from these. */
  hits?: number; poses?: number;
}
export interface RingsBest { timeSec: number; deaths: number; date: string }
export type Boards = Partial<Record<GuideMode, BoardEntry[]>>;
export interface Stats { records: Record<string, RecordEntry>; sessions: SessionLog[]; endless: Boards; touch: Boards; touchFree: Boards; rings: Record<string, RingsBest> }
export const defaultStats = (): Stats => ({ records: {}, sessions: [], endless: {}, touch: {}, touchFree: {}, rings: {} });

// ---- Limits ----
// Product limits: the same numbers the settings screen and the game enforce when the player edits a value.
export const LIMITS = {
  /** Settings › Controls sliders. */
  sensitivity: { min: 0.5, max: 5 },
  deadzone: { min: 0, max: 0.5 },
  dodgeDeadzone: { min: 0.1, max: 0.95 },
  freeLookDeadzone: { min: 0, max: 0.5 },
  /** Settings number boxes. */
  briefDelaySec: { min: 0.5, max: 5 },
  practiceArrivalSec: { min: 1, max: 10 },
  /** Every Rings world has 20 levels; the level picker clamps to the same range. */
  ringsStartLevel: { min: 1, max: 20 },
  /** Latest sessions kept. */
  sessions: 30,
  /** Round results kept per session: the game logs the last 60 of a run. */
  sessionRounds: 60,
  /** Rows of a top-score board. */
  board: ENDLESS_BOARD_SIZE,
  // Storage bounds: the product sets no maximum for these, so they are only kept sane.
  /** Highest gamepad button or axis index accepted. Real pads report far fewer. */
  padIndex: 63,
  /** Longest `KeyboardEvent.code` accepted (the longest standard ones are under 20 characters). */
  keyCode: 32,
  /** Longest stored date or version label. */
  text: 64,
} as const;

/** Values `timerSec` can take: 0 (each difficulty's own time) or one of the timer buttons. */
const TIMER_VALUES: readonly number[] = [0, ...TIMER_SECONDS];
const LIVES_VALUES: readonly number[] = ENDLESS_LIVES_OPTIONS;
// `Record<Union, true>` makes the compiler reject these lists the day a language or car is added and not listed here.
// (The lists live here because importing the i18n or car modules would pull the DOM and three.js into the store.)
const LANG_SET: Record<Lang, true> = { en: true, es: true };
const CAR_SET: Record<CarKind, true> = { rally: true, box: true };
export const LANGS = Object.keys(LANG_SET) as Lang[];
export const CAR_KIND_IDS = Object.keys(CAR_SET) as CarKind[];
/** `KeyboardEvent.code` values are plain ASCII letters and digits ("KeyQ", "ShiftLeft", "Digit1", "F5"). */
const KEY_CODE = /^[A-Za-z0-9]+$/;

// ---- Primitive readers ----
type Obj = Record<string, unknown>;
const hasOwn = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
/** A plain JSON object: not null, not an array. */
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
/** Own property only, so nothing inherited from a prototype is ever read as stored data. */
const get = (o: Obj, k: string): unknown => (hasOwn(o, k) ? o[k] : undefined);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const inRange = (v: unknown, min: number, max: number): v is number => isNum(v) && v >= min && v <= max;
const isIndex = (v: unknown, max: number): v is number => isNum(v) && Number.isInteger(v) && v >= 0 && v <= max;
const isText = (v: unknown, max: number = LIMITS.text): v is string => typeof v === 'string' && v.length > 0 && v.length <= max;
const oneOf = <T>(list: readonly T[], v: unknown): v is T => (list as readonly unknown[]).includes(v);

const bool = (v: unknown, d: boolean): boolean => (typeof v === 'boolean' ? v : d);
const ranged = (v: unknown, r: { min: number; max: number }, d: number): number => (inRange(v, r.min, r.max) ? v : d);
const pick = <T>(list: readonly T[], v: unknown, d: T): T => (oneOf(list, v) ? v : d);

function decodeRolls(raw: unknown): RollSet | undefined {
  if (!isObj(raw)) return undefined;
  const left = get(raw, 'left'), right = get(raw, 'right'), mod = get(raw, 'mod');
  if (typeof left !== 'boolean' || typeof right !== 'boolean' || typeof mod !== 'boolean') return undefined;
  return { left, right, mod };
}

/** Only the controls and arrangements the app knows, and only places on the screen: anything else stays where the factory puts it. */
function decodeLayout(raw: unknown): ScreenLayout {
  const out: ScreenLayout = {};
  if (!isObj(raw)) return out;
  for (const key of LAYOUT_KEYS) {
    const spots = get(raw, key);
    if (!isObj(spots)) continue;
    for (const item of LAYOUT_ITEMS) {
      const s = get(spots, item);
      if (!isObj(s)) continue;
      const x = get(s, 'x'), y = get(s, 'y');
      if (inRange(x, 0, 1) && inRange(y, 0, 1)) (out[key] ??= {})[item] = { x, y };
    }
  }
  return out;
}
function decodeSizes(raw: unknown, d: ScreenSizes): ScreenSizes {
  const out = { ...d };
  if (isObj(raw)) for (const item of LAYOUT_ITEMS) out[item] = ranged(get(raw, item), SIZE_LIMITS, d[item]);
  return out;
}

// ---- Prefs ----
export function decodePrefs(raw: unknown, d: Prefs = defaultPrefs()): Prefs {
  if (!isObj(raw)) return d;
  const rollsRaw = get(raw, 'rolls');
  const rolls = isObj(rollsRaw)
    ? { left: bool(get(rollsRaw, 'left'), d.rolls.left), right: bool(get(rollsRaw, 'right'), d.rolls.right), mod: bool(get(rollsRaw, 'mod'), d.rolls.mod) }
    : d.rolls;
  const startLevel = get(raw, 'ringsStartLevel');
  return {
    lang: pick(LANGS, get(raw, 'lang'), d.lang),
    car: pick(CAR_KIND_IDS, get(raw, 'car'), d.car),
    level: pick(LEVELS, get(raw, 'level'), d.level),
    guideMode: pick(GUIDE_MODES, get(raw, 'guideMode'), d.guideMode),
    reducedMotion: bool(get(raw, 'reducedMotion'), d.reducedMotion),
    sound: bool(get(raw, 'sound'), d.sound),
    autoAdvance: bool(get(raw, 'autoAdvance'), d.autoAdvance),
    briefDelaySec: ranged(get(raw, 'briefDelaySec'), LIMITS.briefDelaySec, d.briefDelaySec),
    practiceArrivalSec: ranged(get(raw, 'practiceArrivalSec'), LIMITS.practiceArrivalSec, d.practiceArrivalSec),
    rolls,
    zoneBox: bool(get(raw, 'zoneBox'), d.zoneBox),
    touchGhost: bool(get(raw, 'touchGhost'), d.touchGhost),
    timerSec: pick(TIMER_VALUES, get(raw, 'timerSec'), d.timerSec),
    showHitbox: bool(get(raw, 'showHitbox'), d.showHitbox),
    effects: bool(get(raw, 'effects'), d.effects),
    realistic: bool(get(raw, 'realistic'), d.realistic),
    landscape: bool(get(raw, 'landscape'), d.landscape),
    scenery: pick<SceneryDetail | null>(SCENERY_DETAILS, get(raw, 'scenery'), d.scenery),
    mist: typeof get(raw, 'mist') === 'boolean' ? get(raw, 'mist') as boolean : d.mist,
    guidePos: pick(GUIDE_POS, get(raw, 'guidePos'), d.guidePos),
    screenControls: bool(get(raw, 'screenControls'), d.screenControls),
    screenRoll: pick(SCREEN_ROLLS, get(raw, 'screenRoll'), d.screenRoll),
    screenMirror: bool(get(raw, 'screenMirror'), d.screenMirror),
    screenLayout: decodeLayout(get(raw, 'screenLayout')),
    screenSizes: decodeSizes(get(raw, 'screenSizes'), d.screenSizes),
    ballSkin: pick(BALL_SKINS, get(raw, 'ballSkin'), d.ballSkin),
    endlessLives: pick(LIVES_VALUES, get(raw, 'endlessLives'), d.endlessLives),
    ringsMap: pick(RINGS_MAPS, get(raw, 'ringsMap'), d.ringsMap),
    ringsMode: pick(RINGS_MODES, get(raw, 'ringsMode'), d.ringsMode),
    ringsRoute: pick(RINGS_ROUTES, get(raw, 'ringsRoute'), d.ringsRoute),
    ringsCamera: pick(RINGS_CAMERAS, get(raw, 'ringsCamera'), d.ringsCamera),
    ringsStartLevel: inRange(startLevel, LIMITS.ringsStartLevel.min, LIMITS.ringsStartLevel.max) && Number.isInteger(startLevel) ? startLevel : d.ringsStartLevel,
    ringsBoostTank: bool(get(raw, 'ringsBoostTank'), d.ringsBoostTank),
    camFov: ranged(get(raw, 'camFov'), CAM_LIMITS.camFov, d.camFov),
    camDistance: ranged(get(raw, 'camDistance'), CAM_LIMITS.camDistance, d.camDistance),
    camHeight: ranged(get(raw, 'camHeight'), CAM_LIMITS.camHeight, d.camHeight),
    camAngle: ranged(get(raw, 'camAngle'), CAM_LIMITS.camAngle, d.camAngle),
    camStiffness: ranged(get(raw, 'camStiffness'), CAM_LIMITS.camStiffness, d.camStiffness),
    camSwivel: ranged(get(raw, 'camSwivel'), CAM_LIMITS.camSwivel, d.camSwivel),
    camTransition: ranged(get(raw, 'camTransition'), CAM_LIMITS.camTransition, d.camTransition),
    camInvertSwivel: bool(get(raw, 'camInvertSwivel'), d.camInvertSwivel),
    ringCamMode: pick(RING_CAM_MODES, get(raw, 'ringCamMode'), d.ringCamMode),
  };
}

// ---- Profile ----
/** A stored pad binding. `null` is a real value (the action is unbound); `undefined` means "not valid, use the default". */
export function decodePadBinding(raw: unknown): PadBinding | undefined {
  if (raw === null) return null;
  if (!isObj(raw)) return undefined;
  const kind = get(raw, 'kind'), index = get(raw, 'index');
  if (!isIndex(index, LIMITS.padIndex)) return undefined;
  if (kind === 'button') return { kind: 'button', index };
  if (kind === 'axis') {
    const dir = get(raw, 'dir');
    return dir === 1 || dir === -1 ? { kind: 'axis', index, dir } : undefined;
  }
  return undefined;
}
/** A stored key binding: a `KeyboardEvent.code`, or `null` when the action has no key. `undefined` means "not valid". */
export function decodeKeyBinding(raw: unknown): string | null | undefined {
  if (raw === null) return null;
  return isText(raw, LIMITS.keyCode) && KEY_CODE.test(raw) ? raw : undefined;
}

export function decodeProfile(raw: unknown): Profile {
  const d = defaultProfile();
  if (!isObj(raw)) return d;
  // A profile written by another version is not interpreted: the whole section starts from defaults.
  const version = get(raw, 'version');
  if (version !== undefined && version !== PROFILE_VERSION) return d;

  const tuningRaw = get(raw, 'tuning');
  const tuning: InputTuning = isObj(tuningRaw)
    ? {
        sensitivity: ranged(get(tuningRaw, 'sensitivity'), LIMITS.sensitivity, d.tuning.sensitivity),
        deadzone: ranged(get(tuningRaw, 'deadzone'), LIMITS.deadzone, d.tuning.deadzone),
        invertPitch: bool(get(tuningRaw, 'invertPitch'), d.tuning.invertPitch),
      }
    : d.tuning;

  const padRaw = get(raw, 'pad'), keysRaw = get(raw, 'keys');
  const pad = d.pad, keys = d.keys; // fresh objects from defaultProfile(); only the known actions are ever written
  for (const a of ACTIONS) {
    if (isObj(padRaw)) { const b = decodePadBinding(get(padRaw, a)); if (b !== undefined) pad[a] = b; }
    if (isObj(keysRaw)) { const k = decodeKeyBinding(get(keysRaw, a)); if (k !== undefined) keys[a] = k; }
  }

  const axisX = get(raw, 'axisX'), axisY = get(raw, 'axisY');
  return {
    version: PROFILE_VERSION,
    tuning,
    dodgeDeadzone: ranged(get(raw, 'dodgeDeadzone'), LIMITS.dodgeDeadzone, d.dodgeDeadzone),
    steeringSensitivity: ranged(get(raw, 'steeringSensitivity'), LIMITS.sensitivity, d.steeringSensitivity),
    freeLookDeadzone: ranged(get(raw, 'freeLookDeadzone'), LIMITS.freeLookDeadzone, d.freeLookDeadzone),
    axisX: isIndex(axisX, LIMITS.padIndex) ? axisX : d.axisX,
    axisY: isIndex(axisY, LIMITS.padIndex) ? axisY : d.axisY,
    pad, keys,
  };
}

// ---- Stats ----
const isCount = (v: unknown): v is number => isNum(v) && v >= 0;

function decodeRound(raw: unknown): RoundResult | undefined {
  if (!isObj(raw)) return undefined;
  const round = get(raw, 'round'), errorDeg = get(raw, 'errorDeg'), pct = get(raw, 'pct'), hit = get(raw, 'hit');
  const points = get(raw, 'points'), bonus = get(raw, 'bonus'), streak = get(raw, 'streak');
  if (!isNum(round) || !isNum(errorDeg) || !isNum(pct) || typeof hit !== 'boolean' || !isNum(points) || !isNum(bonus) || !isNum(streak)) return undefined;
  return { round, errorDeg, pct, hit, points, bonus, streak };
}

/** One session log, or `undefined` when any required part of it is unusable. Optional fields that are absent or invalid are left out. */
export function decodeSession(raw: unknown): SessionLog | undefined {
  if (!isObj(raw)) return undefined;
  const date = get(raw, 'date'), seed = get(raw, 'seed'), generator = get(raw, 'generator'), simVersion = get(raw, 'simVersion');
  const level = get(raw, 'level'), guideMode = get(raw, 'guideMode'), score = get(raw, 'score'), bestStreak = get(raw, 'bestStreak');
  const roundsRaw = get(raw, 'rounds');
  if (!isText(date) || !isNum(seed) || !isText(generator) || !isText(simVersion)) return undefined;
  if (!oneOf(LEVELS, level) || !oneOf(GUIDE_MODES, guideMode) || !isCount(score) || !isCount(bestStreak)) return undefined;
  if (!Array.isArray(roundsRaw)) return undefined;
  const rounds: RoundResult[] = [];
  for (const r of roundsRaw.slice(-LIMITS.sessionRounds)) {
    const round = decodeRound(r);
    if (!round) return undefined; // a log with holes would misreport the run
    rounds.push(round);
  }
  const log: SessionLog = { date, seed, generator, simVersion, level, guideMode, score, bestStreak, rounds };
  const rolls = decodeRolls(get(raw, 'rolls')), endless = get(raw, 'endless'), run = get(raw, 'run'), seconds = get(raw, 'seconds');
  if (rolls) log.rolls = rolls;
  if (typeof endless === 'boolean') log.endless = endless;
  if (oneOf(RUN_KINDS, run)) log.run = run;
  if (isCount(seconds)) log.seconds = seconds;
  const lives = get(raw, 'lives'), hits = get(raw, 'hits'), poses = get(raw, 'poses');
  if (isCount(lives)) log.lives = lives;
  if (isCount(hits)) log.hits = hits;
  if (isCount(poses)) log.poses = poses;
  return log;
}

function decodeBoardEntry(raw: unknown): BoardEntry | undefined {
  if (!isObj(raw)) return undefined;
  const score = get(raw, 'score'), waves = get(raw, 'waves'), level = get(raw, 'level'), bestStreak = get(raw, 'bestStreak'), date = get(raw, 'date');
  if (!isCount(score) || !isCount(waves) || !oneOf(LEVELS, level) || !isCount(bestStreak) || !isText(date)) return undefined;
  return { score, waves, level, bestStreak, date };
}

function decodeBoards(raw: unknown): Boards {
  const out: Boards = {};
  if (!isObj(raw)) return out;
  for (const mode of GUIDE_MODES) {
    const list = get(raw, mode);
    if (!Array.isArray(list)) continue;
    const rows: BoardEntry[] = [];
    for (const item of list) { const e = decodeBoardEntry(item); if (e) rows.push(e); }
    // Best first, as insertScore expects. The sort is stable, so a valid board keeps its order.
    out[mode] = rows.sort((a, b) => b.score - a.score).slice(0, LIMITS.board);
  }
  return out;
}

function decodeRecords(raw: unknown): Record<string, RecordEntry> {
  const out: Record<string, RecordEntry> = {};
  if (!isObj(raw)) return out;
  for (const level of LEVELS) for (const mode of GUIDE_MODES) {
    const key = `${level}:${mode}`; // same shape as store.recordKey
    const e = get(raw, key);
    if (!isObj(e)) continue;
    const score = get(e, 'score'), date = get(e, 'date'), seed = get(e, 'seed');
    if (isCount(score) && isText(date) && isNum(seed)) out[key] = { score, date, seed };
  }
  return out;
}

/** The key of an Endless best time: one per map, as the checkpoint mode has no effect on that route. */
export const ringsEndlessKey = (mapId: RingsMapId): string => `endless:${mapId}`;

/**
 * Keys a Rings best time can be stored under: `map:mode` for the level-by-level route, `endless:map`
 * for the Endless route, plus the bare mode older builds used for the ice map.
 */
export const RINGS_KEYS: readonly string[] = [
  ...RINGS_MAPS.flatMap((map) => RINGS_MODES.map((mode) => `${map}:${mode}`)),
  ...RINGS_MAPS.map(ringsEndlessKey),
  ...RINGS_MODES,
];

function decodeRings(raw: unknown): Record<string, RingsBest> {
  const out: Record<string, RingsBest> = {};
  if (!isObj(raw)) return out;
  for (const key of RINGS_KEYS) { // historical bare keys stay bare: store.ringsBest still reads them for the ice map
    const e = get(raw, key);
    if (!isObj(e)) continue;
    const timeSec = get(e, 'timeSec'), deaths = get(e, 'deaths'), date = get(e, 'date');
    if (isNum(timeSec) && timeSec > 0 && isCount(deaths) && isText(date)) out[key] = { timeSec, deaths, date };
  }
  return out;
}

export function decodeStats(raw: unknown): Stats {
  if (!isObj(raw)) return defaultStats();
  const sessions: SessionLog[] = [];
  const list = get(raw, 'sessions');
  if (Array.isArray(list)) {
    for (const item of list) {
      if (sessions.length >= LIMITS.sessions) break;
      const s = decodeSession(item);
      if (s) sessions.push(s);
    }
  }
  return {
    records: decodeRecords(get(raw, 'records')),
    sessions,
    endless: decodeBoards(get(raw, 'endless')),
    touch: decodeBoards(get(raw, 'touch')),
    touchFree: decodeBoards(get(raw, 'touchFree')),
    rings: decodeRings(get(raw, 'rings')),
  };
}

/** Parses stored text. `undefined` when there is nothing stored or it is not JSON. */
export function parseStored(text: string | null | undefined): unknown {
  if (typeof text !== 'string' || text === '') return undefined;
  try { return JSON.parse(text); } catch { return undefined; }
}
