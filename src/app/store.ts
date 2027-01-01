import type { GuideMode, Level } from '../core/scoring.ts';
import { insertScore, type BoardEntry } from '../core/endless.ts';
import type { RingsMapId, RingsMode, RingsRoute } from '../core/rings/index.ts';
import {
  decodePrefs, decodeProfile, decodeStats, defaultPrefs, defaultProfile, defaultStats, parseStored, ringsEndlessKey, LIMITS,
  type Prefs, type Profile, type RingsBest, type RunKind, type SessionLog, type Stats,
} from './store-decode.ts';

// The shapes, defaults and decoders live in store-decode.ts; they are re-exported so the rest of the app keeps importing from here.
export { ACTIONS, BALL_SKINS, CAM_KEYS, CAM_LIMITS, GUIDE_POS, PROFILE_VERSION, SCREEN_ROLLS, SHARED_ACTIONS, defaultCamPrefs, defaultProfile, isDefaultCam } from './store-decode.ts';
export type { ActionId, BallSkin, GuidePos, PadBinding, Prefs, Profile, RecordEntry, RingsBest, RunKind, SessionLog } from './store-decode.ts';

const K = { prefs: 'axis.prefs.v1', profile: 'axis.profile.v1', stats: 'axis.stats.v1' } as const;
export type StoreSection = keyof typeof K;
/** What a failed save reports: which section was not written, its storage key, and what the browser threw. */
export interface SaveError { section: StoreSection; key: string; error: unknown }

/** The browser's storage, or null where there is none or reading the global itself throws (blocked storage, sandboxed frames). */
function storage(): Storage | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
}
/** Stored value of a section as untyped data. `undefined` when it is missing, unreadable or not JSON. Never throws, never writes. */
function read(section: StoreSection): unknown {
  try { return parseStored(storage()?.getItem(K[section])); } catch { return undefined; }
}
/** Writes a section. A failure (no storage, private mode, quota) is reported through `store.onSaveError` and never thrown. */
function save(section: StoreSection, v: unknown): void {
  try {
    const s = storage();
    if (!s) throw new Error('localStorage is not available');
    s.setItem(K[section], JSON.stringify(v));
  } catch (error) {
    try { store.onSaveError?.({ section, key: K[section], error }); } catch { /* a faulty listener must not break the game */ }
  }
}

export const store = {
  prefs: decodePrefs(read('prefs'), defaultPrefs()) as Prefs,
  profile: decodeProfile(read('profile')) as Profile,
  stats: decodeStats(read('stats')) as Stats,
  /**
   * Called when a save could not be written (storage missing, blocked or full). The game keeps running on the in-memory state.
   * Assign a function to be told, or null to stop. It may fire on every failed save, so the listener should not block.
   */
  onSaveError: null as ((e: SaveError) => void) | null,

  savePrefs() { save('prefs', this.prefs); },
  saveProfile() { save('profile', this.profile); },
  resetProfile() { this.profile = defaultProfile(); this.saveProfile(); },
  resetStats() { this.stats = defaultStats(); save('stats', this.stats); },

  recordKey: (level: Level, mode: GuideMode) => `${level}:${mode}`,
  getRecord(level: Level, mode: GuideMode): number { return this.stats.records[this.recordKey(level, mode)]?.score ?? 0; },
  /** Endless top scores for a guide mode, best first. Ball touches keep their own board. */
  endlessBoard(mode: GuideMode, run: RunKind = 'endless'): BoardEntry[] { return this.stats[run][mode] ?? []; },
  endlessBest(mode: GuideMode, run: RunKind = 'endless'): number { return this.endlessBoard(mode, run)[0]?.score ?? 0; },
  /** Called once when an endless run ends. Returns its place on the board, or -1 if it missed the cut. An unranked run (infinite tries) is only logged. */
  finishEndless(log: SessionLog, waves: number, ranked = true): number {
    this.stats.sessions = [log, ...this.stats.sessions].slice(0, LIMITS.sessions);
    if (log.score <= 0 || !ranked) { save('stats', this.stats); return -1; } // a run with no points, or an unranked one, never takes a place
    const { board, rank } = insertScore(this.endlessBoard(log.guideMode, log.run), { score: log.score, waves, level: log.level, bestStreak: log.bestStreak, date: log.date });
    this.stats[log.run ?? 'endless'][log.guideMode] = board;
    save('stats', this.stats);
    return rank;
  },
  /** Called once when a match ends. Returns true if it set a new record. */
  finishSession(log: SessionLog): boolean {
    this.stats.sessions = [log, ...this.stats.sessions].slice(0, LIMITS.sessions);
    const key = this.recordKey(log.level, log.guideMode);
    const isNew = log.score > (this.stats.records[key]?.score ?? 0);
    if (isNew) this.stats.records[key] = { score: log.score, date: log.date, seed: log.seed };
    save('stats', this.stats);
    return isNew;
  },
  /** The best time of a map on a route. Endless keeps one best per map, whatever the mode; the other route one per map and mode. */
  ringsBest(mode: RingsMode, mapId: RingsMapId = 'ice', route: RingsRoute = 'course'): RingsBest | undefined {
    if (route === 'endless') return this.stats.rings?.[ringsEndlessKey(mapId)];
    const key = `${mapId}:${mode}`;
    return this.stats.rings?.[key] ?? (mapId === 'ice' ? this.stats.rings?.[mode] : undefined);
  },
  finishRings(mode: RingsMode, timeSec: number, deaths: number, ranked: boolean, mapId: RingsMapId = 'ice', route: RingsRoute = 'course'): boolean {
    if (!ranked || timeSec <= 0) return false;
    if (!this.stats.rings) this.stats.rings = {};
    const key = route === 'endless' ? ringsEndlessKey(mapId) : `${mapId}:${mode}`;
    const prev = this.ringsBest(mode, mapId, route);
    const isNew = !prev || timeSec < prev.timeSec;
    if (isNew) {
      this.stats.rings[key] = { timeSec, deaths, date: new Date().toISOString() };
      save('stats', this.stats);
    }
    return isNew;
  },
};
