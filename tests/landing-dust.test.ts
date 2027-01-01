import { describe, expect, it } from 'vitest';
import { LAND_DUST_FALL, landingDustStrength } from '../src/app/rings/landing-dust.ts';

const { from, full, flat } = LAND_DUST_FALL;

describe('Dust of a landing', () => {
  it('raises none from a seam, a step or a tapped jump, and only a faint puff from a held one', () => {
    for (const ups of [0, 0.2, 1.4, 5, 11.3]) expect(landingDustStrength(ups, 1)).toBe(0);
    const jump = landingDustStrength(19.1, 1);
    expect(jump).toBeGreaterThan(0);
    expect(jump).toBeLessThan(0.2);
  });

  it('is all there after a fall from the height of a ring, and no more for a higher one', () => {
    expect(landingDustStrength(from, 1)).toBe(0);
    expect(landingDustStrength((from + full) / 2, 1)).toBeCloseTo(0.5, 9);
    expect(landingDustStrength(full, 1)).toBe(1);
    expect(landingDustStrength(90, 1)).toBe(1);
  });

  it('raises none where the deck does not face up: walls, ceilings, the steep of a curve', () => {
    for (const y of [-1, 0, 0.5, flat - 0.01]) expect(landingDustStrength(90, y)).toBe(0);
    expect(landingDustStrength(90, flat)).toBe(1);
  });
});
