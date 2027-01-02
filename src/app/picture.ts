import type { Prefs } from './store-decode.ts';
import type { SceneryDetail } from './rings/scenery-detail.ts';

/**
 * How heavy the picture is: three levels a person can take whole, each of them a set of the
 * settings below it on the screen, and the one advised for the device the game runs on.
 * What nobody has chosen follows the advice; what somebody has chosen is left alone.
 */
export const PICTURE_LEVELS = ['light', 'balanced', 'high'] as const;
export type PictureLevel = (typeof PICTURE_LEVELS)[number];

export interface Picture { scenery: SceneryDetail; mist: boolean; effects: boolean }
export const PICTURES: Record<PictureLevel, Picture> = {
  light: { scenery: 'low', mist: false, effects: false },
  // What a phone starts with (the owner, 2027-01-02): the scenery in low poly until mid poly has been tried on one.
  balanced: { scenery: 'low', mist: false, effects: true },
  high: { scenery: 'mid', mist: true, effects: true },
};

/** What draws the picture: the processor alone, a phone or tablet, or a computer with a graphics card. */
export type Device = 'processor' | 'touch' | 'computer';
const ADVICE: Record<Device, PictureLevel> = { processor: 'light', touch: 'balanced', computer: 'high' };
export const advised = (device: Device): PictureLevel => ADVICE[device];

let processor = false;
/** Told once by the 3D scene: there is no graphics card behind this browser. */
export function noteProcessorDrawing(v: boolean): void { processor = v; }
export function device(): Device {
  if (processor) return 'processor';
  return typeof matchMedia !== 'undefined' && matchMedia('(hover: none) and (pointer: coarse)').matches ? 'touch' : 'computer';
}

type Chosen = Pick<Prefs, 'scenery' | 'mist' | 'effects'>;
/** The picture in use: what was chosen, and the advice for the rest. */
export function pictureOf(p: Chosen, on: Device = device()): Picture {
  // Whoever has put the effects out has asked for a light picture: the rest goes with it.
  const advice = PICTURES[p.effects ? advised(on) : 'light'];
  return { scenery: p.scenery ?? advice.scenery, mist: p.mist ?? advice.mist, effects: p.effects };
}
/** Whether the mist is drawn now: a machine that has fallen to its lightest drawing (`low`) goes without, unless it is the person who put the effects out and the mist in. */
export const mistShown = (p: Chosen, low: boolean, on: Device = device()): boolean => pictureOf(p, on).mist && (!low || !p.effects);
/** The level the picture in use amounts to, or null when it is a mixture of a person's own. */
export function levelOf(p: Chosen, on: Device = device()): PictureLevel | null {
  const now = pictureOf(p, on);
  return PICTURE_LEVELS.find((l) => PICTURES[l].scenery === now.scenery && PICTURES[l].mist === now.mist && PICTURES[l].effects === now.effects) ?? null;
}
