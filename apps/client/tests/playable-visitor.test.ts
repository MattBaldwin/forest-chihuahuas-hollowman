import { createSim, initSim } from '@fch/sim';
import { sampleHeightmap, stampWorld, type WorldData, type WorldStamp } from '@fch/worldgen';
import { beforeAll, describe, expect, it } from 'vitest';
import { gameContent } from '../src/content';
import { SINGLE_PLAYER_SEED } from '../src/net/single-player-seed';
import written from '../src/scenes/look-trial/stamp.json';
import { worldForSeed } from '../src/world';

/*
 * Playable build 1 (#393): a player who lingers near camp is found. With the build's own spawn
 * options (one at a time by day, a quiet two minutes, visitors that make for the player), a
 * Hollowed comes within sight of someone standing still at each of five spots out of the fire's
 * light by 2:30 of play.
 */
const TPS = 20;
const SPOTS = [
  { x: 0, z: -18 },
  { x: 10, z: -14 },
  { x: -10, z: -14 },
  { x: 14, z: 4 },
  { x: -12, z: 8 },
];

describe('playable build 1: the first Hollowed finds a player near camp', () => {
  let world: WorldData;
  beforeAll(async () => {
    await initSim();
    world = stampWorld(worldForSeed(SINGLE_PLAYER_SEED), written as unknown as WorldStamp);
  });

  it.each(SPOTS)('standing at ($x, $z)', ({ x, z }) => {
    const sim = createSim({
      seed: SINGLE_PLAYER_SEED,
      lootSeed: 'visitor',
      mode: 'SINGLE_PLAYER',
      content: gameContent(),
      world,
      containersOn: true,
      campfireOn: true,
      enemySpawns: true,
      enemySpawnTuning: { campClearRadius: 30, graceSeconds: 120, visitPlayer: true },
      config: { ai: { population: { perPlayer: 1 } } },
    });
    const me = sim.addPlayer('ann', { displayName: 'Ann' });
    const y = sampleHeightmap(world.heightmap, x, z) + 0.05;
    sim.setPlayerMotion('ann', { ...sim.getPlayerMotion('ann')!, x, y, z, vx: 0, vy: 0, vz: 0 });
    let seq = 0;
    let foundAt = -1;
    let nearest = Infinity;
    for (let t = 0; t < 150 * TPS; t++) {
      sim.applyInput('ann', {
        moveX: 0,
        moveY: 0,
        yaw: 0,
        pitch: 0,
        buttons: 0,
        seq: ++seq,
        tick: sim.tick + 1,
      });
      sim.tickOnce();
      if (t % 10) continue;
      const { entities } = sim.snapshot();
      const p = entities[me]!.transform!;
      for (const e of Object.values(entities)) {
        if (e.kind !== 'ENEMY' || !e.transform) continue;
        const d = Math.hypot(e.transform.x - p.x, e.transform.z - p.z);
        nearest = Math.min(nearest, d);
        if (d < 12 && foundAt < 0) foundAt = t / TPS;
      }
    }
    console.log(`(${x}, ${z}): found at ${foundAt} s, nearest ${nearest.toFixed(1)} m`);
    expect(foundAt, `nearest ${nearest.toFixed(1)} m`).toBeGreaterThan(0);
  });
});
