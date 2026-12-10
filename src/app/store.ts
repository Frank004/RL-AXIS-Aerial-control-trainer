import { DEFAULT_TUNING, type InputTuning } from '../core/input.ts';
import type { GuideMode, Level, RoundResult } from '../core/scoring.ts';
import type { Lang } from './i18n.ts';
import type { CarKind } from './cars.ts';
import type { RollSet } from '../core/guide.ts';

export type PadBinding = { kind: 'button'; index: number } | { kind: 'axis'; index: number; dir: 1 | -1 } | null;
export type ActionId = 'rollLeft' | 'rollRight' | 'airRoll' | 'pause' | 'hint';
export const ACTIONS: ActionId[] = ['rollLeft', 'rollRight', 'airRoll', 'pause', 'hint'];

export const PROFILE_VERSION = 1;
export interface Profile {
  version: number;
  tuning: InputTuning;
  axisX: number; axisY: number;
  pad: Record<ActionId, PadBinding>;
  keys: Record<ActionId, string | null>;
}
export function defaultProfile(): Profile {
  return {
    version: PROFILE_VERSION,
    tuning: { ...DEFAULT_TUNING },
    axisX: 0, axisY: 1,
    // Standard mapping: 2 = X / Square, 1 = B / Circle, 4 = LB / L1, 9 = Menu / Options, 3 = Y / Triangle
    pad: { rollLeft: { kind: 'button', index: 2 }, rollRight: { kind: 'button', index: 1 }, airRoll: { kind: 'button', index: 4 }, pause: { kind: 'button', index: 9 }, hint: { kind: 'button', index: 3 } },
    keys: { rollLeft: 'KeyQ', rollRight: 'KeyE', airRoll: 'ShiftLeft', pause: 'Escape', hint: 'KeyH' },
  };
}

export interface Prefs {
  lang: Lang; car: CarKind; level: Level; guideMode: GuideMode;
  reducedMotion: boolean; autoAdvance: boolean; briefDelaySec: number; practiceArrivalSec: number;
  /** Roll inputs the player actually uses; hints and generated rounds stick to these. */
  rolls: RollSet;
  /** Draw the see-through safe zone box around the car. */
  showZone: boolean;
}
const defaultPrefs = (): Prefs => ({
  lang: 'en', car: 'rally', level: 'easy', guideMode: 'learn',
  reducedMotion: typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches,
  autoAdvance: false, briefDelaySec: 1.5, practiceArrivalSec: 3,
  rolls: { left: true, right: true, mod: true }, showZone: true,
});

export interface RecordEntry { score: number; date: string; seed: number }
export interface SessionLog {
  date: string; seed: number; generator: string; simVersion: string; level: Level; guideMode: GuideMode;
  score: number; bestStreak: number; rounds: RoundResult[]; rolls?: RollSet; endless?: boolean;
}
interface Stats { records: Record<string, RecordEntry>; sessions: SessionLog[] }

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
  stats: load<Stats>(K.stats, { records: {}, sessions: [] }),

  savePrefs() { save(K.prefs, this.prefs); },
  saveProfile() { save(K.profile, this.profile); },
  resetProfile() { this.profile = defaultProfile(); this.saveProfile(); },
  resetStats() { this.stats = { records: {}, sessions: [] }; save(K.stats, this.stats); },

  recordKey: (level: Level, mode: GuideMode, endless = false) => `${endless ? 'endless:' : ''}${level}:${mode}`,
  getRecord(level: Level, mode: GuideMode, endless = false): number { return this.stats.records[this.recordKey(level, mode, endless)]?.score ?? 0; },
  /** Called once when a match ends. Returns true if it set a new record. */
  finishSession(log: SessionLog): boolean {
    this.stats.sessions = [log, ...this.stats.sessions].slice(0, 30);
    const key = this.recordKey(log.level, log.guideMode, !!log.endless);
    const isNew = log.score > (this.stats.records[key]?.score ?? 0);
    if (isNew) this.stats.records[key] = { score: log.score, date: log.date, seed: log.seed };
    save(K.stats, this.stats);
    return isNew;
  },
};
