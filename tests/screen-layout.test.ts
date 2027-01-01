import { describe, expect, it } from 'vitest';
import { blockRise, defaultSizes, gaugeBeside, itemsOf, place, stickZone, withSize, withSpot, type Hold, type LayoutItem, type LayoutPrefs } from '../src/app/screen-layout.ts';
import type { ScreenMode } from '../src/app/screen-input.ts';

const TALL: Hold = { portrait: true, compact: false }, SIDE: Hold = { portrait: false, compact: true };
const prefs = (o: Partial<LayoutPrefs> = {}): LayoutPrefs => ({ screenLayout: {}, screenSizes: defaultSizes(), screenMirror: false, ...o });
/** The CSS lengths `place` writes, worked out for a screen with no notch. */
function px(css: string, size: number): number {
  const js = css.replace(/var\(--sa.\)/g, '0').replace(/calc/g, '').replace(/clamp\(/g, 'clamp(').replace(/max\(/g, 'Math.max(').replace(/([\d.]+)%/g, (_, n) => String((+n / 100) * size)).replace(/([\d.]+)px/g, '$1');
  return new Function('clamp', `return ${js}`)((a: number, v: number, b: number) => Math.max(a, Math.min(v, b))) as number;
}
const box = (i: LayoutItem, m: ScreenMode, h: Hold, p: LayoutPrefs, W: number, H: number) => {
  const a = place(i, m, h, p)!, x = px(a.left, W), y = px(a.top, H);
  return { l: x - a.w / 2, r: x + a.w / 2, t: y - a.h / 2, b: y + a.h / 2, x, y };
};
const SCREENS: [Hold, number, number][] = [[TALL, 390, 844], [TALL, 320, 568], [SIDE, 844, 390], [SIDE, 667, 375]];

describe('the factory layout', () => {
  it('keeps the places the controls had before they could be moved', () => {
    const at = (i: LayoutItem, m: ScreenMode, h: Hold, W: number, H: number) => { const b = box(i, m, h, prefs(), W, H); return [W - b.r, H - b.b]; };
    expect(at('boost', 'drive', TALL, 390, 844)).toEqual([14, 16]);
    expect(at('gas', 'drive', TALL, 390, 844)).toEqual([14, 102]);
    expect(at('handbrake', 'drive', TALL, 390, 844)).toEqual([100, 188]);
    expect(at('gas', 'drive', SIDE, 844, 390)).toEqual([186, 16]);
    expect(at('jump', 'drive', SIDE, 844, 390)).toEqual([14, 102]);
    expect(at('roll', 'air', TALL, 390, 844)).toEqual([14, 16]);
    expect(box('stick', 'drive', TALL, prefs(), 390, 844)).toMatchObject({ x: 76, y: 772 });
    expect(place('meter', 'drive', TALL, prefs())).toBeNull();
    expect(blockRise('drive', TALL, defaultSizes())).toBe(0);
  });

  it.each(SCREENS)('never lays one button over another, nor off the screen, at any size (%o %i x %i)', (h, W, H) => {
    for (const one of ['all', 'gas', 'boost'] as const) for (const k of [0.7, 1, 1.5]) for (const screenMirror of [false, true]) {
      const p = prefs({ screenSizes: withSize(defaultSizes(), one, k), screenMirror });
      const all = itemsOf('drive').filter((i) => i !== 'stick' && i !== 'meter').map((i) => box(i, 'drive', h, p, W, H));
      for (const [n, a] of all.entries()) {
        expect(Math.min(a.l, a.t, W - a.r, H - a.b)).toBeGreaterThanOrEqual(0);
        for (const b of all.slice(n + 1)) expect(a.r <= b.l + 0.01 || b.r <= a.l + 0.01 || a.b <= b.t + 0.01 || b.b <= a.t + 0.01).toBe(true);
      }
    }
  });
});

it('stands the gauge beside enlarged buttons on a phone on its side, clear of them, and nowhere else', () => {
  const big = withSize(defaultSizes(), 'all', 1.5);
  expect(gaugeBeside(SIDE, defaultSizes())).toBeNull();
  expect(gaugeBeside(TALL, big)).toBeNull();
  const gas = box('gas', 'drive', SIDE, prefs({ screenSizes: big }), 844, 390);
  expect(14 + gaugeBeside(SIDE, big)!).toBeGreaterThanOrEqual(844 - gas.l);
});

describe('a layout of the player', () => {
  it('is mirrored for the left hand, moved controls included, and back again', () => {
    const p = prefs({ screenMirror: true });
    expect(box('gas', 'drive', TALL, p, 390, 844).l).toBe(14);
    expect(box('stick', 'drive', TALL, p, 390, 844).x).toBe(390 - 76);
    expect(stickZone('drive', TALL, p).side).toBe('right');
    p.screenLayout = withSpot(p, 'drive-portrait', 'gas', 0.25, 0.5);
    expect(box('gas', 'drive', TALL, p, 400, 800)).toMatchObject({ x: 100, y: 400 });
    expect(box('gas', 'drive', TALL, { ...p, screenMirror: false }, 400, 800).x).toBe(300);
  });

  it('belongs to one way of holding the phone and one kind of play', () => {
    const p = prefs();
    p.screenLayout = withSpot(p, 'drive-portrait', 'roll', 0.5, 0.5);
    expect(place('roll', 'drive', SIDE, p)).toEqual(place('roll', 'drive', SIDE, prefs()));
    expect(place('roll', 'air', TALL, p)).toEqual(place('roll', 'air', TALL, prefs()));
  });

  it('never leaves a control partly off the screen', () => {
    const p = prefs({ screenSizes: withSize(defaultSizes(), 'all', 1.5) });
    p.screenLayout = withSpot(p, 'drive-portrait', 'gas', 7, -3);
    expect(box('gas', 'drive', TALL, p, 390, 844)).toMatchObject({ r: 390, t: 0 });
  });

  it('brings the stick up all round where it rests', () => {
    const p = prefs();
    p.screenLayout = withSpot(p, 'drive-portrait', 'stick', 0.45, 0.2);
    const z = stickZone('drive', TALL, p);
    expect([z.side, Math.round(px(z.width, 400)), Math.round(px(z.height, 800))]).toEqual(['left', 246, 706]);
  });

  it('takes sizes within the slider only', () => {
    expect(withSize(defaultSizes(), 'gas', 9)).toEqual({ ...defaultSizes(), gas: 1.5 });
    expect(withSize(defaultSizes(), 'all', Number.NaN)).toEqual(defaultSizes());
  });
});
