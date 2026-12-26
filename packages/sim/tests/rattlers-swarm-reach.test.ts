import { EnemyType, loadGameContent, worldContent, type EnemyDef } from '@fch/content';
import type { SimEvent } from '@fch/protocol';
import { generateWorld, type WorldData } from '@fch/worldgen';
import { beforeAll, describe, expect, it } from 'vitest';
import type { AiView, Brain } from '../src/ai/brain';
import { DEFAULT_AI } from '../src/ai/config';
import { chase } from '../src/ai/states/chase';
import { FLAT_GROUND, type StaticWorldData } from '../src/physics/static-world';
import { createSim, type Sim } from '../src/sim';

/**
 * A swarming pack (#49) still bites (review of #368). A swarmer's place on the ring round its
 * target may be somewhere it cannot stand or reach (beyond a wall, out in deep water), or keep
 * running away with a fleeing target. It must give that place up and go straight in, not circle.
 */

const BASE = loadGameContent();
const RATTLER = BASE.require(EnemyType, 'enemy.rattler');
const CONTENT = loadGameContent().register([
  // The same toy without swarming: how fast a plain chaser bites.
  EnemyType.define({
    ...(RATTLER as EnemyDef),
    id: 'enemy.test-lone-rattler',
    ai: { ...RATTLER.ai, swarm: undefined, shriek: undefined },
  }),
]);
const TPS = 20;
/** How long, past arriving, a swarmer may take to bite (s): the place's time limit and a blow. */
const GRACE_SECONDS = 2 + 1.5;

/** The tick each of `pack` first hurts `bait`, running `ticks` (calling `each` before each tick). */
function firstBites(
  sim: Sim,
  pack: readonly number[],
  bait: number,
  ticks: number,
  each?: (t: number) => void,
): Map<number, number> {
  const bites = new Map<number, number>();
  for (let t = 0; t < ticks && bites.size < pack.length; t++) {
    each?.(t);
    sim.tickOnce();
    for (const e of sim.events.drain() as SimEvent[]) {
      if (e.type !== 'ENTITY_DAMAGED' || e.entityId !== bait || e.sourceId === null) continue;
      if (pack.includes(e.sourceId) && !bites.has(e.sourceId)) bites.set(e.sourceId, t);
    }
  }
  return bites;
}

/** A fighter the pack goes for, that does not go down while the test runs. */
function bait(sim: Sim, at: { x: number; y: number; z: number }): number {
  return sim.spawnCombatant({
    faction: 'PLAYERS',
    position: at,
    healthMax: 1_000_000,
  });
}

describe('a swarming pack still bites (#49)', () => {
  it('reaches someone with their back to a wall, every member within a few seconds', () => {
    // A long wall just behind the bait: half the ring round it lies beyond the wall.
    const walled: StaticWorldData = {
      ...FLAT_GROUND,
      primitives: [
        {
          // Thick: places on the ring behind the bait lie inside it, where nothing can stand.
          shape: { type: 'BOX', halfExtents: { x: 30, y: 2, z: 2 } },
          position: { x: 0, y: 2, z: 2.65 },
        },
      ],
    };
    const sim = createSim({
      seed: 'wall',
      mode: 'MULTIPLAYER',
      content: CONTENT,
      staticWorld: walled,
    });
    const target = bait(sim, { x: 0, y: 0, z: 0 });
    const pack = [-3, -1, 1, 3].map((dx) =>
      sim.spawnEnemy('enemy.rattler', { x: dx, z: -14 }, Math.PI),
    );
    const bites = firstBites(sim, pack, target, TPS * 12);
    sim.dispose();
    expect(bites.size).toBe(pack.length);
    // About 3 s to run 14 m and swing (a plain chaser's slowest here: 4.55 s), then the grace.
    for (const t of bites.values()) expect(t / TPS).toBeLessThanOrEqual(3 + GRACE_SECONDS);
  });

  it('runs down someone fleeing in a straight line no later than a plain chaser, plus the limit', () => {
    /** Seconds until it first swings at a target fleeing along +X (a melee wind-up misses a
     * target moving steadily away, swarming or not: the swing is when it has caught up). */
    const chase = (enemyId: string): number => {
      const sim = createSim({
        seed: 'run',
        mode: 'MULTIPLAYER',
        content: CONTENT,
        staticWorld: FLAT_GROUND,
      });
      sim.addPlayer('a', { displayName: 'a' });
      const rattler = sim.spawnEnemy(enemyId, { x: -6, z: 0 }, -Math.PI / 2);
      // 3.6 m/s: a run, under the Rattler's 5.2.
      const speed = 3.6;
      for (let t = 0; t < TPS * 20; t++) {
        const m = sim.getPlayerMotion('a')!;
        sim.setPlayerMotion('a', { ...m, x: (speed * t) / TPS, z: 0, vx: speed, vy: 0, vz: 0 });
        sim.tickOnce();
        sim.events.drain();
        if (sim.getAi(rattler)?.state === 'ATTACK') {
          sim.dispose();
          return t / TPS;
        }
      }
      sim.dispose();
      return Number.POSITIVE_INFINITY;
    };
    const plain = chase('enemy.test-lone-rattler');
    const swarming = chase('enemy.rattler');
    expect(Number.isFinite(plain)).toBe(true);
    expect(swarming).toBeLessThanOrEqual(plain + GRACE_SECONDS);
  });

  describe('at the water’s edge', () => {
    let world: WorldData;
    beforeAll(() => {
      world = generateWorld({ seed: 'rattlers-shore', ...worldContent(BASE) });
    });

    it('reaches someone standing on a shore, every member within a few seconds', () => {
      const sim = createSim({ seed: 'shore', mode: 'MULTIPLAYER', content: CONTENT, world });
      const terrain = sim.terrain!;
      const wade = RATTLER.ai.maxWadeDepth;
      const dry = (x: number, z: number) => terrain.waterDepthAt(x, z) === 0;
      // A dry spot with deep water 2–3 m off one side, and 14 m of dry land on the other.
      let spot: { x: number; z: number; ax: number; az: number } | null = null;
      search: for (let x = -400; x <= 400; x += 2) {
        for (let z = -400; z <= 400; z += 2) {
          if (!dry(x, z) || terrain.slopeAt(x, z) > 0.3) continue;
          for (let k = 0; k < 8; k++) {
            const a = (k * Math.PI) / 4;
            const [ux, uz] = [Math.cos(a), Math.sin(a)];
            if (terrain.waterDepthAt(x + ux * 2.8, z + uz * 2.8) <= wade + 0.5) continue;
            let land = true;
            for (let d = 1; d <= 16 && land; d++) {
              land = dry(x - ux * d, z - uz * d) && terrain.slopeAt(x - ux * d, z - uz * d) < 0.3;
            }
            if (land) {
              spot = { x, z, ax: x - ux * 14, az: z - uz * 14 };
              break search;
            }
          }
        }
      }
      expect(spot).not.toBeNull();
      const s = spot!;
      const target = bait(sim, { x: s.x, y: terrain.heightAt(s.x, s.z), z: s.z });
      const pack = [-1.5, 0, 1.5].map((o) =>
        sim.spawnEnemy(
          'enemy.rattler',
          { x: s.ax + o, z: s.az + o },
          Math.atan2(-(s.x - s.ax), -(s.z - s.az)),
        ),
      );
      const bites = firstBites(sim, pack, target, TPS * 14);
      sim.dispose();
      expect(bites.size).toBe(pack.length);
      // Over rough ground a plain chaser's slowest here takes 8.05 s.
      for (const t of bites.values()) expect(t / TPS).toBeLessThanOrEqual(8.05 + GRACE_SECONDS);
    });
  });
});

describe('a swarmer gives its place up (#49, review of #368)', () => {
  /** The CHASE state alone: a target at the origin, the Rattler 10 m off along -Z. */
  function scene(o: { walkable?: (p: { x: number; z: number }) => boolean } = {}) {
    const me = { x: 0, y: 0, z: -10 };
    const there = { x: 0, y: 0, z: 0 };
    let tick = 0;
    const b = {
      eid: 5,
      def: RATTLER,
      home: { x: 0, z: -10 },
      target: 1,
      seenAt: 0,
      lastKnown: null,
      awareness: new Map(),
      blocked: false,
      goal: null,
      pace: 'STOP',
      path: [],
      pathGoal: null,
      face: null,
      swarmSlot: null,
      swarmUntil: 0,
      // Its turn to strike (#372): it goes in.
      turn: 1,
      returning: false,
    } as unknown as Brain;
    const v = {
      get tick() {
        return tick;
      },
      config: DEFAULT_AI,
      ticks: (s: number) => Math.round(s * TPS),
      targetable: () => true,
      position: (eid: number) => (eid === 1 ? there : me),
      toBody: () => Math.hypot(me.x - there.x, me.z - there.z) - 0.6,
      attackReach: () => 0.6,
      walkable: (_b: Brain, p: { x: number; z: number }) => o.walkable?.(p) ?? true,
      keepOut: () => null,
    } as unknown as AiView;
    chase.enter?.(b, v);
    const step = () => {
      tick++;
      b.seenAt = tick;
      chase.tick(b, v);
    };
    /** Whether it is making for the target itself now (not a place beside it). */
    const straightIn = () => !!b.goal && Math.hypot(b.goal.x - there.x, b.goal.z - there.z) < 0.01;
    return { b, me, step, straightIn };
  }

  it('makes for its place while it can stand there and get there', () => {
    const s = scene();
    s.step();
    expect(s.b.swarmSlot).not.toBeNull();
    expect(s.straightIn()).toBe(false);
  });

  it('when the place is somewhere it cannot stand (deep water, inside a wall)', () => {
    const s = scene({ walkable: () => false });
    s.step();
    expect(s.straightIn()).toBe(true);
  });

  it('when there is no way to the place', () => {
    const s = scene();
    s.step();
    s.b.blocked = true;
    s.step();
    expect(s.straightIn()).toBe(true);
  });

  it('once it is already nearer the target than the ring', () => {
    const s = scene();
    s.step();
    s.me.z = -2; // 2 m off: inside the 2.8 m ring
    s.step();
    expect(s.straightIn()).toBe(true);
  });

  it('after the time it should take to get there and 2 s more, reached or not', () => {
    const s = scene();
    // 10 m at 5.2 m/s is about 2 s; it never gets nearer (a target running as fast).
    for (let i = 0; i < TPS * 3.5; i++) s.step();
    expect(s.straightIn()).toBe(false);
    for (let i = 0; i < TPS * 1; i++) s.step();
    expect(s.straightIn()).toBe(true);
  });
});
