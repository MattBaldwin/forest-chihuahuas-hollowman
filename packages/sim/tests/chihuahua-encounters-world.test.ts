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

  function game(chihuahuaEncounters?: boolean, content = CONTENT) {
    const sim = createSim({
      seed: 'chihuahua-encounters',
      mode: 'SINGLE_PLAYER',
      world,
      content,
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

  it('waits for its owner while they are down: one mid-recruitment never vanishes', () => {
    // Bites that put a player down at once.
    const content = loadGameContent();
    for (const t of content.all(ChihuahuaType)) (t.baseStats as { damage: number }).damage = 1e4;
    const { sim, wild } = game(true, content);
    let dog: number | undefined;
    for (let t = 0; t < 20 * (PRESET.first.withinSeconds + 1) && dog === undefined; t++) {
      sim.tickOnce();
      dog = wild()[0];
    }
    expect(dog).toBeDefined();
    // Stand beside it and stay after it growls: it bites, and the player goes down.
    const me = sim.playerEntity('p')!;
    const at = sim.snapshot().entities[dog!]!.transform!;
    const m = sim.getPlayerMotion('p')!;
    sim.setPlayerMotion('p', { ...m, x: at.x, y: at.y + 0.05, z: at.z + 1, vx: 0, vy: 0, vz: 0 });
    sim.warnCreature(dog!, me);
    let down = false;
    for (let t = 0; t < 20 * 10 && !down; t++) {
      sim.tickOnce();
      down = sim.snapshot().entities[me]!.combat?.action === 'DEFEATED';
    }
    expect(down).toBe(true);
    // A minute later it is still there.
    for (let t = 0; t < 20 * 60; t++) sim.tickOnce();
    expect(wild()).toContain(dog);
  });

  it('switched off (every shipped preset), never; so nothing can be recruited (#64 part b)', () => {
    expect(CONTENT.all(SessionPresetType).every((p) => !p.chihuahuaEncounters.enabled)).toBe(true);
    const { sim, wild } = game();
    sim.events.drain();
    for (let t = 0; t < 20 * (PRESET.first.withinSeconds + 10); t++) sim.tickOnce();
    expect(wild()).toEqual([]);
    // The recruitment screens draw only from these: an empty wild list, an empty party.
    expect(sim.wildChihuahuaSync()).toMatchObject({ chihuahuas: [] });
    expect(sim.partySync('p')).toMatchObject({ party: { members: [] } });
    expect(sim.events.drain().filter((e) => e.type.startsWith('CHIHUAHUA_'))).toEqual([]);
    const self = sim.playerEntity('p')!;
    expect(sim.handleIntent('p', { type: 'RECRUIT', targetEntity: self, method: 0 })).toMatchObject(
      { ok: false },
    );
  });
});
