/**
 * Where the on-screen controls sit and how big they are. Data and arithmetic only, no DOM: the controls over the
 * game and the editor that moves them both ask `place`, so what is arranged is what is played.
 *
 * A control nobody moved keeps its factory place, counted in pixels from the corner under its thumb. A moved one is
 * kept as a fraction of the screen, one set per kind of play and way of holding the phone. Everything is stored for
 * a right-handed layout: the left-handed one is its mirror image, made here.
 */
import { SCREEN_BUTTONS, type ScreenButtonId, type ScreenMode } from './screen-input.ts';

/** What can be moved: the stick, every button, and the boost gauge of Rings. */
export type LayoutItem = 'stick' | ScreenButtonId | 'meter';
export const LAYOUT_ITEMS: readonly LayoutItem[] = ['stick', 'gas', 'jump', 'boost', 'handbrake', 'roll', 'meter'];
export type LayoutKey = `${ScreenMode}-${'portrait' | 'landscape'}`;
export const LAYOUT_KEYS: readonly LayoutKey[] = ['drive-portrait', 'drive-landscape', 'air-portrait', 'air-landscape'];

/** The centre of a control, as fractions of the screen from its top left. */
export interface Spot { x: number; y: number }
export type ScreenLayout = Partial<Record<LayoutKey, Partial<Record<LayoutItem, Spot>>>>;
export type ScreenSizes = Record<LayoutItem, number>;

/** Size of a control, 1 being the factory size. */
export const SIZE_LIMITS = { min: 0.7, max: 1.5, step: 0.05 } as const;
export const defaultSizes = (): ScreenSizes => ({ stick: 1, gas: 1, jump: 1, boost: 1, handbrake: 1, roll: 1, meter: 1 });

/** How the screen is held. `compact`: a phone on its side, where the buttons go three across. */
export interface Hold { portrait: boolean; compact: boolean }
export const layoutKey = (mode: ScreenMode, hold: Hold): LayoutKey => `${mode}-${hold.portrait ? 'portrait' : 'landscape'}`;

export interface LayoutPrefs { screenLayout: ScreenLayout; screenSizes: ScreenSizes; screenMirror: boolean }

/** Which controls a kind of play has. */
export function itemsOf(mode: ScreenMode): LayoutItem[] {
  return LAYOUT_ITEMS.filter((i) => i === 'stick' || (i === 'meter' ? mode === 'drive' : SCREEN_BUTTONS.some((b) => b.id === i && b.modes.includes(mode))));
}

/** Rounded so the page and the store carry short numbers. */
const r = (n: number) => Math.round(n * 1e4) / 1e4;

const BUTTON = 76, GAP = 10, STICK = 132, METER = 112;
export function sizeOf(item: LayoutItem, sizes: ScreenSizes): { w: number; h: number } {
  const k = sizes[item];
  if (item === 'stick') return { w: STICK * k, h: STICK * k };
  if (item === 'meter') return { w: METER * k, h: METER * k };
  return { w: (item === 'boost' ? 2 * BUTTON + GAP : BUTTON) * k, h: BUTTON * k };
}

/** Columns counted from the edge of the screen, rows from the bottom. Boost takes two columns: it sits at 0.5. */
const GRID: Record<'tall' | 'compact' | 'air', Partial<Record<LayoutItem, readonly [col: number, row: number]>>> = {
  tall: { boost: [0.5, 0], gas: [0, 1], jump: [1, 1], roll: [0, 2], handbrake: [1, 2] },
  compact: { boost: [0.5, 0], gas: [2, 0], jump: [0, 1], roll: [1, 1], handbrake: [2, 1] },
  air: { roll: [0, 0] },
};
const gridOf = (mode: ScreenMode, hold: Hold) => GRID[mode === 'air' ? 'air' : hold.compact ? 'compact' : 'tall'];
/** One cell takes the largest button, so no two can overlap in the factory arrangement. */
function cell(mode: ScreenMode, hold: Hold, sizes: ScreenSizes): number {
  return BUTTON * Math.max(...Object.keys(gridOf(mode, hold)).map((i) => sizes[i as LayoutItem]));
}
/** How much taller than the factory's the block of buttons is: what sits over it moves up by this. */
export function blockRise(mode: ScreenMode, hold: Hold, sizes: ScreenSizes): number {
  const rows = mode === 'air' ? 1 : hold.compact ? 2 : 3;
  return rows * (cell(mode, hold, sizes) - BUTTON);
}
/**
 * A phone on its side is too short for the gauge over enlarged buttons: it would climb onto the clock and the pause
 * button. It then stands beside them, this many pixels further in than they start; null while it fits on top.
 */
export function gaugeBeside(hold: Hold, sizes: ScreenSizes): number | null {
  return hold.compact && blockRise('drive', hold, sizes) > 24 ? r(3 * (cell('drive', hold, sizes) + GAP)) : null;
}
/** How much more room than the factory's the corners need when a control is enlarged (the guide keeps clear of it). */
export const cornerExtra = (sizes: ScreenSizes): number => Math.max(0, STICK * (sizes.stick - 1), BUTTON * (sizes.roll - 1));

/** CSS for the centre of a control (`left`, `top`) inside a layer as large as the screen, and its size in pixels. */
export interface Placed { left: string; top: string; w: number; h: number }

/** Where a control goes. Null for the gauge nobody moved: the stylesheet has a place for it on every screen. */
export function place(item: LayoutItem, mode: ScreenMode, hold: Hold, p: LayoutPrefs): Placed | null {
  const { w, h } = sizeOf(item, p.screenSizes);
  const spot = p.screenLayout[layoutKey(mode, hold)]?.[item];
  if (spot) {
    const x = p.screenMirror ? 1 - spot.x : spot.x;
    // Held inside the screen here and not when it was stored: another phone, or a larger size, still shows all of it.
    return {
      left: `clamp(calc(var(--sal) + ${r(w / 2)}px), ${r(x * 100)}%, calc(100% - var(--sar) - ${r(w / 2)}px))`,
      top: `clamp(calc(var(--sat) + ${r(h / 2)}px), ${r(spot.y * 100)}%, calc(100% - var(--sab) - ${r(h / 2)}px))`,
      w, h,
    };
  }
  if (item === 'meter') return null;
  if (item === 'stick') {
    const dx = r(10 + w / 2), dy = r(6 + h / 2);
    return { left: p.screenMirror ? `calc(100% - var(--sar) - ${dx}px)` : `calc(var(--sal) + ${dx}px)`, top: `calc(100% - var(--sab) - ${dy}px)`, w, h };
  }
  const [col, row] = gridOf(mode, hold)[item] ?? [0, 0];
  const c = cell(mode, hold, p.screenSizes);
  const dx = r(col * (c + GAP) + c / 2), dy = r(row * (c + GAP) + c / 2);
  return {
    left: p.screenMirror ? `calc(max(14px, var(--sal)) + ${dx}px)` : `calc(100% - max(14px, var(--sar)) - ${dx}px)`,
    top: `calc(100% - max(16px, calc(var(--sab) + 8px)) - ${dy}px)`,
    w, h,
  };
}

/** The area where a thumb brings the stick up: the half of the screen the stick rests on, and always all round it. */
export function stickZone(mode: ScreenMode, hold: Hold, p: LayoutPrefs): { side: 'left' | 'right'; width: string; height: string } {
  const spot = p.screenLayout[layoutKey(mode, hold)]?.stick;
  if (!spot) return { side: p.screenMirror ? 'right' : 'left', width: '54%', height: '66%' };
  const x = p.screenMirror ? 1 - spot.x : spot.x;
  const side = x <= 0.5 ? 'left' : 'right', reach = r(sizeOf('stick', p.screenSizes).w / 2);
  return { side, width: `max(54%, calc(${r((side === 'left' ? x : 1 - x) * 100)}% + ${reach}px))`, height: `max(66%, calc(${r((1 - spot.y) * 100)}% + ${reach}px))` };
}

/** The layout with one control moved to where it is seen now, `x` and `y` as fractions of the screen. */
export function withSpot(p: LayoutPrefs, key: LayoutKey, item: LayoutItem, x: number, y: number): ScreenLayout {
  const in01 = (n: number) => r(Math.min(1, Math.max(0, n)));
  return { ...p.screenLayout, [key]: { ...p.screenLayout[key], [item]: { x: in01(p.screenMirror ? 1 - x : x), y: in01(y) } } };
}

/** One control at a size, or all of them. */
export function withSize(sizes: ScreenSizes, item: LayoutItem | 'all', k: number): ScreenSizes {
  const v = r(Math.min(SIZE_LIMITS.max, Math.max(SIZE_LIMITS.min, Number.isFinite(k) ? k : 1)));
  const next = { ...sizes };
  for (const i of item === 'all' ? LAYOUT_ITEMS : [item]) next[i] = v;
  return next;
}
