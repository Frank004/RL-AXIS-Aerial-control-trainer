import { describe, expect, it } from 'vitest';
import { RESET_CONFIRM_SEC, ResetConfirm } from '../src/core/rings/reset-confirm.ts';

describe('Reset by button or key takes two presses', () => {
  it('asks on the first press and resets on a second one inside the wait', () => {
    const c = new ResetConfirm();
    expect(c.asking).toBe(false);
    expect(c.press()).toBe(false);
    expect(c.asking).toBe(true);
    c.tick(RESET_CONFIRM_SEC - 0.1);
    expect(c.press()).toBe(true);
    expect(c.asking).toBe(false);
    // the pair is used up: the next press asks again
    expect(c.press()).toBe(false);
  });

  it('forgets a first press that was not confirmed in time, so a later press only asks', () => {
    const c = new ResetConfirm();
    c.press();
    for (let t = 0; t < RESET_CONFIRM_SEC + 0.05; t += 1 / 120) c.tick(1 / 120);
    expect(c.asking).toBe(false);
    expect(c.press()).toBe(false);
    expect(c.asking).toBe(true);
  });

  it('is dropped when the try ends another way', () => {
    const c = new ResetConfirm();
    c.press();
    c.cancel();
    expect(c.asking).toBe(false);
    expect(c.press()).toBe(false);
  });

  it('waits long enough to press twice on purpose and not so long that two stray touches add up', () => {
    expect(RESET_CONFIRM_SEC).toBeGreaterThanOrEqual(1.5);
    expect(RESET_CONFIRM_SEC).toBeLessThanOrEqual(4);
  });
});
