/**
 * The light a scene is drawn in. There are always the same three lights (scene.ts): a key light that
 * casts the car's shadow, a fill from the sky above and the ground below, and a low rim light from
 * ahead that picks out edges and shines along the decks. A map changes their colours and strengths,
 * never their number or where they stand: the count of lights is part of every lit shader, so one
 * more would compile them all again, and the shadows painted on a floor were drawn for the key
 * light's direction.
 */
export interface LightRig {
  key: number;
  keyPower: number;
  /** The fill on what faces up. */
  sky: number;
  /** The fill on what faces down: the colour the ground throws back. */
  ground: number;
  fillPower: number;
  rim: number;
  rimPower: number;
}

/** The simulator room: the menu, the rounds, practice and the review. */
export const ROOM_LIGHT: LightRig = { key: 0xffffff, keyPower: 2.2, sky: 0xbfd4ff, ground: 0x141a30, fillPower: 1.5, rim: 0x4fe3ff, rimPower: 1 };

const channel = (a: number, b: number, k: number, shift: number): number => Math.round(((a >> shift) & 255) + (((b >> shift) & 255) - ((a >> shift) & 255)) * k) << shift;
const mixHex = (a: number, b: number, k: number): number => channel(a, b, k, 16) | channel(a, b, k, 8) | channel(a, b, k, 0);

/** The light `k` of the way from `a` to `b` (0..1), written into `out`. */
export function mixLight(a: LightRig, b: LightRig, k: number, out: LightRig): LightRig {
  out.key = mixHex(a.key, b.key, k);
  out.keyPower = a.keyPower + (b.keyPower - a.keyPower) * k;
  out.sky = mixHex(a.sky, b.sky, k);
  out.ground = mixHex(a.ground, b.ground, k);
  out.fillPower = a.fillPower + (b.fillPower - a.fillPower) * k;
  out.rim = mixHex(a.rim, b.rim, k);
  out.rimPower = a.rimPower + (b.rimPower - a.rimPower) * k;
  return out;
}
