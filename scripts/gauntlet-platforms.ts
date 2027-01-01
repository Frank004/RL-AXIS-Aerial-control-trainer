// Pilot settings that finish a Gauntlet level on more than one platform.
//
// The pilot's flying is chaotic, and `Math.sin`, `Math.cos`, `Math.atan2` and their like differ in
// the last bit between Node's builds (arm64 and x64, the same version): settings found on a Mac
// do not, as a rule, finish the level on CI's Linux x64. So settings are looked for on one
// platform, replayed on the other, and only those that finish on both are kept (docs/CI.md).
//
//   node --experimental-transform-types scripts/gauntlet-platforms.ts find <level> <tries> <seed> <out.json>
//       every set of settings that finishes the level here and drives on something
//   node --experimental-transform-types scripts/gauntlet-platforms.ts replay <level> <in.json> <out.json>
//       the same list, each entry marked with whether it finishes here
//   node --experimental-transform-types scripts/gauntlet-platforms.ts margin <level> <in.json> <out.json> [starts]
//       for each entry, how many of `starts` runs (20) finish with the car set 1e-9 or so to one side
//
// A different seed looks at different settings. The other platform on a Mac, with Docker:
//   docker run --rm --platform linux/amd64 -v "$PWD":/repo:ro -v <a folder for the lists>:/lists \
//     node:$(cat .nvmrc)-bookworm-slim node --experimental-transform-types /repo/scripts/gauntlet-platforms.ts replay <level> /lists/in.json /lists/out.json
import { readFileSync, writeFileSync } from 'node:fs';
import { RingsSim } from '../src/core/rings/sim.ts';
import { getRingsCourse } from '../src/core/rings/course.ts';
import { gauntletLine } from '../src/core/rings/gauntlet.ts';
import { PILOT_MAX_SEC, runPilot, type PilotRun, type PilotTuning } from '../tests/helpers/gauntlet-pilot.ts';

interface Entry {
  tuning: PilotTuning;
  seconds: number;
  contacts: string[];
  /** Whether it finishes on the platform that replayed it last. */
  here?: { platform: string; ok: boolean; seconds: number; failure: string | null; reached: number };
  /** Runs that finish out of `of` nudged starts, by platform. */
  margin?: Record<string, number>;
  of?: number;
}

const [mode, levelArg, a, b, c] = process.argv.slice(2);
const platform = `${process.platform}/${process.arch}`;
const number = Number(levelArg);
const level = getRingsCourse('gauntlet')[number - 1];
if (!level || !['find', 'replay', 'margin'].includes(mode)) {
  console.error('usage: gauntlet-platforms.ts find|replay|margin <level> ... (see the head of the file)');
  process.exit(1);
}
const line = gauntletLine(number);

const fly = (tuning: PilotTuning, nudge = 0): PilotRun => {
  const sim = new RingsSim({ mapId: 'gauntlet', mode: 'normal', startLevel: number });
  if (nudge) { sim.state.pos[0] += nudge; sim.prev.pos[0] += nudge; }
  return runPilot(sim, level, line, PILOT_MAX_SEC, tuning);
};
/** What tests/rings-gauntlet-pilot.test.ts asks of a run. */
const finishes = (run: PilotRun): boolean => run.cleared && run.ringsPassed === level.rings.length && run.seconds < PILOT_MAX_SEC && run.contacts.length > 0;
const read = (file: string): Entry[] => JSON.parse(readFileSync(file, 'utf8')) as Entry[];

if (mode === 'find') {
  const tries = Number(a);
  let seed = Number(b) >>> 0;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  // Rounded to two decimals, as scripts/gauntlet-sweep.ts does, so that what is pasted flies the run that was found.
  const between = (lo: number, hi: number) => +(lo + (hi - lo) * rnd()).toFixed(2);
  const found: Entry[] = [];
  for (let i = 0; i < tries; i++) {
    const tuning: PilotTuning = { cruise: between(38, 60), lookSec: between(0.3, 0.8), lookMin: between(8, 20), lookMax: between(22, 40), spring: between(2.5, 9), damper: between(2, 6) };
    const run = fly(tuning);
    if (finishes(run)) found.push({ tuning, seconds: run.seconds, contacts: run.contacts });
  }
  writeFileSync(c, JSON.stringify(found));
  console.log(`L${number} ${platform}, seed ${b}: ${found.length} of ${tries} finish`);
} else if (mode === 'replay') {
  const out = read(a).map((e): Entry => {
    const run = fly(e.tuning);
    return { ...e, here: { platform, ok: finishes(run), seconds: run.seconds, failure: run.failure, reached: run.reached } };
  });
  writeFileSync(b, JSON.stringify(out));
  console.log(`L${number} ${platform}: ${out.filter((e) => e.here?.ok).length} of ${out.length} finish here`);
} else {
  const starts = Number(c) || 20;
  const out = read(a).map((e): Entry => {
    let ok = 0;
    for (let i = 1; i <= starts; i++) if (finishes(fly(e.tuning, (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 1e-9))) ok++;
    return { ...e, margin: { ...e.margin, [platform]: ok }, of: starts };
  });
  writeFileSync(b, JSON.stringify(out));
  console.log(`L${number} ${platform}: ${out.map((e) => e.margin?.[platform]).join(' ')} of ${starts} nudged starts finish`);
  for (const e of out) console.log(`  ${JSON.stringify(e.tuning)}, // ${number}: ${e.seconds.toFixed(1)} s, on ${e.contacts.join(' > ')}`);
}
