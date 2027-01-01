import { StartScenarioType, loadGameContent, worldContent } from '@fch/content';
import type { SimEvent } from '@fch/protocol';
import { TerrainQueries, generateWorld, type WorldData } from '@fch/worldgen';
import { describe, expect, it } from 'vitest';
import { FLAT_GROUND } from '../src/physics/static-world';
import { createSim, type Sim } from '../src/sim';
import { startStateForScenario, type GameStartState } from '../src/start/start-state';

/**
 * #306: a game started from a described state (a test start now, a save later) is built through
 * the normal rules, and its player starts on dry, walkable ground on a trail.
 */
const content = loadGameContent();
const ME = 'local';

const worlds = new Map<string, WorldData>();
function world(seed: string): WorldData {
  let w = worlds.get(seed);
  if (!w) {
    w = generateWorld({ seed, ...worldContent(content), vegetation: false });
    worlds.set(seed, w);
  }
  return w;
}

function scenario(name: string): GameStartState {
  const s = startStateForScenario(content, `start-scenario.${name}`, ME);
  if (!s) throw new Error(`no scenario ${name}`);
  return s;
}

/** A single-player game, started from `start` (or new), with its events kept. */
function game(seed: string, start?: GameStartState) {
  const sim = createSim({
    seed,
    mode: 'SINGLE_PLAYER',
    world: world(seed),
    ...(start ? { start } : {}),
  });
  const eid = sim.addPlayer(ME, { displayName: 'Ana' });
  // What joining raised (the start's XP, level-ups, gear), as a client would be sent it.
  const events: SimEvent[] = [...sim.events.peek()];
  return { sim, eid, events };
}

/** Everything a client is synced on join, as plain data. */
function state(sim: Sim) {
  return {
    snapshot: sim.snapshot(),
    phase: sim.phaseSync(),
    inventory: sim.getInventory(ME),
    equipment: sim.getEquipment(ME),
    stats: sim.getStats(ME),
    progression: sim.getProgression(ME),
    stash: sim.stash.get(),
    light: sim.lightSync(ME),
  };
}

const counts = (slots: readonly ({ itemId: string; count: number } | null)[]) => {
  const out: Record<string, number> = {};
  for (const s of slots) if (s) out[s.itemId] = (out[s.itemId] ?? 0) + s.count;
  return out;
};
const listed = (list: readonly { item: string; count: number }[]) => {
  const out: Record<string, number> = {};
  for (const s of list) out[s.item] = (out[s.item] ?? 0) + s.count;
  return out;
};

describe('a game started from a described state (#306)', () => {
  it('from scratch is exactly a new game, at the start and 100 ticks in', () => {
    const fresh = game('start-a');
    const scratch = game('start-a', scenario('scratch'));
    expect(state(scratch.sim)).toEqual(state(fresh.sim));
    // And it raised the same events: nothing a client would see differently.
    expect(scratch.events).toEqual(fresh.events);
    for (let t = 0; t < 100; t++) {
      fresh.sim.tickOnce();
      scratch.sim.tickOnce();
    }
    expect(state(scratch.sim)).toEqual(state(fresh.sim));
  });

  for (const name of ['midway', 'endgame'] as const) {
    it(`${name}: day, level, perks, gear, pack, stash and charge come through the rules`, () => {
      const def = content.require(StartScenarioType, `start-scenario.${name}`);
      const fresh = game('start-b');
      const { sim, events } = game('start-b', scenario(name));

      expect(sim.phaseClock).toMatchObject({ day: def.day, phase: def.phase });
      // XP is awarded, so the level and its perks follow from the curve.
      expect(sim.getProgression(ME)?.level).toBe(def.player.level);
      const xp = events.find((e) => e.type === 'XP_CHANGED');
      expect(xp).toMatchObject({ source: 'START', levelsGained: def.player.level - 1 });
      expect(events.some((e) => e.type === 'PLAYER_LEVELED_UP')).toBe(true);
      const stats = sim.getStats(ME)!;
      const base = fresh.sim.getStats(ME)!;
      expect(stats.STAMINA_MAX).toBeGreaterThan(base.STAMINA_MAX);
      expect(stats.ARMOR).toBeGreaterThan(base.ARMOR);

      // Gear is worn, each item in a slot of its kind, nothing left over in the pack.
      const worn = Object.values(sim.getEquipment(ME)!)
        .filter((s) => s !== null)
        .map((s) => s!.itemId)
        .sort();
      expect(worn).toEqual([...def.equipped].sort());
      expect(counts(sim.getInventory(ME)!.slots)).toEqual(listed(def.inventory));
      expect(counts(sim.stash.get().slots)).toEqual(listed(def.stash));

      const light = sim.lightSync(ME) as Extract<SimEvent, { type: 'LIGHT_CHANGED' }>;
      expect(light.charge / light.chargeMax).toBeCloseTo(def.flashlightCharge, 6);
      // Lit when the start is dark, off in full daylight (#397 blind review).
      expect(light.on, `${def.id} at ${sim.snapshot().phase ?? def.phase}`).toBe(
        def.phase !== undefined && def.phase !== 'DAY' && def.flashlightCharge > 0,
      );
    });
  }

  it('keeps the start day and phase when the session length is set before the first tick', () => {
    const sim = createSim({
      seed: 'start-c',
      mode: 'MULTIPLAYER',
      start: { day: 5, phase: 'DUSK' },
    });
    sim.setSessionLength('LONG');
    expect(sim.phaseClock).toMatchObject({ day: 5, phase: 'DUSK' });
    sim.setStartPhase('NIGHT');
    expect(sim.phaseClock).toMatchObject({ day: 5, phase: 'NIGHT' });
  });

  it('applies a player start only to the listed player; others join as new', () => {
    const seed = 'start-d';
    const sim = createSim({
      seed,
      mode: 'MULTIPLAYER',
      world: world(seed),
      start: scenario('midway'),
    });
    sim.addPlayer(ME, { displayName: 'Ana' });
    sim.addPlayer('other', { displayName: 'Bo' });
    expect(sim.getProgression(ME)?.level).toBe(10);
    expect(sim.getProgression('other')?.level).toBe(1);
    expect(sim.getInventory('other')?.slots.every((s) => s === null)).toBe(true);
    const other = sim.getPlayerMotion('other')!;
    expect(Math.hypot(other.x, other.z)).toBeLessThan(3);
  });

  it('is deterministic: the same seed and start give the same game', () => {
    const a = game('start-e', scenario('endgame'));
    const b = game('start-e', scenario('endgame'));
    for (let t = 0; t < 40; t++) {
      a.sim.tickOnce();
      b.sim.tickOnce();
    }
    expect(state(a.sim)).toEqual(state(b.sim));
  });

  it('refuses a start it cannot apply whole, rather than dropping items', () => {
    const seed = 'start-f';
    expect(() =>
      createSim({
        seed,
        mode: 'MULTIPLAYER',
        start: { stash: [{ itemId: 'item.wood', count: 999_999 }] },
      }),
    ).toThrow(/does not fit the stash/);
    const sim = createSim({
      seed,
      mode: 'MULTIPLAYER',
      start: { players: { [ME]: { inventory: [{ itemId: 'item.wood', count: 999_999 }] } } },
    });
    expect(() => sim.addPlayer(ME, { displayName: 'Ana' })).toThrow(/does not fit the pack/);
    expect(startStateForScenario(content, 'start-scenario.nope', ME)).toBeNull();
  });
});

describe('a started player stands on reachable, dry ground (#306)', () => {
  const SEEDS = Array.from({ length: 24 }, (_, i) => `start-spot-${i}`);
  const WANT = { midway: 'zone.drowned-hollow', endgame: 'landmark.hollowmans-lair' } as const;

  for (const name of ['midway', 'endgame'] as const) {
    it(`${name}: on its ring, on a trail, dry, settled and able to walk, over ${SEEDS.length} seeds`, () => {
      for (const seed of SEEDS) {
        const w = world(seed);
        const terrain = new TerrainQueries(w);
        const { sim } = game(seed, scenario(name));
        const at = sim.getPlayerMotion(ME)!;
        const where = `${name} ${seed} at (${at.x.toFixed(1)}, ${at.z.toFixed(1)})`;
        // Not at camp: the start found a spot.
        expect(Math.hypot(at.x, at.z), where).toBeGreaterThan(w.campClearingRadius);
        const ring = WANT[name].startsWith('zone.')
          ? w.zones.find((z) => z.id === WANT[name])!.ring
          : w.landmarks.find((l) => l.landmark === WANT[name])!.ring;
        expect(terrain.ringAt(at.x, at.z), where).toBe(ring);
        expect(terrain.onTrail(at.x, at.z), where).toBe(true);
        expect(terrain.waterAt(at.x, at.z), where).toBeNull();

        // It settles on the ground and stays put.
        for (let t = 0; t < 20; t++) sim.tickOnce();
        const rest = sim.getPlayerMotion(ME)!;
        expect(rest.grounded, where).toBe(true);
        expect(Math.abs(rest.y - terrain.heightAt(rest.x, rest.z)), where).toBeLessThan(0.15);
        expect(Math.hypot(rest.x - at.x, rest.z - at.z), where).toBeLessThan(0.05);

        // Walking off along the trail works: nothing pins the player in place.
        for (let t = 0; t < 30; t++) {
          sim.applyInput(ME, {
            seq: t + 1,
            tick: sim.tick + 1,
            moveX: 0,
            moveY: 1,
            yaw: rest.yaw,
            pitch: 0,
            buttons: 0,
          });
          sim.tickOnce();
        }
        const walked = sim.getPlayerMotion(ME)!;
        expect(Math.hypot(walked.x - rest.x, walked.z - rest.z), where).toBeGreaterThan(3);
        expect(terrain.waterAt(walked.x, walked.z), where).toBeNull();
      }
    }, 120_000);
  }
});

describe('a scenario’s crew (#465)', () => {
  it('is given only to a game that asks for a crew, under the names content gives it', () => {
    // From scratch too (#481): one dog, the one by the fire.
    for (const name of ['scratch', 'midway', 'endgame']) {
      const id = `start-scenario.${name}`;
      const def = content.require(StartScenarioType, id);
      expect(def.crew.length, id).toBeGreaterThan(0);
      expect(startStateForScenario(content, id, ME)!.players![ME]!.crew).toBeUndefined();
      const asked = startStateForScenario(content, id, ME, { crew: true })!.players![ME]!;
      expect(asked.crew).toEqual(def.crew.map((m) => m.chihuahua));
      expect(asked.crewNames).toEqual(def.crew.map((m) => m.name));
    }
    // A start with no crew in content gives none, asked or not.
    expect(
      startStateForScenario(content, 'start-scenario.failing-flashlight', ME, { crew: true })!
        .players?.[ME]?.crew,
    ).toBeUndefined();
  });

  it('a member given a name is named (no prompt); one without keeps its type’s name, unnamed', () => {
    const sim = createSim({
      seed: 'start-crew-names',
      mode: 'SINGLE_PLAYER',
      content,
      staticWorld: FLAT_GROUND,
      start: {
        players: {
          [ME]: { crew: ['chihuahua.standard', 'chihuahua.mohawk'], crewNames: ['Pip'] },
        },
      },
    });
    sim.addPlayer(ME, { displayName: 'Ana' });
    expect(sim.getParty(ME).members.map((m) => [m.name, m.named])).toEqual([
      ['Pip', true],
      ['Mohawk', false],
    ]);
  });

  it('a name the party would refuse is refused at the start too', () => {
    for (const bad of ['', 'x'.repeat(40), '<Pip>']) {
      const sim = createSim({
        seed: 'start-crew-refused',
        mode: 'SINGLE_PLAYER',
        content,
        staticWorld: FLAT_GROUND,
        start: { players: { [ME]: { crew: ['chihuahua.standard'], crewNames: [bad] } } },
      });
      expect(() => sim.addPlayer(ME, { displayName: 'Ana' }), bad).toThrow(/refused/);
    }
  });
});
