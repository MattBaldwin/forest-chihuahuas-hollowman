import type { Intent } from '@fch/protocol';
import { createSim, initSim, startStateForScenario, type SimOptions } from '@fch/sim';
import { sampleHeightmap, stampWorld, type WorldData, type WorldStamp } from '@fch/worldgen';
import { beforeAll, describe, expect, it } from 'vitest';
import { gameContent } from '../src/content';
import { SINGLE_PLAYER_SEED } from '../src/net/single-player-seed';
import written from '../src/scenes/look-trial/stamp.json';
import { worldForSeed } from '../src/world';

/*
 * Playable build 7 (#393, the supervisor, from the owner's "I wasn't sure what was happening"):
 * the first straggler comes 20 s after a player first has something in the main hand, never before
 * 2:30 into the game, and at 5:00 if nobody is armed by then. The first player armed counts.
 */
const TPS = 20;
const ARMED = { afterSeconds: 20, earliestSeconds: 150, latestSeconds: 300 };
const TUNING: SimOptions['enemySpawnTuning'] = {
  campClearRadius: 30,
  graceSeconds: 150,
  visitPlayer: true,
  dayHoldSeconds: 20,
  dayPace: { perDay: 3, gapSeconds: 150, downedQuietSeconds: 120 },
  fireHealPerSecond: 1,
  armedGrace: ARMED,
};

interface Plan {
  /** Players by id: when they join (s), and when they take a stick in hand (s), if ever. */
  players: { id: string; joins: number; arms?: number; at: [number, number] }[];
  scenario?: string;
  tuning?: SimOptions['enemySpawnTuning'];
  /** Stop once the first enemy has come, or at this time (s). */
  until: number;
}

/** When the first zone enemy comes into the world (s), or null if none by `until`. */
function firstStraggler(world: WorldData, plan: Plan): number | null {
  const sim = createSim({
    seed: SINGLE_PLAYER_SEED,
    lootSeed: 'armed',
    mode: plan.players.length > 1 ? 'MULTIPLAYER' : 'SINGLE_PLAYER',
    content: gameContent(),
    world,
    containersOn: true,
    campfireOn: true,
    downedRulesOn: true,
    craftingOn: true,
    enemySpawns: true,
    enemySpawnTuning: plan.tuning ?? TUNING,
    config: { ai: { population: { perPlayer: 1 } } },
    ...(plan.scenario
      ? { start: startStateForScenario(gameContent(), plan.scenario, plan.players[0]!.id)! }
      : {}),
  });
  let first: number | null = null;
  sim.events.on('ENEMIES', (e) => {
    if (!e.full && e.enemies.length > 0 && first === null) first = e.tick / TPS;
  });
  const joined = new Set<string>();
  const armed = new Set<string>();
  const seq = new Map<string, number>();
  for (let t = 0; t < plan.until * TPS && first === null; t++) {
    const now = t / TPS;
    for (const p of plan.players) {
      if (!joined.has(p.id) && now >= p.joins) {
        joined.add(p.id);
        sim.addPlayer(p.id, { displayName: p.id });
        const [x, z] = p.at;
        const y = sampleHeightmap(world.heightmap, x, z) + 0.05;
        sim.setPlayerMotion(p.id, { ...sim.getPlayerMotion(p.id)!, x, y, z, vx: 0, vy: 0, vz: 0 });
      }
      if (joined.has(p.id) && p.arms !== undefined && !armed.has(p.id) && now >= p.arms) {
        armed.add(p.id);
        sim.giveItem(p.id, 'item.stick', 1);
        const stick = sim.getInventory(p.id)!.slots.find((s) => s?.itemId === 'item.stick');
        const r = sim.handleIntent(p.id, {
          type: 'EQUIP',
          itemInstanceId: stick!.instanceId,
          slot: 'MAIN_HAND',
        } as Intent) as { ok: boolean } | null;
        expect(r?.ok, `${p.id} takes the stick in hand`).toBe(true);
      }
    }
    for (const id of joined) {
      const n = (seq.get(id) ?? 0) + 1;
      seq.set(id, n);
      sim.applyInput(id, {
        moveX: 0,
        moveY: 0,
        yaw: 0,
        pitch: 0,
        buttons: 0,
        seq: n,
        tick: sim.tick + 1,
      });
    }
    sim.tickOnce();
  }
  sim.dispose();
  return first;
}

const OUT: [number, number] = [0, -18];
// (Where a straggler appears is rolled once a second, and most rolls fail: how soon one comes hangs on
// what stands round the player. Here it is soon.)
const OUT2: [number, number] = [5, -17];

describe('playable build 7: the first straggler waits for a stick in hand', () => {
  let world: WorldData;
  beforeAll(async () => {
    await initSim();
    world = stampWorld(worldForSeed(SINGLE_PLAYER_SEED), written as unknown as WorldStamp);
  });

  it('armed early: the first comes at 2:30, never sooner', () => {
    const at = firstStraggler(world, {
      players: [{ id: 'ann', joins: 0, arms: 10, at: OUT }],
      until: 200,
    });
    expect(at).not.toBeNull();
    expect(at!).toBeGreaterThanOrEqual(150);
    expect(at!).toBeLessThan(156);
  }, 240_000);

  it('never armed: nobody comes until 5:00, then the first does', () => {
    const at = firstStraggler(world, { players: [{ id: 'ann', joins: 0, at: OUT }], until: 330 });
    expect(at).not.toBeNull();
    expect(at!).toBeGreaterThanOrEqual(300);
    expect(at!).toBeLessThan(306);
  }, 240_000);

  it('armed at 3:20: the first comes 20 s later', () => {
    const at = firstStraggler(world, {
      players: [{ id: 'ann', joins: 0, arms: 200, at: OUT }],
      until: 300,
    });
    expect(at).not.toBeNull();
    expect(at!).toBeGreaterThanOrEqual(220);
    expect(at!).toBeLessThan(226);
  }, 240_000);

  it('a player who joins later and arms first counts', () => {
    const at = firstStraggler(world, {
      players: [
        { id: 'ann', joins: 0, at: OUT },
        { id: 'bo', joins: 230, arms: 235, at: OUT2 },
      ],
      until: 330,
    });
    expect(at).not.toBeNull();
    expect(at!).toBeGreaterThanOrEqual(255);
    expect(at!).toBeLessThan(261);
  }, 240_000);

  it('several players: the first one armed counts', () => {
    const at = firstStraggler(world, {
      players: [
        { id: 'ann', joins: 0, arms: 200, at: OUT },
        { id: 'bo', joins: 0, arms: 140, at: OUT2 },
      ],
      until: 300,
    });
    expect(at).not.toBeNull();
    expect(at!).toBeGreaterThanOrEqual(160);
    expect(at!).toBeLessThan(166);
  }, 240_000);

  it.each(['start-scenario.midway', 'start-scenario.endgame'])(
    '%s (already under way, already armed): nothing changes',
    (scenario) => {
      const plan = { players: [{ id: 'ann', joins: 0, at: OUT }], until: 200, scenario };
      const withRule = firstStraggler(world, plan);
      const without = firstStraggler(world, {
        ...plan,
        tuning: { ...TUNING, armedGrace: undefined },
      });
      expect(withRule).toBe(without);
    },
    480_000,
  );
});
