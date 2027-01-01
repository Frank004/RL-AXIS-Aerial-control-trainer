import { describe, expect, it, vi } from 'vitest';
import { SCREEN_BUTTONS, STICK_TRAVEL, ScreenInput, stickVector } from '../src/app/screen-input.ts';

describe('stickVector', () => {
  it('is proportional up to the travel, with up as +y', () => {
    expect(stickVector(0, 0)).toEqual({ x: 0, y: 0 });
    expect(stickVector(STICK_TRAVEL / 2, 0)).toEqual({ x: 0.5, y: 0 });
    expect(stickVector(0, -STICK_TRAVEL / 2)).toEqual({ x: 0, y: 0.5 });
    expect(stickVector(0, STICK_TRAVEL)).toEqual({ x: 0, y: -1 });
  });

  it('keeps the direction and never grows past 1', () => {
    const v = stickVector(300, -400);
    expect(v.x).toBeCloseTo(0.6);
    expect(v.y).toBeCloseTo(0.8);
    expect(Math.hypot(v.x, v.y)).toBeCloseTo(1);
  });
});

describe('ScreenInput', () => {
  it('centres the stick where the thumb lands and gives it to one finger', () => {
    const s = new ScreenInput();
    expect(s.stickDown(1, 100, 100)).toBe(true);
    expect([s.x, s.y]).toEqual([0, 0]);
    expect(s.stickDown(2, 200, 200)).toBe(false);
    expect(s.stickMove(2, 300, 300)).toBe(false);
    expect(s.stickMove(1, 100 + STICK_TRAVEL, 100)).toBe(true);
    expect([s.x, s.y]).toEqual([1, 0]);
    expect(s.lift(2)).toBe(false);
    expect(s.x).toBe(1);
    expect(s.lift(1)).toBe(true);
    expect([s.x, s.y]).toEqual([0, 0]);
    expect(s.stickMove(1, 0, 0)).toBe(false);
  });

  it('holds the stick and several buttons at once, each by its own finger', () => {
    const s = new ScreenInput();
    s.stickDown(1, 0, 0); s.stickMove(1, 0, -STICK_TRAVEL);
    s.press(2, 'gas'); s.press(3, 'jump'); s.press(4, 'rollLeft');
    expect([s.y, s.held('gas'), s.held('jump'), s.held('rollLeft'), s.held('handbrake')]).toEqual([1, true, true, true, false]);
    s.lift(3);
    expect([s.y, s.held('gas'), s.held('jump')]).toEqual([1, true, false]);
  });

  it('keeps a button down while any finger is on it', () => {
    const s = new ScreenInput();
    s.press(1, 'gas'); s.press(2, 'gas');
    s.lift(1);
    expect(s.held('gas')).toBe(true);
    s.lift(2);
    expect(s.held('gas')).toBe(false);
  });

  it('drops everything at once, tells the view, and ignores the fingers still down', () => {
    const s = new ScreenInput();
    s.onRelease = vi.fn<() => void>();
    s.stickDown(1, 0, 0); s.stickMove(1, STICK_TRAVEL, 0); s.press(2, 'handbrake');
    s.releaseAll();
    expect([s.x, s.y, s.held('handbrake')]).toEqual([0, 0, false]);
    expect(s.onRelease).toHaveBeenCalledOnce();
    expect(s.stickMove(1, STICK_TRAVEL, 0)).toBe(false);
    expect(s.stickDown(3, 0, 0)).toBe(true);
  });
});

describe('the buttons', () => {
  it('are gas, jump, boost, powerslide and air roll left while driving, and air roll left alone in the air', () => {
    const ids = (mode: 'drive' | 'air') => SCREEN_BUTTONS.filter((b) => b.modes.includes(mode)).map((b) => b.id).sort();
    expect(ids('drive')).toEqual(['boost', 'gas', 'handbrake', 'jump', 'rollLeft']);
    expect(ids('air')).toEqual(['rollLeft']);
  });
});
