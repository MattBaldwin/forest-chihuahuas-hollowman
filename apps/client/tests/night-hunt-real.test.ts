import { createSim, initSim, type Sim } from '@fch/sim';
import { DeathRulesType } from '@fch/content';
import type { SimEvent } from '@fch/protocol';
import { sampleHeightmap, stampWorld, type WorldData, type WorldStamp } from '@fch/worldgen';
import { beforeAll, describe, expect, it } from 'vitest';
import { gameContent } from '../src/content';
import { SINGLE_PLAYER_SEED } from '../src/net/single-player-seed';
import written from '../src/scenes/look-trial/stamp.json';
import { worldForSeed } from '../src/world';

/*
 * The night hunts whoever is out of the light (#482, the sim's `hunt.ts`), on the playable's own
 * ground (its stamp: trunks, tents, the camp) and with its own night (create-transport's
 * PLAYABLE_BUILD wave options). Out in the dark anywhere, the first rush comes within 45 s on
 * night one and 25 s from night two on. Killed out there, a player wakes by the fire to the
 * peace the death rules give (#394: nobody goes for them for `peaceSeconds`); with the fire gone
 * out, the night finds them after it, as fast as out in the dark on any night but the first. The flat-ground cases: the sim's
 * night-hunt.test.ts.
 */
const TPS = 20;
const PLAYABLE = {
  nightWaveAtLeast: 3,
  nightWaveLadder: { byNight: [1, 2, 3], halfNightExtra: 1 },
  nightWaveReplace: {
    afterSeconds: [30, 45] as const,
    firstNightSlower: 10,
    notInLastSeconds: 40,
    mostTimes: 4,
  },
};
const within = (night: number) => (night === 1 ? 45 : 25);

describe('out of the light on the playable ground, the night hunts you (#482)', () => {
  let world: WorldData;
  beforeAll(async () => {
    await initSim();
    world = stampWorld(worldForSeed(SINGLE_PLAYER_SEED), written as unknown as WorldStamp);
  });

  const night = (n: number, seed: string, health?: number) => {
    const content = gameContent();
    const sim = createSim({
      seed: SINGLE_PLAYER_SEED,
      lootSeed: seed,
      mode: 'SINGLE_PLAYER',
      content,
      world,
      campfireOn: true,
      enemySpawns: true,
      nightWavesOn: true,
      downedRulesOn: true,
      deathRules: content.require(DeathRulesType, 'death-rules.player'),
      ...PLAYABLE,
      start: { day: n },
      ...(health ? { config: { combat: { playerHealthMax: health } } } : {}),
    });
    const ann = sim.addPlayer('ann', { displayName: 'Ann' });
    sim.skipToPhase('NIGHT');
    return { sim, ann };
  };

  /** Puts Ann `r` m from the fire at `bearing`, on the ground there. */
  const stand = (sim: Sim, r: number, bearing: number) => {
    const f = sim.campfire!.state();
    const x = f.x + Math.cos(bearing) * r;
    const z = f.z + Math.sin(bearing) * r;
    const y = sampleHeightmap(world.heightmap, x, z) + 0.05;
    sim.setPlayerMotion('ann', { ...sim.getPlayerMotion('ann')!, x, y, z, vx: 0, vy: 0, vz: 0 });
  };

  const step = (sim: Sim, seq: number): SimEvent[] => {
    sim.applyInput('ann', {
      seq,
      tick: sim.tick + 1,
      moveX: 0,
      moveY: 0,
      yaw: 0,
      pitch: 0,
      buttons: 0,
    });
    sim.tickOnce();
    return sim.events.drain() as SimEvent[];
  };

  const CASES = [1, 2].flatMap((n) =>
    [21, 30].flatMap((r) => [0, 1, 2, 3].map((k) => [n, r, k] as const)),
  );
  it.each(CASES)(
    'night %i: standing %i m out, way %i of four: the first rush in time',
    (n, r, k) => {
      const { sim, ann } = night(n, `real-${n}-${r}-${k}`, 1e5);
      let first = Infinity;
      for (let t = 0; t < (within(n) + 1) * TPS && first === Infinity; t++) {
        sim.campfire!.setFuel(sim.campfire!.state().fuelMax);
        stand(sim, r, (k * Math.PI) / 2);
        for (const e of step(sim, t + 1))
          if (e.type === 'RUSH_STARTED' && e.targetId === ann && !e.answer) first = t / TPS;
      }
      expect(first).toBeLessThanOrEqual(within(n));
    },
  );

  // After the peace: from night two on within 25 s (one sent away by mercy is replaced as it
  // ends); on night one, with all lost and no fire, later: within 45 s.
  it.each([1, 2])(
    'night %i: killed 17 m out, she wakes by the fire gone out: peace, then the night finds her in time',
    (n) => {
      const { sim, ann } = night(n, `real-wake-${n}`);
      const peace = gameContent().require(DeathRulesType, 'death-rules.player').peaceSeconds;
      let seq = 0;
      let woke: number | null = null;
      let during = 0;
      let first: number | null = null;
      for (let t = 0; t < 300 * TPS && first === null; t++) {
        // Out 17 m until she is down; then she lies and wakes where the rules put her.
        if (woke === null) {
          sim.campfire!.setFuel(sim.campfire!.state().fuelMax);
          if (!sim.snapshot().entities[ann]?.player?.downed) stand(sim, 17, Math.PI / 2);
        } else sim.campfire!.setFuel(0);
        for (const e of step(sim, ++seq)) {
          if (e.type === 'PLAYER_RESPAWNED' && e.entityId === ann) woke = t / TPS;
          if (woke === null || t / TPS <= woke) continue;
          const hit =
            (e.type === 'RUSH_STARTED' && e.targetId === ann && !e.answer) ||
            (e.type === 'ENTITY_DAMAGED' && e.entityId === ann);
          if (!hit) continue;
          if (t / TPS - woke < peace) during++;
          else first ??= t / TPS;
        }
      }
      expect(woke, 'she was killed and woke').not.toBeNull();
      expect(during, 'nobody went for her in her peace').toBe(0);
      expect(first, 'the night found her').not.toBeNull();
      expect(first! - woke! - peace).toBeLessThanOrEqual(within(n));
    },
  );
});
