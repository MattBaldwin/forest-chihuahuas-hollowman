import { loadGameContent, MarkRulesType } from '@fch/content';
import type { SimEvent } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { FLAT_GROUND } from '../src/physics/static-world';
import { createSim } from '../src/sim';

/**
 * A pack in the playable's nights (#486), in the whole sim: on the playable's night (#482's
 * ladder) with packs asked for, the content's pack comes once the wave is short, hunts whoever is
 * out of the light and runs at them; never on the first night; never with the wave at its count.
 */

const CONTENT = loadGameContent();
const PACKS = CONTENT.all(MarkRulesType)[0]!.waves.packs!;
const KINDS = new Set<string>(PACKS.kinds.map((k) => k.enemy));
const TPS = 20;
const HOLLOWED = 'enemy.hollowed';
const PLAYABLE = {
  nightWaveAtLeast: 3,
  nightWaveLadder: { byNight: [1, 2, 3], halfNightExtra: 1 },
  nightWaveReplace: {
    afterSeconds: [30, 45] as const,
    firstNightSlower: 10,
    notInLastSeconds: 40,
    mostTimes: 4,
  },
  nightWavePacks: true,
};

/**
 * A night with Ann `out` metres from the fire. Every Hollowed that comes within 4 m of her is
 * killed at once (she is good with the stick), so the wave is short and a pack may come. A
 * Rattler that reaches her is taken away too.
 */
function night(n: number, seed: string, out: number, seconds: number) {
  const sim = createSim({
    seed,
    mode: 'MULTIPLAYER',
    content: CONTENT,
    staticWorld: FLAT_GROUND,
    campfireOn: true,
    nightWavesOn: true,
    enemySpawns: true,
    ...PLAYABLE,
    start: { day: n },
    config: { combat: { playerHealthMax: 1e5 } },
  });
  sim.addPlayer('ann', { displayName: 'Ann' });
  const ann = sim.playerEntity('ann')!;
  sim.mark!.add(ann, 'LEFT_ALIVE', { enemyId: HOLLOWED });
  sim.skipToPhase('NIGHT');
  const fire = sim.campfire!;
  const camp = { x: fire.state().x, z: fire.state().z };
  const pack = new Map<number, number>();
  let firstPackNear: number | null = null;
  let firstPackAt: number | null = null;
  for (let tick = 0; tick < seconds * TPS; tick++) {
    const t = tick / TPS;
    fire.setFuel(fire.state().fuelMax);
    const m = sim.getPlayerMotion('ann')!;
    sim.setPlayerMotion('ann', { ...m, x: camp.x + out, z: camp.z, vx: 0, vz: 0 });
    sim.applyInput('ann', {
      seq: tick + 1,
      tick: sim.tick + 1,
      moveX: 0,
      moveY: 0,
      yaw: 0,
      pitch: 0,
      buttons: 0,
    });
    sim.tickOnce();
    sim.events.drain() as SimEvent[];
    const ents = sim.snapshot().entities;
    const a = ents[ann]!.transform!;
    for (const key of Object.keys(ents)) {
      const eid = Number(key);
      const ai = sim.getAi(eid);
      const p = ents[eid]?.transform;
      if (!ai || !p) continue;
      const d = Math.hypot(p.x - a.x, p.z - a.z);
      if (KINDS.has(ai.enemyId)) {
        if (!pack.has(eid)) {
          pack.set(eid, t);
          firstPackAt ??= t;
        }
        if (firstPackNear === null && d < 3) firstPackNear = t;
        if (d < 2) sim.despawnCombatant(eid);
      } else if (ai.enemyId === HOLLOWED) {
        if (d < 4) sim.despawnCombatant(eid);
      }
    }
  }
  return { pack, firstPackAt, firstPackNear };
}

describe('Rattlers in the playable’s nights (#486)', () => {
  it.each([2, 8])('night %i, out in the dark: a pack comes and runs at her', (n) => {
    for (const seed of ['a', 'b', 'c']) {
      const r = night(n, `rattlers-${n}-${seed}`, 30, 200);
      expect(r.firstPackAt, `seed ${seed}: a pack came`).not.toBeNull();
      expect(r.firstPackAt!).toBeGreaterThanOrEqual(PACKS.firstAfterSeconds - 1);
      expect(r.firstPackNear, `seed ${seed}: it reached her`).not.toBeNull();
      // From where it appears to her: hunting, not wandering.
      expect(r.firstPackNear! - r.firstPackAt!).toBeLessThanOrEqual(30);
    }
  });

  it(`never on a night before night ${PACKS.fromNight} (the first, from scratch)`, () => {
    for (const seed of ['a', 'b', 'c']) {
      const r = night(PACKS.fromNight - 1, `rattlers-early-${seed}`, 30, 200);
      expect(r.pack.size).toBe(0);
    }
  });
});
