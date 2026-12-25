import {
  ChihuahuaType,
  SessionPresetType,
  ZoneType,
  loadGameContent,
  worldContent,
} from '@fch/content';
import { generateWorld, type WorldData } from '@fch/worldgen';
import { beforeAll, describe, expect, it } from 'vitest';
import { meetableBy } from '../src/chihuahua/encounters';
import { createSim } from '../src/sim';

/*
 * Wild chihuahua encounters in a generated world, one new game from the start (#64): the real
 * terrain, zones, sight and nav grid. The rules themselves are tested on fakes in
 * chihuahua-encounters.test.ts.
 */

const CONTENT = loadGameContent();
const PRESET = CONTENT.all(SessionPresetType)[0]!.chihuahuaEncounters;
const RING = new Map<string, number>(CONTENT.all(ZoneType).map((z) => [z.id, z.ring]));

describe('wild chihuahua encounters in a generated world (#64)', () => {
  let world: WorldData;
  beforeAll(() => {
    world = generateWorld({ seed: 'chihuahua-encounters', ...worldContent(CONTENT) });
  });

  function game(chihuahuaEncounters?: boolean) {
    const sim = createSim({
      seed: 'chihuahua-encounters',
      mode: 'SINGLE_PLAYER',
      world,
      content: CONTENT,
      ...(chihuahuaEncounters !== undefined ? { chihuahuaEncounters } : {}),
    });
    sim.addPlayer('p', { displayName: 'P' });
    const wild = () =>
      Object.keys(sim.snapshot().entities)
        .map(Number)
        .filter((eid) => sim.wildChihuahua(eid) !== undefined);
    return { sim, wild };
  }

  it('switched on, the first one turns up near camp in the opening minutes of a new game', () => {
    const { sim, wild } = game(true);
    const ticks = (s: number) => Math.round(s * 20);
    for (let t = 0; t < ticks(PRESET.first.afterSeconds) - 1; t++) sim.tickOnce();
    expect(wild()).toEqual([]);
    let found: number | undefined;
    for (let t = 0; t < ticks(PRESET.first.withinSeconds) && found === undefined; t++) {
      sim.tickOnce();
      found = wild()[0];
    }
    expect(found).toBeDefined();
    expect(sim.tick / 20).toBeLessThanOrEqual(PRESET.first.withinSeconds + 0.5);
    // A common the player can win, out where they can reach it.
    const def = CONTENT.require(ChihuahuaType, sim.wildChihuahua(found!)!);
    expect(def.rarity).toBe(PRESET.first.rarity);
    expect(meetableBy(def, PRESET.first.offerableItems)).toBe(true);
    const e = sim.snapshot().entities;
    const dog = e[found!]!.transform!;
    const me = e[sim.playerEntity('p')!]!.transform!;
    const away = Math.hypot(dog.x - me.x, dog.z - me.z);
    expect(away).toBeGreaterThan(PRESET.spawnMin - 1);
    expect(away).toBeLessThan(PRESET.spawnMax + 1);
    // In a zone of the first ring or two.
    const zone = sim.zoneAt(dog)!.id;
    expect(RING.get(zone)).toBeLessThanOrEqual(PRESET.first.maxRing);
    expect(def.spawn.some((r) => r.zone === zone)).toBe(true);
  });

  it('switched off (every shipped preset), never', () => {
    const { sim, wild } = game();
    for (let t = 0; t < 20 * (PRESET.first.withinSeconds + 10); t++) sim.tickOnce();
    expect(wild()).toEqual([]);
  });
});
