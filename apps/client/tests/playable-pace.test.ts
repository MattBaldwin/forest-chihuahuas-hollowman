import { INPUT_BUTTON } from '@fch/protocol';
import { yawToward } from '../src/input/touch/aim-assist';
import { createSim, initSim, type SimOptions } from '@fch/sim';
import { sampleHeightmap, stampWorld, type WorldData, type WorldStamp } from '@fch/worldgen';
import { beforeAll, describe, expect, it } from 'vitest';
import { gameContent } from '../src/content';
import { SINGLE_PLAYER_SEED } from '../src/net/single-player-seed';
import written from '../src/scenes/look-trial/stamp.json';
import { worldForSeed } from '../src/world';

/*
 * Playable build 1 (#393, the supervisor): the first day's pace. Day 1 is not a chain of
 * stragglers: at most three by day, the first no sooner than 2:30 into the game, 2:30 between one
 * being beaten (or leaving) and the next setting out, and after going down two minutes with
 * nobody coming for the player and nobody at their pack. With the build's own options.
 */
const TPS = 20;
const TUNING: SimOptions['enemySpawnTuning'] = {
  campClearRadius: 30,
  graceSeconds: 150,
  visitPlayer: true,
  dayHoldSeconds: 20,
  dayPace: { perDay: 3, gapSeconds: 150, downedQuietSeconds: 120 },
  fireHealPerSecond: 1,
};

interface Run {
  /** When each enemy first showed (s), by day. */
  appeared: { id: string; at: number }[];
  beaten: number[];
  downed: number[];
  woke: number[];
  hurt: number[];
  /** Each enemy that comes into the world, by when (ids are reused after one is removed). */
  spawns: { id: number; at: number }[];
  /** The player's health every 10 s (s, health). */
  health: [number, number][];
  /** The player's most health. */
  healthMax: number;
}

function play(
  world: WorldData,
  fights: boolean,
  seconds: number,
  nightFrom: () => boolean,
  toFire = false,
): Run {
  const sim = createSim({
    seed: SINGLE_PLAYER_SEED,
    lootSeed: 'pace',
    mode: 'SINGLE_PLAYER',
    content: gameContent(),
    world,
    containersOn: true,
    campfireOn: true,
    downedRulesOn: true,
    enemySpawns: true,
    enemySpawnTuning: TUNING,
    config: { ai: { population: { perPlayer: 1 } } },
  });
  const me = sim.addPlayer('ann', { displayName: 'Ann' });
  const [x, z] = [0, -18];
  const y = sampleHeightmap(world.heightmap, x, z) + 0.05;
  sim.setPlayerMotion('ann', { ...sim.getPlayerMotion('ann')!, x, y, z, vx: 0, vy: 0, vz: 0 });
  const run: Run = {
    appeared: [],
    beaten: [],
    downed: [],
    woke: [],
    hurt: [],
    spawns: [],
    health: [],
    healthMax: -1,
  };
  const seen = new Set<string>();
  sim.events.on('PLAYER_DOWNED', (e) => void run.downed.push(e.tick / TPS));
  sim.events.on('ENEMIES', (e) => {
    if (e.full) return;
    for (const x of e.enemies) run.spawns.push({ id: x.entity, at: e.tick / TPS });
  });
  sim.events.on('PLAYER_RESPAWNED', (e) => void run.woke.push(e.tick / TPS));
  sim.events.on('ENTITY_DAMAGED', (e) => {
    if (e.entityId === me) run.hurt.push(e.tick / TPS);
  });
  sim.events.on('ENTITY_DEFEATED', (e) => {
    if (e.entityId !== me) run.beaten.push(e.tick / TPS);
  });
  let seq = 0;
  let yaw = 0;
  const move = (mx: number, mz: number) => {
    const my = sampleHeightmap(world.heightmap, mx, mz) + 0.05;
    sim.setPlayerMotion('ann', {
      ...sim.getPlayerMotion('ann')!,
      x: mx,
      y: my,
      z: mz,
      vx: 0,
      vy: 0,
      vz: 0,
    });
  };
  const rest = { from: -1, done: false };
  for (let t = 0; t < seconds * TPS; t++) {
    // A tap on Attack every 2 s (it strikes at whoever is at hand), or none at all.
    const tap = fights && t % (2 * TPS) < 2;
    sim.applyInput('ann', {
      moveX: 0,
      moveY: 0,
      yaw,
      pitch: 0,
      buttons: tap ? INPUT_BUTTON.ATTACK_LIGHT : 0,
      seq: ++seq,
      tick: sim.tick + 1,
    });
    sim.tickOnce();
    // The fighter sits by the fire for a minute after their first win, then goes back out.
    if (fights && run.beaten.length > 0 && !rest.done) {
      const now = t / TPS;
      if (rest.from < 0 && now >= run.beaten[0]! + 5) {
        rest.from = now;
        move(0, -3);
      } else if (rest.from >= 0 && now >= rest.from + 60) {
        rest.done = true;
        move(0, -18);
      }
    }
    if (toFire && run.hurt.length > 0 && !rest.done) {
      const now = t / TPS;
      if (rest.from < 0) {
        rest.from = now;
        move(0, -3);
      } else if (now >= rest.from + 70) {
        rest.done = true;
        move(0, -15);
      }
    }
    if (t % 10) continue;
    if (nightFrom()) continue;
    const { entities, clock } = sim.snapshot() as ReturnType<typeof sim.snapshot> & {
      clock?: { phase?: string };
    };
    if (clock?.phase === 'NIGHT') {
      console.log('night at', t / TPS);
      break;
    }
    if (t % (10 * TPS) === 0) run.health.push([t / TPS, entities[me]?.combat?.health ?? -1]);
    run.healthMax = entities[me]?.combat?.healthMax ?? run.healthMax;
    // Facing the nearest enemy, as the game's tap on Attack does (#310).
    const p = entities[me]?.transform;
    let best = Infinity;
    for (const e of Object.values(entities)) {
      if (e.kind !== 'ENEMY' || !e.transform || !p) continue;
      const d = Math.hypot(e.transform.x - p.x, e.transform.z - p.z);
      if (d < best) {
        best = d;
        yaw = yawToward(p.x, p.z, e.transform.x, e.transform.z);
      }
    }
    for (const [id, e] of Object.entries(entities)) {
      if (e.kind !== 'ENEMY' || seen.has(id)) continue;
      seen.add(id);
      run.appeared.push({ id, at: t / TPS });
    }
  }
  return run;
}

describe('playable build 1: the first day’s pace', () => {
  it('one who gives up at the fire never strikes again, and frees the day for the next (#400)', () => {
    const run = play(world, false, 600, () => false, true);
    console.log('gives up', JSON.stringify({ ...run, health: undefined }));
    // Hit once outside the light; the player then stands in it and he gives up after 20 s.
    const hit = run.hurt[0]!;
    const next = run.spawns[1]?.at;
    expect(next, 'another sets out the same day').toBeDefined();
    expect(next!, 'no sooner than 150 s after he left').toBeGreaterThanOrEqual(hit + 20 + 150 - 1);
    expect(
      run.hurt.filter((h) => h > hit + 1 && h < next!),
      'he never strikes again',
    ).toEqual([]);
  }, 240_000);

  let world: WorldData;
  beforeAll(async () => {
    await initSim();
    world = stampWorld(worldForSeed(SINGLE_PLAYER_SEED), written as unknown as WorldStamp);
  });

  it('a player who never fights: the first comes after 2:30, and after waking nobody comes for 2 min', () => {
    const run = play(world, false, 560, () => false);
    console.log('never fights', JSON.stringify(run));
    expect(run.appeared.length).toBeGreaterThan(0);
    expect(run.appeared.length, 'at most three by day').toBeLessThanOrEqual(3);
    expect(run.appeared[0]!.at, 'the first no sooner than 2:30').toBeGreaterThanOrEqual(150);
    expect(run.downed.length).toBeGreaterThan(0);
    for (const woke of run.woke) {
      const hit = run.hurt.find((h) => h > woke);
      expect(hit === undefined || hit >= woke + 120, `woke ${woke} s, hit ${hit} s`).toBe(true);
    }
  }, 240_000);

  it('a player who taps Attack every 2 s: 2:30 between one beaten and the next, and the fire heals', () => {
    const run = play(world, true, 560, () => false);
    console.log('fights', JSON.stringify(run));
    expect(run.beaten.length, 'beats the first').toBeGreaterThan(0);
    expect(run.appeared.length, 'at most three by day').toBeLessThanOrEqual(3);
    // A minute by the fire after the first win: health comes back (1 a second).
    const at = (when: number) => run.health.find(([t]) => t >= when)?.[1] ?? -1;
    const sat = run.beaten[0]! + 5;
    // At least 30 back, or full: nobody heals past their most (with the fists the first fight
    // leaves 77 of 100, build 7).
    expect(run.healthMax).toBeGreaterThan(0);
    expect(
      at(sat + 60),
      `heals by the fire: ${at(sat)} then ${at(sat + 60)} of ${run.healthMax}`,
    ).toBeGreaterThanOrEqual(Math.min(run.healthMax, at(sat) + 30));
    for (const beaten of run.beaten) {
      const next = run.appeared.find((a) => a.at > beaten);
      expect(
        next === undefined || next.at >= beaten + 150,
        `beaten ${beaten}, next ${next?.at}`,
      ).toBe(true);
    }
  }, 240_000);
});
