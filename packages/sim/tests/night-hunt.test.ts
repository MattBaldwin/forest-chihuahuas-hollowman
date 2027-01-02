import { EnemyType, loadGameContent } from '@fch/content';
import type { SimEvent } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { FLAT_GROUND } from '../src/physics/static-world';
import { createSim } from '../src/sim';

/**
 * Out of the light anywhere, the night finds you (#482; the supervisor, playing the 14 head: three
 * minutes 21 m up the path in the dark and nobody came, "deep in the woods at night is SAFER than
 * beside the fire"). Tonight's wave hunts whoever is out of the firelight, wherever they are: the
 * first rush comes within 45 s on night one, within 25 s from night two on. It screams at the
 * rush, within its reach of them, not on its long way there. With nobody out of the light it
 * keeps to the camp as before. (The real ground: apps/client/tests/night-hunt-real.test.ts; who
 * is quarry: hunt.test.ts.)
 */

const CONTENT = loadGameContent();
const TPS = 20;
const HOLLOWED = 'enemy.hollowed';
const REACH = 25;
/** The playable's night (create-transport's PLAYABLE_BUILD options, #482). */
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
/** The first rush out in the dark, at the latest: night one, and from night two on, seconds. */
const FIRST_NIGHT = 45;
const LATER_NIGHTS = 25;
const within = (night: number) => (night === 1 ? FIRST_NIGHT : LATER_NIGHTS);

interface Scream {
  t: number;
  eid: number;
  /** How far from Ann it was when it screamed, and half a second later, metres. */
  gap: number;
  soon: number | null;
}

/** A night from nightfall with Ann somewhere: `where(t)` says where, from the fire. */
function night(
  n: number,
  seed: string,
  where: (t: number) => { x: number; z: number },
  seconds: number,
  fuel: (t: number) => number = () => 1,
) {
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
  // Flat ground has no zone for the camp, so the wave comes of what Ann angered: Hollowed.
  sim.mark!.add(ann, 'LEFT_ALIVE', { enemyId: HOLLOWED });
  sim.skipToPhase('NIGHT');
  const fire = sim.campfire!;
  const camp = { x: fire.state().x, z: fire.state().z };
  const pos = (eid: number) => sim.snapshot().entities[eid]?.transform;
  const screams: Scream[] = [];
  const struck: number[] = [];
  for (let tick = 0; tick < seconds * TPS; tick++) {
    const t = tick / TPS;
    fire.setFuel(fuel(t) * fire.state().fuelMax);
    const w = where(t);
    const m = sim.getPlayerMotion('ann')!;
    sim.setPlayerMotion('ann', { ...m, x: camp.x + w.x, z: camp.z + w.z, vx: 0, vz: 0 });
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
    const a = pos(ann)!;
    for (const e of sim.events.drain() as SimEvent[]) {
      if (e.type === 'RUSH_STARTED' && e.targetId === ann && !e.answer) {
        screams.push({
          t,
          eid: e.entityId,
          gap: Math.hypot(e.position.x - a.x, e.position.z - a.z),
          soon: null,
        });
      }
      if (e.type === 'ENTITY_DAMAGED' && e.entityId === ann) struck.push(t);
    }
    for (const s of screams) {
      const p = pos(s.eid);
      if (p && s.soon === null && t - s.t >= 0.5) s.soon = Math.hypot(p.x - a.x, p.z - a.z);
    }
  }
  return { screams, struck, edge: fire.zone()?.radius ?? 0 };
}

const BEARINGS = [0, Math.PI / 2, Math.PI, -Math.PI / 2];
const at = (r: number, bearing: number) => () => ({
  x: Math.cos(bearing) * r,
  z: Math.sin(bearing) * r,
});

describe('out of the light anywhere at night, the wave hunts you (#482)', () => {
  it('the Hollowed rush from its reach', () => {
    expect(CONTENT.require(EnemyType, HOLLOWED).ai.rushOutOfLight).toBe(REACH);
  });

  // One night and one distance a case (they were one test a night, 16 nights long, which ran out
  // of time under a full run's load): the same checks, each distance on its own.
  it.each([1, 2, 3, 8].flatMap((n) => [15, 21, 30, 45].map((from) => [n, from] as const)))(
    'night %i: standing %i m out in any of four ways, the first rush in time, screamed at the rush',
    (n, from) => {
      const most = within(n);
      const times: string[] = [];
      let longest = 0;
      for (const [k, bearing] of BEARINGS.entries()) {
        const { screams } = night(n, `hunt-${n}-${from}-${k}`, at(from, bearing), most + 10);
        const first = screams[0];
        times.push(`${from} m ${k}: ${first ? first.t.toFixed(1) : 'none'}`);
        longest = Math.max(longest, first?.t ?? Infinity);
        // Each scream at the rush: within its reach of her, and it runs at her at once (half a
        // second later 1 m nearer, or on her).
        for (const s of screams) {
          const what = `${from} m ${k} at ${s.t}: ${s.gap.toFixed(1)} then ${s.soon?.toFixed(1)}`;
          expect(s.gap, what).toBeLessThanOrEqual(REACH + 1);
          if (s.soon !== null) expect(s.soon <= 2.5 || s.soon <= s.gap - 1, what).toBe(true);
        }
      }
      expect(longest, times.join('; ')).toBeLessThanOrEqual(most);
    },
  );

  it('walking: out to 30 m, back into the light, out again on another side; each time out a rush in time', () => {
    const WALK = 2;
    // Out east from the fire at 2 m/s to 30 m, there till 40 s; back in by the fire from 55 s to
    // 70 s; out west the same way from 70 s, there till 110 s.
    const where = (t: number) => {
      if (t < 40) return { x: Math.min(30, 2 + WALK * t), z: 0 };
      if (t < 55) return { x: Math.max(2, 30 - WALK * (t - 40)), z: 0 };
      if (t < 70) return { x: 2, z: 0 };
      return { x: -Math.min(30, 2 + WALK * (t - 70)), z: 0 };
    };
    for (const n of [1, 2]) {
      const { screams, edge } = night(n, `walk-${n}`, where, 110);
      // When she is past the light's edge each way.
      const outEast = (edge - 2) / WALK;
      const outWest = 70 + (edge - 2) / WALK;
      const said = screams.map((s) => s.t.toFixed(1)).join(', ');
      const east = screams.find((s) => s.t >= outEast && s.t < 55);
      const west = screams.find((s) => s.t >= outWest);
      expect(east, `night ${n}: ${said}`).toBeDefined();
      expect(east!.t - outEast, `night ${n}: ${said}`).toBeLessThanOrEqual(within(n));
      expect(west, `night ${n}: ${said}`).toBeDefined();
      expect(west!.t - outWest, `night ${n}: ${said}`).toBeLessThanOrEqual(within(n));
      // Back in the light by the fire, no rush is started at her.
      expect(
        screams.filter((s) => s.t >= 58 && s.t < 70),
        `night ${n}: ${said}`,
      ).toEqual([]);
    }
  });

  it('the fire gone out: beside it is out of the light too, and they come as anywhere else', () => {
    for (const n of [1, 2]) {
      const { screams } = night(
        n,
        `out-${n}`,
        () => ({ x: 2, z: 0 }),
        within(n) + 10,
        () => 0,
      );
      expect(screams[0]?.t ?? Infinity, `night ${n}`).toBeLessThanOrEqual(within(n));
    }
  });

  it('nobody out of the light: nobody is rushed, they keep to the camp', () => {
    const { screams, struck } = night(2, 'home', () => ({ x: 2, z: 0 }), 60);
    expect(screams).toEqual([]);
    expect(struck).toEqual([]);
  });
});
