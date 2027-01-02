import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  decodeKeyBinding, decodePadBinding, decodePrefs, decodeProfile, decodeSession, decodeStats,
  defaultPrefs, defaultProfile, defaultStats, parseStored, LIMITS, PROFILE_VERSION, RINGS_KEYS,
  type SessionLog,
} from '../src/app/store-decode.ts';
import { ENDLESS_BOARD_SIZE, type BoardEntry } from '../src/core/endless.ts';

const KEYS = { prefs: 'axis.prefs.v1', profile: 'axis.profile.v1', stats: 'axis.stats.v1' };

/** Hand-made localStorage. `failSet` makes every write throw, as a full or blocked storage does. */
function makeStorage(initial: Record<string, string> = {}, opts: { failSet?: boolean; failGet?: boolean } = {}) {
  const data = new Map(Object.entries(initial));
  const writes: string[] = [];
  return {
    data, writes,
    getItem(k: string) { if (opts.failGet) throw new Error('SecurityError'); return data.has(k) ? data.get(k)! : null; },
    setItem(k: string, v: string) { if (opts.failSet) throw new Error('QuotaExceededError'); writes.push(k); data.set(k, v); },
    removeItem(k: string) { data.delete(k); },
    clear() { data.clear(); },
    key: () => null,
    get length() { return data.size; },
  };
}
function install(descriptor: PropertyDescriptor) {
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, ...descriptor });
}
/** Loads a fresh copy of the store module against the given storage (the store reads it once, on import). */
async function boot(storage?: ReturnType<typeof makeStorage>) {
  if (storage) install({ value: storage, writable: true });
  vi.resetModules();
  return (await import('../src/app/store.ts')).store;
}
afterEach(() => { Reflect.deleteProperty(globalThis, 'localStorage'); });

/** Every number reachable from a value, so a test can assert none of them is NaN or infinite. */
function numbers(v: unknown, out: number[] = []): number[] {
  if (typeof v === 'number') out.push(v);
  else if (v && typeof v === 'object') for (const x of Object.values(v)) numbers(x, out);
  return out;
}
const allFinite = (v: unknown) => numbers(v).every(Number.isFinite);

const round = (n: number) => ({ round: n, errorDeg: 4.5, pct: 97.5, hit: true, points: 98, bonus: 0, streak: n + 1 });
const session = (i: number, extra: Partial<SessionLog> = {}): SessionLog => ({
  date: `2026-01-${String((i % 28) + 1).padStart(2, '0')}T10:00:00.000Z`, seed: 1000 + i, generator: 'g3', simVersion: 's2',
  level: 'medium', guideMode: 'brief', score: 500 + i, bestStreak: 4, rounds: [round(0), round(1)], ...extra,
});
const row = (score: number): BoardEntry => ({ score, waves: 7, level: 'hard', bestStreak: 3, date: '2026-02-01T00:00:00.000Z' });

const validPrefs = () => ({
  lang: 'es', car: 'box', level: 'hard', guideMode: 'eval', reducedMotion: true, sound: false, autoAdvance: true, briefDelaySec: 2.5, practiceArrivalSec: 6,
  rolls: { left: true, right: false, mod: true }, zoneBox: true, touchGhost: false, timerSec: 2.5, showHitbox: true, effects: false, realistic: true, landscape: false, scenery: 'low', mist: true, guidePos: 'left', screenControls: true, screenRoll: 'right', ballSkin: 'pr',
  screenMirror: true, screenLayout: { 'drive-portrait': { gas: { x: 0.8, y: 0.5 } }, 'air-landscape': { stick: { x: 0, y: 1 } } },
  screenSizes: { stick: 1.5, gas: 0.7, jump: 1, boost: 1.2, handbrake: 1, roll: 1, meter: 0.9 },
  endlessLives: 0, ringsMap: 'fire', ringsMode: 'impossible', ringsRoute: 'endless', ringsCamera: 'beacon', ringsStartLevel: 20, ringsBoostTank: true,
  camFov: 110, camDistance: 280, camHeight: 110, camAngle: -4, camStiffness: 0.45,
  camSwivel: 10, camTransition: 1.2, camInvertSwivel: true, ringCamMode: 'hold',
});
const validProfile = () => ({
  version: PROFILE_VERSION, tuning: { sensitivity: 1.45, deadzone: 0.12, invertPitch: true }, dodgeDeadzone: 0.3, steeringSensitivity: 1.5, freeLookDeadzone: 0.2, axisX: 2, axisY: 3,
  pad: {
    rollLeft: { kind: 'axis', index: 4, dir: -1 }, rollRight: { kind: 'axis', index: 5, dir: 1 }, airRoll: null, boost: { kind: 'button', index: 1 },
    gas: { kind: 'button', index: 7 }, brake: { kind: 'button', index: 6 }, jump: { kind: 'button', index: 0 }, handbrake: { kind: 'button', index: 10 }, pause: { kind: 'button', index: 9 }, hint: { kind: 'button', index: 17 }, reset: { kind: 'button', index: 11 },
  },
  keys: { rollLeft: 'KeyA', rollRight: 'KeyD', airRoll: null, boost: 'ShiftRight', gas: 'ArrowUp', brake: 'ArrowDown', jump: 'Space', handbrake: 'ControlLeft', pause: 'Escape', hint: 'F1', reset: 'Backspace' },
});
const validStats = () => ({
  records: { 'easy:learn': { score: 812, date: '2026-01-05T10:00:00.000Z', seed: 42 }, 'hard:eval': { score: 1290, date: '2026-01-06T10:00:00.000Z', seed: 7 } },
  sessions: [session(0, { rolls: { left: true, right: true, mod: false }, endless: true, run: 'touchFree', seconds: 2.5 }), session(1), session(2, { endless: false, seconds: 0 })],
  endless: { learn: [row(900), row(900), row(410)], eval: [row(120)] },
  touch: { brief: [row(33)] },
  touchFree: {},
  rings: { 'beach:normal': { timeSec: 181.25, deaths: 4, date: '2026-03-01T00:00:00.000Z' }, hard: { timeSec: 402.5, deaths: 19, date: '2025-11-01T00:00:00.000Z' } },
});

describe('parseStored', () => {
  it('returns undefined for missing, empty or corrupt text and never throws', () => {
    for (const t of [null, undefined, '', '{', '{"lang":', 'not json', '\u0000']) expect(parseStored(t)).toBeUndefined();
    expect(parseStored('null')).toBeNull();
    expect(parseStored('{"a":1}')).toEqual({ a: 1 });
  });
});

describe('decodePrefs', () => {
  it('keeps valid preferences unchanged', () => {
    expect(decodePrefs(validPrefs())).toEqual(validPrefs());
    expect(decodePrefs(JSON.parse(JSON.stringify(defaultPrefs())))).toEqual(defaultPrefs());
  });

  it('falls back to defaults for anything that is not an object', () => {
    for (const raw of [undefined, null, [], [validPrefs()], 'es', 7, true, NaN]) expect(decodePrefs(raw)).toEqual(defaultPrefs());
  });

  it('replaces an unknown language and keeps the rest', () => {
    const d = defaultPrefs();
    for (const lang of ['fr', '', 'EN', 3, null, ['es'], { toString: 'es' }, '__proto__', 'constructor']) {
      const p = decodePrefs({ ...validPrefs(), lang });
      expect(p.lang).toBe(d.lang);
      expect(p).toEqual({ ...validPrefs(), lang: d.lang });
    }
  });

  it('recovers each wrongly typed field on its own', () => {
    const d = defaultPrefs();
    const bad: Record<string, unknown> = {
      lang: 1, car: 'tank', level: 'insane', guideMode: {}, reducedMotion: 'yes', sound: 'no', autoAdvance: 1, briefDelaySec: '2', practiceArrivalSec: null,
      rolls: 'all', zoneBox: 0, touchGhost: 'false', timerSec: '3', showHitbox: [], effects: 'low', realistic: 'high', landscape: 'off', scenery: 'high', mist: 'on', guidePos: 'top', screenControls: 'on', screenRoll: 'mod', screenMirror: 1, screenLayout: 'left', screenSizes: 2, ballSkin: 'mx', endlessLives: true,
      ringsMap: 'moon', ringsMode: 'easy', ringsRoute: 'loop', ringsCamera: 'fps', ringsStartLevel: '5', ringsBoostTank: 'yes',
      camFov: 200, camDistance: '270', camHeight: 10, camAngle: 5, camStiffness: Number.NaN,
    };
    expect(decodePrefs(bad)).toEqual(d);
    for (const k of Object.keys(bad)) { // one bad field at a time: only that one changes
      const p = decodePrefs({ ...validPrefs(), [k]: bad[k] }) as unknown as Record<string, unknown>;
      expect(p).toEqual({ ...validPrefs(), [k]: (d as unknown as Record<string, unknown>)[k] });
    }
  });

  it('keeps only known controls in places on the screen, and sizes within the slider', () => {
    const p = decodePrefs(JSON.parse(`{"screenLayout":{"drive-portrait":{"gas":{"x":0.5,"y":0.5,"z":1},"jump":{"x":1.2,"y":0},"roll":{"x":"0","y":0},"brake":{"x":0,"y":0},"__proto__":{"x":0,"y":0}},"moon":{"gas":{"x":0,"y":0}},"air-portrait":{}},
      "screenSizes":{"gas":1.3,"jump":9,"roll":"1","stick":null,"brake":1}}`));
    expect(p.screenLayout).toEqual({ 'drive-portrait': { gas: { x: 0.5, y: 0.5 } } });
    expect(p.screenSizes).toEqual({ ...defaultPrefs().screenSizes, gas: 1.3 });
  });

  it('recovers numbers that are out of range, not offered by the game, or not finite', () => {
    const d = defaultPrefs();
    const cases: [string, unknown[]][] = [
      ['briefDelaySec', [0.49, 5.01, -1, 1e9, NaN, Infinity, -Infinity]],
      ['practiceArrivalSec', [0.99, 10.5, 0, -3, NaN, Infinity]],
      ['timerSec', [1, 2.4, 7, -2, NaN, Infinity]],
      ['endlessLives', [1, 2, 5, -1, 3.5, NaN, Infinity]],
      ['ringsStartLevel', [0, 21, -1, 1.5, 1e9, NaN, Infinity]],
    ];
    for (const [k, values] of cases) for (const v of values) {
      expect((decodePrefs({ ...validPrefs(), [k]: v }) as unknown as Record<string, unknown>)[k], `${k}=${v}`).toBe((d as unknown as Record<string, unknown>)[k]);
    }
    // the edges the settings screen allows are kept
    const edges = decodePrefs({ ...validPrefs(), briefDelaySec: 0.5, practiceArrivalSec: 10, timerSec: 6, endlessLives: 3, ringsStartLevel: 1 });
    expect([edges.briefDelaySec, edges.practiceArrivalSec, edges.timerSec, edges.endlessLives, edges.ringsStartLevel]).toEqual([0.5, 10, 6, 3, 1]);
  });

  it('repairs the roll set flag by flag', () => {
    expect(decodePrefs({ rolls: { left: false, right: 'x', extra: true } }).rolls).toEqual({ left: false, right: true, mod: true });
    expect(decodePrefs({ rolls: [false, false, false] }).rolls).toEqual({ left: true, right: true, mod: true });
    expect(decodePrefs({ rolls: null }).rolls).toEqual({ left: true, right: true, mod: true });
  });

  it('drops unknown keys and ignores prototype pollution attempts', () => {
    const raw = JSON.parse('{"lang":"es","admin":true,"__proto__":{"polluted":1,"lang":"fr"},"constructor":{"prototype":{"polluted":1}},"prototype":{"polluted":1},"rolls":{"left":false,"__proto__":{"mod":false}}}');
    const p = decodePrefs(raw);
    expect(Object.keys(p).sort()).toEqual(Object.keys(defaultPrefs()).sort());
    expect(p.lang).toBe('es');
    expect(p.rolls).toEqual({ left: false, right: true, mod: true });
    expect(Object.getPrototypeOf(p)).toBe(Object.prototype);
    expect(Object.getPrototypeOf(p.rolls)).toBe(Object.prototype);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect((p as unknown as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('does not read settings through the prototype chain', () => {
    const raw = Object.create({ lang: 'es', ringsStartLevel: 9, reducedMotion: true });
    expect(decodePrefs(raw)).toEqual(defaultPrefs());
  });
});

describe('decodeProfile', () => {
  it('keeps a valid profile unchanged, unbound actions included', () => {
    expect(decodeProfile(validProfile())).toEqual(validProfile());
    expect(decodeProfile(JSON.parse(JSON.stringify(defaultProfile())))).toEqual(defaultProfile());
  });

  it('falls back to defaults for anything that is not an object', () => {
    for (const raw of [undefined, null, [], 'x', 1, false]) expect(decodeProfile(raw)).toEqual(defaultProfile());
  });

  it('gives a profile stored before Reset could be bound its default button and key, and keeps the rest', () => {
    const old = validProfile() as { pad: Record<string, unknown>; keys: Record<string, unknown> };
    delete old.pad.reset; delete old.keys.reset;
    const d = defaultProfile(), p = decodeProfile(old);
    expect(p).toEqual({ ...validProfile(), pad: { ...validProfile().pad, reset: d.pad.reset }, keys: { ...validProfile().keys, reset: d.keys.reset } });
    expect([d.pad.reset, d.keys.reset]).toEqual([{ kind: 'button', index: 8 }, 'KeyR']); // View / Share and R: what Reset was before
    // a player who cleared it keeps it cleared
    expect(decodeProfile({ ...validProfile(), pad: { ...validProfile().pad, reset: null } }).pad.reset).toBeNull();
  });

  it('recovers the whole section when the version is not the current one', () => {
    for (const version of [0, 2, PROFILE_VERSION + 1, '1', null, NaN, {}]) {
      expect(decodeProfile({ ...validProfile(), version }), `version=${String(version)}`).toEqual(defaultProfile());
    }
    // a profile with no version field is read as the current one, as before
    const { version: _v, ...noVersion } = validProfile();
    expect(decodeProfile(noVersion)).toEqual(validProfile());
  });

  it('recovers tuning values that are out of range or not finite', () => {
    const d = defaultProfile();
    for (const v of [0.49, 5.01, -1, NaN, Infinity, '1', null]) expect(decodeProfile({ ...validProfile(), tuning: { sensitivity: v, deadzone: 0.12, invertPitch: true } }).tuning).toEqual({ sensitivity: d.tuning.sensitivity, deadzone: 0.12, invertPitch: true });
    for (const v of [-0.01, 0.51, 1, NaN, Infinity, '0.1']) expect(decodeProfile({ ...validProfile(), tuning: { sensitivity: 1.45, deadzone: v, invertPitch: true } }).tuning.deadzone).toBe(d.tuning.deadzone);
    for (const v of [0.09, 0.96, 0, 1, NaN, -Infinity, '0.5']) expect(decodeProfile({ ...validProfile(), dodgeDeadzone: v }).dodgeDeadzone).toBe(d.dodgeDeadzone);
    expect(decodeProfile({ ...validProfile(), tuning: { invertPitch: 'yes' } }).tuning).toEqual(d.tuning);
    for (const tuning of [null, [], 'fast', 3]) expect(decodeProfile({ ...validProfile(), tuning }).tuning).toEqual(d.tuning);
    // slider edges are kept
    expect(decodeProfile({ ...validProfile(), dodgeDeadzone: 0.95, tuning: { sensitivity: 5, deadzone: 0, invertPitch: false } })).toMatchObject({ dodgeDeadzone: 0.95, tuning: { sensitivity: 5, deadzone: 0 } });
  });

  it('recovers invalid stick axis indices', () => {
    for (const v of [-1, 1.5, LIMITS.padIndex + 1, 1e9, NaN, Infinity, '2', null]) {
      const p = decodeProfile({ ...validProfile(), axisX: v, axisY: v });
      expect([p.axisX, p.axisY], `axis=${String(v)}`).toEqual([0, 1]);
    }
    expect(decodeProfile({ ...validProfile(), axisX: 5, axisY: LIMITS.padIndex })).toMatchObject({ axisX: 5, axisY: LIMITS.padIndex });
  });

  it('validates pad bindings', () => {
    expect(decodePadBinding(null)).toBeNull();
    expect(decodePadBinding({ kind: 'button', index: 0 })).toEqual({ kind: 'button', index: 0 });
    expect(decodePadBinding({ kind: 'button', index: 3, dir: 1, extra: 'x' })).toEqual({ kind: 'button', index: 3 }); // rebuilt, nothing extra
    expect(decodePadBinding({ kind: 'axis', index: 2, dir: -1 })).toEqual({ kind: 'axis', index: 2, dir: -1 });
    const invalid: unknown[] = [
      undefined, 'button', 3, [], { kind: 'button' }, { kind: 'hat', index: 1 }, { kind: 'button', index: -1 }, { kind: 'button', index: 1.5 },
      { kind: 'button', index: '2' }, { kind: 'button', index: NaN }, { kind: 'button', index: Infinity }, { kind: 'button', index: LIMITS.padIndex + 1 },
      { kind: 'axis', index: 1 }, { kind: 'axis', index: 1, dir: 0 }, { kind: 'axis', index: 1, dir: 2 }, { kind: 'axis', index: 1, dir: '1' }, { kind: 'axis', index: -2, dir: 1 },
    ];
    for (const b of invalid) expect(decodePadBinding(b), JSON.stringify(b)).toBeUndefined();
  });

  it('validates key bindings', () => {
    expect(decodeKeyBinding(null)).toBeNull();
    for (const k of ['KeyQ', 'ShiftLeft', 'Digit1', 'F12', 'NumpadEnter', 'Space']) expect(decodeKeyBinding(k)).toBe(k);
    for (const k of [undefined, '', 7, {}, [], true, 'x'.repeat(LIMITS.keyCode + 1), '<img src=x onerror=alert(1)>', 'Key Q', 'Key"Q']) expect(decodeKeyBinding(k)).toBeUndefined();
  });

  it('keeps valid bindings and defaults only the broken ones', () => {
    const d = defaultProfile();
    const raw = validProfile() as unknown as { pad: Record<string, unknown>; keys: Record<string, unknown> };
    raw.pad.boost = { kind: 'button', index: -4 };
    raw.pad.jump = 'A';
    raw.pad.bogus = { kind: 'button', index: 1 };
    raw.keys.gas = 42;
    raw.keys.hint = '<b>';
    raw.keys.bogus = 'KeyZ';
    const p = decodeProfile(raw);
    expect(p.pad.boost).toEqual(d.pad.boost);
    expect(p.pad.jump).toEqual(d.pad.jump);
    expect(p.pad.rollLeft).toEqual({ kind: 'axis', index: 4, dir: -1 });
    expect(p.pad.airRoll).toBeNull();
    expect(p.keys.gas).toBe(d.keys.gas);
    expect(p.keys.hint).toBe(d.keys.hint);
    expect(p.keys.rollLeft).toBe('KeyA');
    expect(p.keys.airRoll).toBeNull();
    expect(Object.keys(p.pad).sort()).toEqual(Object.keys(d.pad).sort());
    expect(Object.keys(p.keys).sort()).toEqual(Object.keys(d.keys).sort());
    for (const bad of [null, [], 'x']) expect(decodeProfile({ ...validProfile(), pad: bad, keys: bad })).toMatchObject({ pad: d.pad, keys: d.keys });
  });

  it('drops unknown keys and ignores prototype pollution attempts', () => {
    const raw = JSON.parse(`{"version":1,"hacked":1,"__proto__":{"polluted":1},"constructor":{"prototype":{"polluted":1}},
      "tuning":{"sensitivity":2,"__proto__":{"deadzone":0.4},"evil":1},
      "pad":{"__proto__":{"kind":"button","index":1},"constructor":{"kind":"button","index":1},"jump":{"kind":"button","index":11,"__proto__":{"dir":1}}},
      "keys":{"__proto__":"KeyZ","prototype":"KeyZ","jump":"Enter"}}`);
    const p = decodeProfile(raw);
    const d = defaultProfile();
    expect(Object.keys(p).sort()).toEqual(Object.keys(d).sort());
    expect(p.tuning).toEqual({ sensitivity: 2, deadzone: d.tuning.deadzone, invertPitch: false });
    expect(p.pad).toEqual({ ...d.pad, jump: { kind: 'button', index: 11 } });
    expect(p.keys).toEqual({ ...d.keys, jump: 'Enter' });
    for (const o of [p, p.tuning, p.pad, p.keys, p.pad.jump!]) expect(Object.getPrototypeOf(o)).toBe(Object.prototype);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});

describe('decodeStats', () => {
  it('keeps valid stats unchanged', () => {
    expect(decodeStats(validStats())).toEqual(validStats());
    expect(decodeStats(JSON.parse(JSON.stringify(validStats())))).toEqual(validStats());
  });

  it('falls back to empty stats for anything that is not an object', () => {
    for (const raw of [undefined, null, [], 'x', 0]) expect(decodeStats(raw)).toEqual(defaultStats());
  });

  it('fills sections that older saves did not have', () => {
    expect(decodeStats({ records: {}, sessions: [] })).toEqual(defaultStats());
    expect(decodeStats({ sessions: 'none', records: [], endless: [], touch: 3, touchFree: null, rings: 'x' })).toEqual(defaultStats());
  });

  it('keeps historical Rings records under their bare mode key', async () => {
    const old = { normal: { timeSec: 95.5, deaths: 2, date: '2025-10-01T00:00:00.000Z' }, impossible: { timeSec: 700, deaths: 80, date: '2025-10-02T00:00:00.000Z' } };
    const stats = decodeStats({ rings: { ...old, 'ice:hard': { timeSec: 300, deaths: 9, date: '2026-01-01T00:00:00.000Z' }, 'forest:normal': { timeSec: 222, deaths: 1, date: '2026-01-02T00:00:00.000Z' } } });
    expect(stats.rings.normal).toEqual(old.normal);
    expect(stats.rings.impossible).toEqual(old.impossible);
    expect(RINGS_KEYS).toHaveLength(31); // 7 maps × 3 modes, 7 Endless maps, 3 bare modes

    // through the store: a bare key is still the ice map's best, and only the ice map's
    const s = await boot(makeStorage({ [KEYS.stats]: JSON.stringify({ rings: { ...old, 'ice:hard': { timeSec: 300, deaths: 9, date: 'd' } } }) }));
    expect(s.ringsBest('normal')).toEqual(old.normal);
    expect(s.ringsBest('normal', 'ice')).toEqual(old.normal);
    expect(s.ringsBest('hard', 'ice')?.timeSec).toBe(300);
    expect(s.ringsBest('normal', 'beach')).toBeUndefined();
    expect(s.finishRings('normal', 120, 0, true, 'ice')).toBe(false); // slower than the historical best
    expect(s.finishRings('normal', 90, 0, true, 'ice')).toBe(true);
    expect(s.ringsBest('normal', 'ice')?.timeSec).toBe(90);
  });

  it('keeps Endless best times apart from the level-by-level ones, one per map whatever the mode', async () => {
    const stats = decodeStats({ rings: { 'endless:beach': { timeSec: 600, deaths: 12, date: 'd' }, 'endless:moon': { timeSec: 1, deaths: 0, date: 'd' } } });
    expect(stats.rings).toEqual({ 'endless:beach': { timeSec: 600, deaths: 12, date: 'd' } });

    const s = await boot(makeStorage({ [KEYS.stats]: JSON.stringify({ rings: { 'beach:normal': { timeSec: 100, deaths: 0, date: 'd' }, 'endless:beach': { timeSec: 600, deaths: 12, date: 'd' } } }) }));
    expect(s.ringsBest('normal', 'beach')?.timeSec).toBe(100);
    expect(s.ringsBest('normal', 'beach', 'course')?.timeSec).toBe(100);
    expect(s.ringsBest('normal', 'beach', 'endless')?.timeSec).toBe(600);
    expect(s.ringsBest('impossible', 'beach', 'endless')?.timeSec).toBe(600);
    expect(s.ringsBest('normal', 'ice', 'endless')).toBeUndefined();
    expect(s.finishRings('hard', 700, 3, true, 'beach', 'endless')).toBe(false); // slower than the Endless best
    expect(s.finishRings('hard', 550, 3, true, 'beach', 'endless')).toBe(true);
    expect(s.ringsBest('normal', 'beach', 'endless')).toMatchObject({ timeSec: 550, deaths: 3 });
    expect(s.ringsBest('hard', 'beach')).toBeUndefined(); // the level-by-level bests are not touched
    expect(s.ringsBest('normal', 'beach')?.timeSec).toBe(100);
    expect(s.finishRings('normal', 50, 0, false, 'beach', 'endless')).toBe(false); // unranked
    expect(s.ringsBest('normal', 'beach', 'endless')?.timeSec).toBe(550);
  });

  it('drops invalid Rings records and unknown Rings keys', () => {
    const good = { timeSec: 100, deaths: 0, date: 'd' };
    const stats = decodeStats(JSON.parse(JSON.stringify({ rings: {
      'beach:normal': good, 'moon:normal': good, 'ice:easy': good, easy: good, 'ice:hard': { ...good, timeSec: 0 }, 'ice:normal': { ...good, timeSec: -5 },
      hard: { ...good, deaths: -1 }, 'fire:hard': { ...good, timeSec: '12' }, 'fire:normal': { ...good, date: 5 }, 'forest:hard': null, 'forest:normal': [good],
    } }).replace('"beach:normal"', '"__proto__":{"timeSec":1,"deaths":0,"date":"d"},"constructor":{"timeSec":1,"deaths":0,"date":"d"},"beach:normal"')));
    expect(stats.rings).toEqual({ 'beach:normal': good });
    expect(Object.getPrototypeOf(stats.rings)).toBe(Object.prototype);
  });

  it('caps sessions at 30, keeping the newest', () => {
    const many = Array.from({ length: 75 }, (_, i) => session(i));
    const stats = decodeStats({ sessions: many });
    expect(stats.sessions).toHaveLength(30);
    expect(stats.sessions.map((s) => s.seed)).toEqual(many.slice(0, 30).map((s) => s.seed));
    // broken entries do not use up the 30 places
    const mixed = decodeStats({ sessions: [null, 'x', ...many] });
    expect(mixed.sessions).toHaveLength(30);
    expect(mixed.sessions[0].seed).toBe(1000);
  });

  it('drops sessions with invalid fields and keeps the valid ones', () => {
    const bad: unknown[] = [
      null, [], 'log', { ...session(1), score: NaN }, { ...session(1), score: Infinity }, { ...session(1), score: -5 }, { ...session(1), seed: '12' },
      { ...session(1), level: 'extreme' }, { ...session(1), guideMode: 'auto' }, { ...session(1), date: 20260101 }, { ...session(1), rounds: 'none' },
      { ...session(1), generator: 3 }, { ...session(1), simVersion: 'v'.repeat(LIMITS.text + 1) }, { ...session(1), bestStreak: null },
      { ...session(1), rounds: [round(0), { ...round(1), errorDeg: NaN }] }, { ...session(1), rounds: [{ ...round(0), pct: Infinity }] },
      { ...session(1), rounds: [{ ...round(0), hit: 1 }] }, { ...session(1), rounds: [null] }, { ...session(1), rounds: [{ round: 0 }] },
    ];
    for (const b of bad) expect(decodeSession(b), JSON.stringify(b)).toBeUndefined();
    const stats = decodeStats({ sessions: [session(0), ...bad, session(2)] });
    expect(stats.sessions).toEqual([session(0), session(2)]);
    expect(allFinite(stats)).toBe(true);
  });

  it('leaves out optional session fields that are absent or invalid', () => {
    const s = decodeSession({ ...session(3), rolls: { left: 1 }, endless: 'yes', run: 'marathon', seconds: -1, note: 'hi', __proto__: { extra: 1 } })!;
    expect(s).toEqual(session(3));
    expect(Object.keys(s).sort()).toEqual(Object.keys(session(3)).sort());
    expect(Object.keys(s.rounds[0]).sort()).toEqual(Object.keys(round(0)).sort());
    expect(decodeSession({ ...session(3), rounds: [{ ...round(0), junk: 1 }] })!.rounds[0]).toEqual(round(0));
    const kept = decodeSession({ ...session(1), lives: 0, hits: 4, poses: 10 })!;
    expect(kept.lives).toBe(0);
    expect(kept.hits).toBe(4);
    expect(kept.poses).toBe(10);
    const dropped = decodeSession({ ...session(1), lives: -1, hits: Number.NaN, poses: '10' })!;
    expect(dropped.lives).toBeUndefined();
    expect(dropped.hits).toBeUndefined();
    expect(dropped.poses).toBeUndefined();
  });

  it('keeps at most the last 60 rounds of a session, as the game logs them', () => {
    const rounds = Array.from({ length: 200 }, (_, i) => round(i));
    const s = decodeSession({ ...session(0), rounds })!;
    expect(s.rounds).toHaveLength(LIMITS.sessionRounds);
    expect(s.rounds).toEqual(rounds.slice(-60));
  });

  it('keeps boards within their size, best first, without invalid rows', () => {
    const rows = Array.from({ length: 25 }, (_, i) => row(1000 - i));
    const stats = decodeStats({
      endless: { learn: rows, brief: [row(5), { ...row(9), score: NaN }, row(50), null, { ...row(7), level: 'x' }, { ...row(7), waves: -1 }, { ...row(8), date: 1 }], eval: 'none', turbo: [row(1)] },
      touch: { learn: [row(3), row(3), row(1)] },
    });
    expect(stats.endless.learn).toHaveLength(ENDLESS_BOARD_SIZE);
    expect(stats.endless.learn).toEqual(rows.slice(0, ENDLESS_BOARD_SIZE));
    expect(stats.endless.brief).toEqual([row(50), row(5)]);
    expect(Object.keys(stats.endless).sort()).toEqual(['brief', 'learn']);
    expect(stats.touch.learn).toEqual([row(3), row(3), row(1)]);
    expect(stats.touchFree).toEqual({});
    expect(allFinite(stats)).toBe(true);
  });

  it('drops invalid records and unknown record keys', () => {
    const good = { score: 10, date: 'd', seed: 1 };
    const stats = decodeStats(JSON.parse(`{"records":{"easy:learn":${JSON.stringify(good)},"__proto__":${JSON.stringify(good)},"constructor":${JSON.stringify(good)},
      "easy:turbo":${JSON.stringify(good)},"medium:brief":{"score":1e999,"date":"d","seed":1},"hard:eval":{"score":"10","date":"d","seed":1},"hard:learn":{"score":5,"date":"d"},"medium:eval":[1]}}`));
    expect(stats.records).toEqual({ 'easy:learn': good });
    expect(Object.getPrototypeOf(stats.records)).toBe(Object.prototype);
    expect(({} as Record<string, unknown>).score).toBeUndefined();
  });

  it('never produces a non-finite number from JSON overflow literals', () => {
    const text = `{"records":{"easy:learn":{"score":1e999,"date":"d","seed":-1e999}},
      "sessions":[{"date":"d","seed":1e999,"generator":"g","simVersion":"s","level":"easy","guideMode":"learn","score":1,"bestStreak":1,"rounds":[]}],
      "endless":{"learn":[{"score":1e999,"waves":1,"level":"easy","bestStreak":0,"date":"d"}]},
      "rings":{"ice:normal":{"timeSec":1e999,"deaths":0,"date":"d"},"normal":{"timeSec":50,"deaths":1e999,"date":"d"}}}`;
    expect(JSON.parse(text).records['easy:learn'].score).toBe(Infinity);
    const stats = decodeStats(parseStored(text));
    expect(stats).toEqual({ ...defaultStats(), endless: { learn: [] } });
    const prefs = decodePrefs(parseStored('{"briefDelaySec":1e999,"practiceArrivalSec":-1e999,"timerSec":1e999,"ringsStartLevel":1e999,"endlessLives":1e999}'));
    const profile = decodeProfile(parseStored('{"version":1,"dodgeDeadzone":1e999,"axisX":1e999,"axisY":-1e999,"tuning":{"sensitivity":1e999,"deadzone":-1e999},"pad":{"jump":{"kind":"axis","index":1e999,"dir":1}}}'));
    expect(prefs).toEqual(defaultPrefs());
    expect(profile).toEqual(defaultProfile());
    expect(allFinite([stats, prefs, profile])).toBe(true);
  });
});

describe('store', () => {
  it('starts with defaults when nothing is stored', async () => {
    const s = await boot(makeStorage());
    expect(s.prefs).toEqual(defaultPrefs());
    expect(s.profile).toEqual(defaultProfile());
    expect(s.stats).toEqual(defaultStats());
  });

  it('starts with defaults when every section is corrupt, and does not write on load', async () => {
    for (const junk of ['{', 'null', '[]', '"text"', '12', 'true', '[{"lang":"es"}]', '{"__proto__":{"lang":"es"}}', '']) {
      const storage = makeStorage({ [KEYS.prefs]: junk, [KEYS.profile]: junk, [KEYS.stats]: junk });
      const s = await boot(storage);
      expect(s.prefs, junk).toEqual(defaultPrefs());
      expect(s.profile, junk).toEqual(defaultProfile());
      expect(s.stats, junk).toEqual(defaultStats());
      expect(storage.writes).toEqual([]);
      expect(storage.data.get(KEYS.prefs)).toBe(junk); // the stored text is left alone until the player changes something
    }
  });

  it('recovers the reported crash: an invalid stored language', async () => {
    const s = await boot(makeStorage({ [KEYS.prefs]: '{"lang":"xx","car":"box"}' }));
    expect(s.prefs.lang).toBe('en');
    expect(s.prefs.car).toBe('box');
  });

  it('round-trips valid data through the same storage keys', async () => {
    const storage = makeStorage({ [KEYS.prefs]: JSON.stringify(validPrefs()), [KEYS.profile]: JSON.stringify(validProfile()), [KEYS.stats]: JSON.stringify(validStats()) });
    const s = await boot(storage);
    expect(s.prefs).toEqual(validPrefs());
    expect(s.profile).toEqual(validProfile());
    expect(s.stats).toEqual(validStats());
    expect(s.getRecord('easy', 'learn')).toBe(812);
    expect(s.endlessBest('learn')).toBe(900);
    expect(s.endlessBoard('brief', 'touch')).toEqual([row(33)]);

    s.savePrefs(); s.saveProfile();
    expect(storage.writes).toEqual([KEYS.prefs, KEYS.profile]);
    expect(JSON.parse(storage.data.get(KEYS.prefs)!)).toEqual(validPrefs());
    expect(JSON.parse(storage.data.get(KEYS.profile)!)).toEqual(validProfile());

    const again = await boot(storage); // what was saved loads back the same
    expect(again.prefs).toEqual(validPrefs());
    expect(again.profile).toEqual(validProfile());
  });

  it('recovers the whole profile on an incompatible version but keeps the other sections', async () => {
    const s = await boot(makeStorage({ [KEYS.prefs]: JSON.stringify(validPrefs()), [KEYS.profile]: JSON.stringify({ ...validProfile(), version: 2 }) }));
    expect(s.profile).toEqual(defaultProfile());
    expect(s.prefs).toEqual(validPrefs());
  });

  it('keeps sessions at 30 and boards at their size while playing', async () => {
    const storage = makeStorage({ [KEYS.stats]: JSON.stringify({ sessions: Array.from({ length: 50 }, (_, i) => session(i)) }) });
    const s = await boot(storage);
    expect(s.stats.sessions).toHaveLength(30);
    expect(s.finishSession(session(99, { score: 9999 }))).toBe(true);
    expect(s.stats.sessions).toHaveLength(30);
    expect(s.stats.sessions[0].seed).toBe(1099);
    for (let i = 0; i < 15; i++) s.finishEndless(session(200 + i, { endless: true, run: 'endless', score: 100 + i }), 5);
    expect(s.stats.sessions).toHaveLength(30);
    expect(s.endlessBoard('brief')).toHaveLength(ENDLESS_BOARD_SIZE);
    expect(s.endlessBest('brief')).toBe(114);
    const saved = decodeStats(JSON.parse(storage.data.get(KEYS.stats)!));
    expect(saved).toEqual(s.stats);
  });

  it('works when localStorage does not exist', async () => {
    Reflect.deleteProperty(globalThis, 'localStorage');
    const s = await boot();
    expect(s.prefs).toEqual(defaultPrefs());
    const seen: unknown[] = [];
    s.onSaveError = (e) => seen.push(e);
    expect(() => { s.savePrefs(); s.saveProfile(); s.resetProfile(); s.resetStats(); s.finishSession(session(1)); }).not.toThrow();
    expect(seen).toHaveLength(5);
    expect(s.stats.sessions).toHaveLength(1); // the game keeps its in-memory state
  });

  it('works when touching localStorage throws', async () => {
    install({ get() { throw new Error('SecurityError: access denied'); } });
    const s = await boot();
    expect(s.prefs).toEqual(defaultPrefs());
    expect(s.profile).toEqual(defaultProfile());
    expect(s.stats).toEqual(defaultStats());
    const seen: string[] = [];
    s.onSaveError = (e) => seen.push(e.section);
    expect(() => s.savePrefs()).not.toThrow();
    expect(seen).toEqual(['prefs']);
  });

  it('works when getItem throws', async () => {
    const s = await boot(makeStorage({ [KEYS.prefs]: JSON.stringify(validPrefs()) }, { failGet: true }));
    expect(s.prefs).toEqual(defaultPrefs());
  });

  it('reports a failed save through onSaveError without throwing', async () => {
    const s = await boot(makeStorage({ [KEYS.prefs]: JSON.stringify(validPrefs()) }, { failSet: true }));
    expect(s.prefs).toEqual(validPrefs()); // reading still works
    expect(s.onSaveError).toBeNull();
    expect(() => s.savePrefs()).not.toThrow(); // no listener: silent

    const seen: { section: string; key: string; error: unknown }[] = [];
    s.onSaveError = (e) => seen.push(e);
    s.prefs.lang = 'en';
    expect(() => { s.savePrefs(); s.saveProfile(); s.finishSession(session(1)); }).not.toThrow();
    expect(seen.map((e) => [e.section, e.key])).toEqual([['prefs', KEYS.prefs], ['profile', KEYS.profile], ['stats', KEYS.stats]]);
    expect(seen[0].error).toBeInstanceOf(Error);
    expect((seen[0].error as Error).message).toBe('QuotaExceededError');
    expect(s.prefs.lang).toBe('en');

    s.onSaveError = () => { throw new Error('listener bug'); };
    expect(() => s.savePrefs()).not.toThrow();
    s.onSaveError = null;
    expect(() => s.savePrefs()).not.toThrow();
  });

  it('does not call onSaveError when the save works', async () => {
    const s = await boot(makeStorage());
    const hook = vi.fn<(e: unknown) => void>();
    s.onSaveError = hook;
    s.savePrefs(); s.resetStats();
    expect(hook).not.toHaveBeenCalled();
  });
});
