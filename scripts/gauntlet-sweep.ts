// Looks for pilot settings that finish each Gauntlet level.
// Usage: node --experimental-transform-types scripts/gauntlet-sweep.ts [tries] [levels, e.g. 3 or 5-8] [first]
// `first` stops a level at the first settings that clear it and that drive on something.
//
// tests/rings-gauntlet-pilot.test.ts keeps one set of settings per level as the proof that the
// level can be finished. After a level is edited those settings may stop working: run this and
// paste the line it prints for the level into its world's file (tests/helpers/gauntlet-clears-N.ts). Settings are rounded to two decimals so
// that what is pasted flies exactly the run that was found.
import { RingsSim } from '../src/core/rings/sim.ts';
import { getRingsCourse } from '../src/core/rings/course.ts';
import { gauntletLine } from '../src/core/rings/gauntlet.ts';
import { PILOT_DEFAULT, PILOT_MAX_SEC, runPilot, type PilotTuning } from '../tests/helpers/gauntlet-pilot.ts';

const tries = Number(process.argv[2]) || 400;
const [fromLevel, toLevel] = (process.argv[3] ?? '').includes('-') ? process.argv[3].split('-').map(Number) : [Number(process.argv[3]) || 1, Number(process.argv[3]) || Infinity];
const stopAtFirst = process.argv[4] === 'first';
let seed = 12345;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const between = (a: number, b: number) => +(a + (b - a) * rnd()).toFixed(2);

for (const level of getRingsCourse('gauntlet')) {
  if (level.number < fromLevel || level.number > toLevel) continue;
  const line = gauntletLine(level.number);
  let best: { tuning: PilotTuning; seconds: number; contacts: string[] } | null = null;
  let clears = 0;
  const stops = new Map<string, number>();
  for (let i = 0; i < tries; i++) {
    const tuning: PilotTuning = i === 0 ? PILOT_DEFAULT : {
      cruise: between(38, 60), lookSec: between(0.3, 0.8), lookMin: between(8, 20), lookMax: between(22, 40), spring: between(2.5, 9), damper: between(2, 6),
    };
    const sim = new RingsSim({ mapId: 'gauntlet', mode: 'normal', startLevel: level.number });
    const run = runPilot(sim, level, line, PILOT_MAX_SEC, tuning);
    if (!run.cleared) {
      const where = `${run.failure} after ring ${run.ringsPassed}`;
      stops.set(where, (stops.get(where) ?? 0) + 1);
      continue;
    }
    clears++;
    if (!best || run.seconds < best.seconds) best = { tuning, seconds: run.seconds, contacts: run.contacts };
    if (stopAtFirst && run.contacts.length > 0) { best = { tuning, seconds: run.seconds, contacts: run.contacts }; break; }
  }
  console.log(`L${level.number} ${level.title.en}: ${clears}/${tries} clear`);
  if (best) console.log(`  ${JSON.stringify(best.tuning)}, // ${best.seconds.toFixed(1)} s, on ${best.contacts.join(' > ') || 'nothing'}`);
  const common = [...stops].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, n]) => `${k} ×${n}`).join(', ');
  console.log(`  where the others stopped: ${common}`);
}
