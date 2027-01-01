import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { RingsSim } from '../src/core/rings/index.ts';
import { ROOM_LIGHT, mixLight, type LightRig } from '../src/app/light-rig.ts';
import { RINGS_THEMES } from '../src/app/rings/rings-themes.ts';
import { GAUNTLET_WORLDS, LEVELS_PER_WORLD, lightAt } from '../src/app/rings/gauntlet-worlds.ts';
import { RingsWorld } from '../src/app/rings/rings-scene.ts';

const channels = (hex: number): number[] => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
const rigs: [string, LightRig][] = [
  ...Object.values(RINGS_THEMES).map((t): [string, LightRig] => [t.id, t.light]),
  ...GAUNTLET_WORLDS.map((w): [string, LightRig] => [`gauntlet ${w.id}`, w.theme.light]),
];

describe('The light of a scene', () => {
  it('keeps the simulator room as it was: white key, blue sky fill over a dark floor, cyan rim', () => {
    expect(ROOM_LIGHT).toEqual({ key: 0xffffff, keyPower: 2.2, sky: 0xbfd4ff, ground: 0x141a30, fillPower: 1.5, rim: 0x4fe3ff, rimPower: 1 });
  });

  it('gives every map and every Gauntlet world its own light, near the room in strength', () => {
    expect(rigs.length).toBe(Object.keys(RINGS_THEMES).length + GAUNTLET_WORLDS.length);
    for (const [name, l] of rigs) {
      // The scenery was painted under the room's light: a map tints it, it does not relight it.
      expect(l.keyPower, name).toBe(ROOM_LIGHT.keyPower);
      expect(l.fillPower, name).toBe(ROOM_LIGHT.fillPower);
      expect(l.rimPower, name).toBeGreaterThanOrEqual(0.8);
      expect(l.rimPower, name).toBeLessThanOrEqual(1);
      // The key stays close to white, so a colour painted on a model is still that colour in the sun.
      for (const c of channels(l.key)) expect(c, `${name} key`).toBeGreaterThanOrEqual(0xc8);
      for (const c of channels(l.sky)) expect(c, `${name} sky`).toBeGreaterThanOrEqual(0xb0);
    }
  });

  it('lights a deck with the colour of its world, not the room\'s cyan, where the world is not blue', () => {
    const red = (hex: number) => channels(hex)[0], blue = (hex: number) => channels(hex)[2];
    expect(red(RINGS_THEMES.fire.light.rim)).toBeGreaterThan(blue(RINGS_THEMES.fire.light.rim));
    expect(red(RINGS_THEMES.fire.light.ground)).toBeGreaterThan(blue(RINGS_THEMES.fire.light.ground) * 3);
    for (const id of ['forest', 'jungle'] as const) {
      const [r, g, b] = channels(RINGS_THEMES[id].light.rim);
      expect(g, id).toBeGreaterThan(Math.max(r, b));
    }
    expect(RINGS_THEMES.caves.light.rim).not.toBe(ROOM_LIGHT.rim);
  });

  it('blends two lights channel by channel and ends on each of them', () => {
    const a = RINGS_THEMES.fire.light, b = RINGS_THEMES.ice.light, out = { ...ROOM_LIGHT };
    expect(mixLight(a, b, 0, out)).toEqual(a);
    expect(mixLight(a, b, 1, out)).toEqual(b);
    const half = mixLight(a, b, 0.5, out);
    channels(half.rim).forEach((c, i) => expect(Math.abs(c - (channels(a.rim)[i] + channels(b.rim)[i]) / 2)).toBeLessThanOrEqual(0.5));
  });

  it('turns one Gauntlet world\'s light into the next across the end of its last level, and nowhere else', () => {
    const out = { ...ROOM_LIGHT };
    const [meadow, grove] = GAUNTLET_WORLDS;
    expect(lightAt(1, 0.9, out)).toEqual(meadow.theme.light);
    expect(lightAt(LEVELS_PER_WORLD, 0, out)).toEqual(meadow.theme.light);
    expect(lightAt(LEVELS_PER_WORLD, 1, out)).toEqual(grove.theme.light);
    const mid = { ...lightAt(LEVELS_PER_WORLD, 0.8, out) };
    expect(mid).not.toEqual(meadow.theme.light);
    expect(mid).not.toEqual(grove.theme.light);
    expect(lightAt(LEVELS_PER_WORLD + 1, 0, out)).toEqual(grove.theme.light);
    // The last world has nowhere to go.
    expect(lightAt(GAUNTLET_WORLDS.length * LEVELS_PER_WORLD, 1, out)).toEqual(GAUNTLET_WORLDS[GAUNTLET_WORLDS.length - 1].theme.light);
  });

  it('hands the scene a map\'s light with its sky and fog', () => {
    expect(RingsWorld.themeFor({ mapId: 'fire', number: 1 }).light).toBe(RINGS_THEMES.fire.light);
    expect(RingsWorld.themeFor({ mapId: 'gauntlet', number: 7 }).light).toBe(GAUNTLET_WORLDS[1].theme.light);
  });

  it('says each frame what light the car is in: the map\'s own, and in the Gauntlet its world\'s', () => {
    for (const [mapId, light] of [['fire', RINGS_THEMES.fire.light], ['gauntlet', GAUNTLET_WORLDS[0].theme.light]] as const) {
      const world = new RingsWorld(new THREE.Scene());
      world.setActive(true);
      const sim = new RingsSim({ mapId, mode: 'normal', route: 'endless' });
      expect(world.sync(sim, 0, 'chase', 0, 1 / 60).light, mapId).toEqual(light);
      world.dispose();
    }
  });
});
