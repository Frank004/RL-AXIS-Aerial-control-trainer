import { DEFAULT_TUNING, type InputTuning } from '../core/input.ts';
import type { GuideMode, Level, RoundResult } from '../core/scoring.ts';
import { ENDLESS_LIVES, insertScore, type BoardEntry } from '../core/endless.ts';
import type { Lang } from './i18n.ts';
import type { CarKind } from './cars.ts';
import type { RollSet } from '../core/guide.ts';
import type { RingsCamera, RingsMapId, RingsMode } from '../core/rings/index.ts';

export type PadBinding = { kind: 'button'; index: number } | { kind: 'axis'; index: number; dir: 1 | -1 } | null;
export type ActionId = 'rollLeft' | 'rollRight' | 'airRoll' | 'boost' | 'gas' | 'brake' | 'jump' | 'pause' | 'hint';
export const ACTIONS: ActionId[] = ['rollLeft', 'rollRight', 'airRoll', 'boost', 'gas', 'brake', 'jump', 'pause', 'hint'];

export const PROFILE_VERSION = 1;
export interface Profile {
  version: number;
  tuning: InputTuning;
  /** Stick magnitude threshold that turns a 2nd jump into a directional flip/dodge (0.1..0.95, RL default 0.5). */
  dodgeDeadzone: number;
  axisX: number; axisY: number;
  pad: Record<ActionId, PadBinding>;
  keys: Record<ActionId, string | null>;
}
export function defaultProfile(): Profile {
  return {
    version: PROFILE_VERSION,
    tuning: { ...DEFAULT_TUNING },
    dodgeDeadzone: 0.5,
    axisX: 0, axisY: 1,
    // Standard RL-friendly mapping with zero overlap (every action remappable in Settings › Controls):
    // 2=X/□, 1=B/○, 4=LB/L1, 5=RB/R1 (boost), 7=RT/R2 (gas), 6=LT/L2 (brake), 0=A/✕ (jump), 9=Menu, 3=Y/△
    pad: {
      rollLeft: { kind: 'button', index: 2 },
      rollRight: { kind: 'button', index: 1 },
      airRoll: { kind: 'button', index: 4 },
      boost: { kind: 'button', index: 5 },
      gas: { kind: 'button', index: 7 },
      brake: { kind: 'button', index: 6 },
      jump: { kind: 'button', index: 0 },
      pause: { kind: 'button', index: 9 },
      hint: { kind: 'button', index: 3 },
    },
    keys: {
      rollLeft: 'KeyQ',
      rollRight: 'KeyE',
      airRoll: 'ShiftLeft',
      boost: 'KeyF',
      gas: 'KeyW',
      brake: 'KeyS',
      jump: 'Space',
      pause: 'Escape',
      hint: 'KeyH',
    },
  };
}

export interface Prefs {
  lang: Lang; car: CarKind; level: Level; guideMode: GuideMode;
  reducedMotion: boolean; autoAdvance: boolean; briefDelaySec: number; practiceArrivalSec: number;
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
  /** Where the stick guide sits while playing. An upright phone always uses the bottom; a sideways one always uses a side. */
  guidePos: GuidePos;
  /** What is printed on the ball's hexagons. */
  ballSkin: BallSkin;
  /** Endless runs and ball touches: misses that end the run, or 0 to keep going until the player stops. */
  endlessLives: number;
  /** Rings mode settings. */
  ringsMap: RingsMapId;
  ringsMode: RingsMode;
  ringsCamera: RingsCamera;
  ringsStartLevel: number;
}
/** Ball skins: the classic white ball, or a flag on every hexagon. */
export const BALL_SKINS = ['classic', 'pr', 'us'] as const;
export type BallSkin = (typeof BALL_SKINS)[number];
export const GUIDE_POS = ['left', 'bottom', 'right'] as const;
export type GuidePos = (typeof GUIDE_POS)[number];
/** Runs that keep a top-score board. Touches without the ghost are judged by another rule, so they have their own. */
export type RunKind = 'endless' | 'touch' | 'touchFree';
const defaultPrefs = (): Prefs => ({
  lang: 'en', car: 'rally', level: 'easy', guideMode: 'learn',
  reducedMotion: typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches,
  autoAdvance: false, briefDelaySec: 1.5, practiceArrivalSec: 3,
  rolls: { left: true, right: true, mod: true }, zoneBox: false, touchGhost: true, timerSec: 0, guidePos: 'right', showHitbox: false, ballSkin: 'classic', endlessLives: ENDLESS_LIVES,
  ringsMap: 'beach', ringsMode: 'normal', ringsCamera: 'chase', ringsStartLevel: 1,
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
interface Stats { records: Record<string, RecordEntry>; sessions: SessionLog[]; endless: Boards; touch: Boards; touchFree: Boards; rings: Record<string, RingsBest> }
type Boards = Partial<Record<GuideMode, BoardEntry[]>>;

const K = { prefs: 'axis.prefs.v1', profile: 'axis.profile.v1', stats: 'axis.stats.v1' };

function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return { ...fallback, ...JSON.parse(raw) };
  } catch { return fallback; }
}
function save(key: string, v: unknown) { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* private mode */ } }

function loadProfile(): Profile {
  const d = defaultProfile();
  const p = load<Profile>(K.profile, d);
  if (p.version !== PROFILE_VERSION) return d; // unknown version: start from defaults
  return { ...d, ...p, tuning: { ...d.tuning, ...p.tuning }, pad: { ...d.pad, ...p.pad }, keys: { ...d.keys, ...p.keys } };
}

export const store = {
  prefs: load<Prefs>(K.prefs, defaultPrefs()),
  profile: loadProfile(),
  stats: load<Stats>(K.stats, { records: {}, sessions: [], endless: {}, touch: {}, touchFree: {}, rings: {} }),

  savePrefs() { save(K.prefs, this.prefs); },
  saveProfile() { save(K.profile, this.profile); },
  resetProfile() { this.profile = defaultProfile(); this.saveProfile(); },
  resetStats() { this.stats = { records: {}, sessions: [], endless: {}, touch: {}, touchFree: {}, rings: {} }; save(K.stats, this.stats); },

  recordKey: (level: Level, mode: GuideMode) => `${level}:${mode}`,
  getRecord(level: Level, mode: GuideMode): number { return this.stats.records[this.recordKey(level, mode)]?.score ?? 0; },
  /** Endless top scores for a guide mode, best first. Ball touches keep their own board. */
  endlessBoard(mode: GuideMode, run: RunKind = 'endless'): BoardEntry[] { return this.stats[run][mode] ?? []; },
  endlessBest(mode: GuideMode, run: RunKind = 'endless'): number { return this.endlessBoard(mode, run)[0]?.score ?? 0; },
  /** Called once when an endless run ends. Returns its place on the board, or -1 if it missed the cut. An unranked run (infinite tries) is only logged. */
  finishEndless(log: SessionLog, waves: number, ranked = true): number {
    this.stats.sessions = [log, ...this.stats.sessions].slice(0, 30);
    if (log.score <= 0 || !ranked) { save(K.stats, this.stats); return -1; } // a run with no points, or an unranked one, never takes a place
    const { board, rank } = insertScore(this.endlessBoard(log.guideMode, log.run), { score: log.score, waves, level: log.level, bestStreak: log.bestStreak, date: log.date });
    this.stats[log.run ?? 'endless'][log.guideMode] = board;
    save(K.stats, this.stats);
    return rank;
  },
  /** Called once when a match ends. Returns true if it set a new record. */
  finishSession(log: SessionLog): boolean {
    this.stats.sessions = [log, ...this.stats.sessions].slice(0, 30);
    const key = this.recordKey(log.level, log.guideMode);
    const isNew = log.score > (this.stats.records[key]?.score ?? 0);
    if (isNew) this.stats.records[key] = { score: log.score, date: log.date, seed: log.seed };
    save(K.stats, this.stats);
    return isNew;
  },
  ringsBest(mode: RingsMode, mapId: RingsMapId = 'ice'): RingsBest | undefined {
    const key = `${mapId}:${mode}`;
    return this.stats.rings?.[key] ?? (mapId === 'ice' ? this.stats.rings?.[mode] : undefined);
  },
  finishRings(mode: RingsMode, timeSec: number, deaths: number, ranked: boolean, mapId: RingsMapId = 'ice'): boolean {
    if (!ranked || timeSec <= 0) return false;
    if (!this.stats.rings) this.stats.rings = {};
    const key = `${mapId}:${mode}`;
    const prev = this.ringsBest(mode, mapId);
    const isNew = !prev || timeSec < prev.timeSec;
    if (isNew) {
      this.stats.rings[key] = { timeSec, deaths, date: new Date().toISOString() };
      save(K.stats, this.stats);
    }
    return isNew;
  },
};
