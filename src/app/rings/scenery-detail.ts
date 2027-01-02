/**
 * How finely the maps' scenery is made: `low`, the low poly scenery of few, big faces, or
 * `mid`, with more of them where they show (the land beside the course, what grows on it, the map's
 * mountains). The far rows on the horizon are the same in both: shades in layers, in their own haze
 * (the owner, 2027-01-02). A level is built one way or the other, so a change shows from the next run on.
 *
 * `?scenery=low` or `?scenery=mid` in the address holds it whatever the settings say, to set the two
 * side by side or to measure one against the other.
 */
export type SceneryDetail = 'low' | 'mid';
export const SCENERY_DETAILS: readonly SceneryDetail[] = ['low', 'mid'];

const asked = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('scenery');
const held: SceneryDetail | null = asked === 'low' || asked === 'mid' ? asked : null;
let detail: SceneryDetail = held ?? 'mid';

export const sceneryDetail = (): SceneryDetail => detail;
export function setSceneryDetail(d: SceneryDetail): void { detail = held ?? d; }
