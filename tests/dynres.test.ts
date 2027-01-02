import { describe, expect, it } from 'vitest';
import { DynamicResolution, HeavyLook, LowDetail } from '../src/app/dynres.ts';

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

describe('low detail', () => {
  it('comes on when the resolution has fallen to its lowest steps', () => {
    const d = new LowDetail();
    d.update(1, false);
    d.update(0.7, false);
    expect(d.low).toBe(false);
    d.update(0.6, false);
    expect(d.low).toBe(true);
  });

  it('stays on while something is played, however the resolution climbs back: the floor does not change its look in a flight', () => {
    const d = new LowDetail();
    d.update(0.5, false);
    for (const scale of [0.6, 0.7, 0.85, 1]) {
      d.update(scale, false);
      expect(d.low).toBe(true);
    }
  });

  it('is looked at afresh when nothing is played, and not let go while the resolution is still at the bottom', () => {
    const d = new LowDetail();
    d.update(0.6, false);
    d.update(0.6, true);
    expect(d.low).toBe(true);
    d.update(0.7, true);
    expect(d.low).toBe(false);
    d.update(0.7, false);
    expect(d.low).toBe(false);
  });
});

describe('the realistic picture gives way before the resolution does', () => {
  it('is shed at the first step down of the resolution while it is drawn, and not for a step taken without it', () => {
    const h = new HeavyLook();
    h.update(1, true, false);
    expect(h.shed).toBe(false);
    h.update(0.85, false, false); // the setting is off: the slow frames are not its doing
    expect(h.shed).toBe(false);
    h.update(0.85, true, false);
    expect(h.shed).toBe(true);
  });

  it('stays shed for the rest of what is played, and is tried again from a menu', () => {
    const h = new HeavyLook();
    h.update(0.85, true, false);
    for (const scale of [0.85, 1, 1]) {
      h.update(scale, false, false);
      expect(h.shed).toBe(true);
    }
    h.update(1, false, true);
    expect(h.shed).toBe(false);
  });
});
