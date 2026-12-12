import { describe, expect, it } from 'vitest';
import { DynamicResolution } from '../src/app/dynres.ts';

const run = (d: DynamicResolution, ms: number, seconds: number) => {
  for (let t = 0; t < seconds * 1000; t += ms) d.update(ms);
};

describe('dynamic resolution', () => {
  it('keeps full resolution at a steady 60 or 120 fps', () => {
    const d = new DynamicResolution();
    run(d, 16.7, 30);
    run(d, 8.3, 30);
    expect(d.scale).toBe(1);
  });

  it('ignores a single long frame (level load) and hidden-tab gaps', () => {
    const d = new DynamicResolution();
    run(d, 16.7, 5);
    d.update(120);
    d.update(4000);
    run(d, 16.7, 5);
    expect(d.scale).toBe(1);
  });

  it('steps down while frames stay slow, to the lowest step at most', () => {
    const d = new DynamicResolution();
    run(d, 33, 4);
    expect(d.scale).toBeLessThan(1);
    run(d, 33, 60);
    expect(d.scale).toBe(0.5);
  });

  it('climbs back when there is headroom', () => {
    const d = new DynamicResolution();
    run(d, 33, 3);
    const low = d.scale;
    run(d, 16.7, 30);
    expect(d.scale).toBeGreaterThan(low);
    expect(d.scale).toBe(1);
  });

  it('does not bounce: a step up that brings the slowdown back is held off', () => {
    const d = new DynamicResolution();
    // A machine that only holds 60 fps below full resolution.
    let changes = 0;
    for (let t = 0; t < 50_000; ) {
      const ms = d.scale === 1 ? 26 : 16.7;
      if (d.update(ms)) changes++;
      t += ms;
    }
    expect(d.scale).toBe(0.85);
    expect(changes).toBeLessThanOrEqual(3);
  });
});
