import { createSim, initSim } from '@fch/sim';
import { sampleHeightmap, stampWorld, type WorldData, type WorldStamp } from '@fch/worldgen';
import { beforeAll, describe, expect, it } from 'vitest';
import { gameContent } from '../src/content';
import { SINGLE_PLAYER_SEED } from '../src/net/single-player-seed';
import written from '../src/scenes/look-trial/stamp.json';
import { worldForSeed } from '../src/world';

/*
 * Playable build 1 (#393): after a day visitor downs a player, it loses interest and walks off,
 * and the player who wakes at camp has 45 s of peace: no enemy goes after them. By day nothing
 * waits long at the edge of the fire's light for the player inside it: it walks off.
 */
const TPS = 20;

describe('playable build 1: waking by day', () => {
  let world: WorldData;
  beforeAll(async () => {
    await initSim();
    world = stampWorld(worldForSeed(SINGLE_PLAYER_SEED), written as unknown as WorldStamp);
  });

  it('the visitor walks off, and nothing comes for 45 s', () => {
    const sim = createSim({
      seed: SINGLE_PLAYER_SEED,
      lootSeed: 'visitor',
      mode: 'SINGLE_PLAYER',
      content: gameContent(),
      world,
      containersOn: true,
      campfireOn: true,
      downedRulesOn: true,
      enemySpawns: true,
      enemySpawnTuning: {
        campClearRadius: 30,
        graceSeconds: 120,
        visitPlayer: true,
        peaceAfterWakeSeconds: 45,
        leaveAfterDown: true,
        dayHoldSeconds: 20,
      },
      config: { ai: { population: { perPlayer: 1 } } },
    });
    const me = sim.addPlayer('ann', { displayName: 'Ann' });
    const [x, z] = [0, -18];
    const y = sampleHeightmap(world.heightmap, x, z) + 0.05;
    sim.setPlayerMotion('ann', { ...sim.getPlayerMotion('ann')!, x, y, z, vx: 0, vy: 0, vz: 0 });
    let downedAt = -1;
    let wokeAt = -1;
    let visitors: number[] = [];
    let hurtAt = -1;
    let nearAfterWake = Infinity;
    const stay = new Map<string, number>();
    let longestStay = 0;
    let goneAt = -1;
    sim.events.on('PLAYER_DOWNED', (e) => {
      if (downedAt < 0) downedAt = e.tick / TPS;
    });
    sim.events.on('PLAYER_RESPAWNED', (e) => {
      if (wokeAt < 0) wokeAt = e.tick / TPS;
    });
    sim.events.on('ENTITY_DAMAGED', (e) => {
      if (e.entityId === me && wokeAt >= 0 && hurtAt < 0) hurtAt = e.tick / TPS;
    });
    let seq = 0;
    for (let t = 0; t < 400 * TPS; t++) {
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
      const now = t / TPS;
      const enemies = Object.entries(entities).filter(([, e]) => e.kind === 'ENEMY');
      if (downedAt < 0) visitors = enemies.map(([id]) => Number(id));
      if (downedAt >= 0 && goneAt < 0 && !visitors.some((id) => entities[id] !== undefined)) {
        goneAt = now;
      }
      const p = entities[me]!.transform!;
      if (wokeAt >= 0 && now < wokeAt + 40) {
        for (const [, e] of enemies) {
          if (!e.transform) continue;
          const d = Math.hypot(e.transform.x - p.x, e.transform.z - p.z);
          nearAfterWake = Math.min(nearAfterWake, d);
        }
      }
      if (wokeAt >= 0) {
        for (const [id, e] of enemies) {
          if (!e.transform) continue;
          const close = Math.hypot(e.transform.x - p.x, e.transform.z - p.z) < 15;
          const s = close ? (stay.get(id) ?? 0) + 0.5 : 0;
          stay.set(id, s);
          longestStay = Math.max(longestStay, s);
        }
      }
      if (wokeAt >= 0 && now > wokeAt + 150) break;
    }
    console.log(
      `downed ${downedAt} s, woke ${wokeAt} s, visitors ${visitors.length} gone at ${goneAt} s, first hurt after waking ${hurtAt} s, nearest enemy in the first 40 s ${nearAfterWake.toFixed(1)} m, longest wait within 15 m ${longestStay} s`,
    );
    expect(downedAt).toBeGreaterThan(0);
    expect(wokeAt).toBeGreaterThan(downedAt);
    expect(visitors.length).toBeGreaterThan(0);
    expect(goneAt, 'the visitors walk off and are gone').toBeGreaterThan(0);
    expect(nearAfterWake, 'nobody comes close in the first 40 s').toBeGreaterThan(6);
    expect(longestStay, 'nothing waits at the edge of camp for long').toBeLessThan(35);
    expect(hurtAt < 0 || hurtAt >= wokeAt + 45, `hurt at ${hurtAt} s`).toBe(true);
  }, 120_000);
});
