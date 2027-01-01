import { EnemyType, loadGameContent } from '@fch/content';
import type { SimEvent } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { FLAT_GROUND, type StaticWorldData } from '../src/physics/static-world';
import { FAIR_DAY, FAIR_NIGHT } from '../src/ai/states/wait';
import { CALM_SECONDS, NEAREST } from '../src/scare/scares';
import { createSim } from '../src/sim';

/**
 * Staged scares (#491), the first two: the first one (a Hollowed with its back turned off the way
 * ahead) and from behind the trunk (one bursting out 5 to 7 m ahead, to the side). A player walks
 * straight on at a walk; the scares come to them. Fair: never put in their sight or nearer than
 * 5 m, and never a blow sooner than 1.2 s by day (1.0 s at night) after it could be seen or heard.
 */

const CONTENT = loadGameContent();
const TPS = 20;
const HOLLOWED = CONTENT.require(EnemyType, 'enemy.hollowed');
const WALK = 1.4;

/** Trunks every `every` metres either side of the way (x = ±`aside`), as far as it goes. */
function grove(every: number, aside: number, r: number): StaticWorldData {
  const primitives = [];
  for (let z = -8; z > -1200; z -= every)
    for (const x of [-aside, aside])
      primitives.push({
        shape: { type: 'CYLINDER' as const, halfHeight: 6, radius: r },
        position: { x, y: 6, z },
      });
  return { ...FLAT_GROUND, primitives };
}

function walk(opts: { seed: string; world?: StaticWorldData; metOne?: boolean; night?: boolean }) {
  const sim = createSim({
    seed: opts.seed,
    mode: 'MULTIPLAYER',
    content: CONTENT,
    staticWorld: opts.world ?? FLAT_GROUND,
    enemySpawns: false,
    scares: true,
    config: { combat: { playerHealthMax: 1e5 } },
  });
  sim.addPlayer('ann', { displayName: 'Ann' });
  const ann = sim.playerEntity('ann')!;
  if (opts.night) sim.skipToPhase('NIGHT');
  // A Hollowed shown once already (this game is past its first one).
  if (opts.metOne) sim.despawnCombatant(sim.spawnEnemy(HOLLOWED.id, { x: 500, z: 500 }));
  let seq = 0;
  let z = 0;
  const events: { at: number; e: SimEvent }[] = [];
  /** The first tick each scare's enemy was seen by the player, by entity. */
  const seenAt = new Map<number, number>();
  const waiting = new Set<number>();
  const step = (speed = WALK) => {
    z -= speed / TPS;
    const m = sim.getPlayerMotion('ann')!;
    sim.setPlayerMotion('ann', { ...m, x: 0, z, vx: 0, vz: -speed });
    seq++;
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
    for (const e of sim.events.drain()) {
      events.push({ at: sim.tick, e });
      if (e.type === 'SCARE_STARTED') waiting.add(e.entityId);
    }
    for (const eid of waiting) {
      if (!seenAt.has(eid) && sim.observedBy(eid).length > 0) seenAt.set(eid, sim.tick);
      if (sim.getAi(eid)?.state !== 'WAIT') waiting.delete(eid);
    }
  };
  const at = (eid: number) => sim.snapshot().entities[eid]!.transform!;
  return { sim, ann, events, seenAt, step, at, z: () => z };
}

type Started = Extract<SimEvent, { type: 'SCARE_STARTED' }>;
type Burst = Extract<SimEvent, { type: 'SCARE_BURST' }>;

function first<T extends SimEvent['type']>(
  events: readonly { at: number; e: SimEvent }[],
  type: T,
  eid?: number,
): { at: number; e: Extract<SimEvent, { type: T }> } | undefined {
  return events.find(
    (x) =>
      x.e.type === type && (eid === undefined || (x.e as { entityId?: number }).entityId === eid),
  ) as { at: number; e: Extract<SimEvent, { type: T }> } | undefined;
}

describe('staged scares (#491)', () => {
  it('the first one: out of sight and far off when put there, bursts near, fair, then a normal foe', () => {
    for (const seed of ['first-a', 'first-b', 'first-c']) {
      const w = walk({ seed });
      let where: { x: number; z: number } | null = null;
      for (let i = 0; i < 240 * TPS; i++) {
        w.step();
        const s = first(w.events, 'SCARE_STARTED');
        if (s && !where) {
          const p = w.at(s.e.entityId);
          where = { x: p.x, z: p.z };
          // Not seen, and not near, the tick it is put there.
          expect(w.sim.observedBy(s.e.entityId)).toEqual([]);
          expect(Math.hypot(p.x, p.z - w.z())).toBeGreaterThanOrEqual(NEAREST);
        }
        if (first(w.events, 'ATTACK_STARTED', s?.e.entityId)) break;
      }
      const s = first(w.events, 'SCARE_STARTED');
      expect(s?.e.scareId).toBe('scare.first-one');
      // Not before the calm.
      expect(s!.at).toBeGreaterThanOrEqual(CALM_SECONDS * TPS);
      const eid = s!.e.entityId;
      const burst = first(w.events, 'SCARE_BURST', eid);
      expect(burst).toBeDefined();
      expect((burst!.e as Burst).distance).toBeLessThanOrEqual(12.5);
      // It screamed as it ran.
      expect(first(w.events, 'RUSH_STARTED', eid)).toBeDefined();
      // A normal foe: it came at them and swung.
      const blow = first(w.events, 'ATTACK_STARTED', eid);
      expect(blow).toBeDefined();
      const warned = Math.min(
        w.seenAt.get(eid) ?? Infinity,
        first(w.events, 'RUSH_STARTED', eid)!.at,
      );
      expect((blow!.at - warned) / TPS).toBeGreaterThanOrEqual(FAIR_DAY);
    }
  });

  it('from behind the trunk: bursts 5 to 7 m off, to the side, and never strikes sooner than fair', () => {
    const world = grove(8, 4, 0.6);
    for (const night of [false, true])
      for (const seed of ['trunk-a', 'trunk-b', 'trunk-c']) {
        const w = walk({ seed, world, metOne: true, night });
        for (let i = 0; i < 240 * TPS; i++) {
          w.step();
          const s = first(w.events, 'SCARE_STARTED');
          if (s && first(w.events, 'ATTACK_STARTED', s.e.entityId)) break;
        }
        const s = first(w.events, 'SCARE_STARTED');
        expect(s?.e.scareId, `${seed} ${night ? 'night' : 'day'}`).toBe('scare.behind-trunk');
        const eid = (s!.e as Started).entityId;
        const burst = first(w.events, 'SCARE_BURST', eid);
        expect(burst).toBeDefined();
        // Out of their sight behind its trunk until it screams and bursts out.
        expect(w.seenAt.get(eid) ?? Infinity).toBeGreaterThanOrEqual(
          first(w.events, 'RUSH_STARTED', eid)!.at,
        );
        const d = (burst!.e as Burst).distance;
        expect(d).toBeGreaterThanOrEqual(NEAREST);
        expect(d).toBeLessThanOrEqual(7);
        const blow = first(w.events, 'ATTACK_STARTED', eid);
        expect(blow).toBeDefined();
        const rush = first(w.events, 'RUSH_STARTED', eid);
        expect(rush).toBeDefined();
        const warned = Math.min(w.seenAt.get(eid) ?? Infinity, rush!.at);
        expect((blow!.at - warned) / TPS).toBeGreaterThanOrEqual(night ? FAIR_NIGHT : FAIR_DAY);
      }
  });

  it('never behind a trunk too thin to hide it', () => {
    // A 0.45 m trunk shows a grown body's edges to the camera behind them: none is used.
    const w = walk({ seed: 'thin', world: grove(5, 3.5, 0.45), metOne: true });
    for (let i = 0; i < 200 * TPS; i++) w.step();
    expect(first(w.events, 'SCARE_STARTED')).toBeUndefined();
  });
});
