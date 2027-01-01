import { loadGameContent, ScareType, type ScareDef } from '@fch/content';
import { createRng } from '@fch/shared';
import { describe, expect, it } from 'vitest';
import {
  AGAIN_AFTER_SECONDS,
  AGAIN_APART,
  CALM_SECONDS,
  createScares,
  FIRST_CALM_SECONDS,
  FIRST_HOLD_SECONDS,
  GAP_SECONDS,
  HURT_BELOW,
  NEAREST,
  type ScarePlayer,
} from '../src/scare/scares';

/**
 * When, which and where a staged scare comes (#491), with a made-up world: a player on open
 * ground, trunks everywhere, nobody seeing anything past 60 m.
 */

const HZ = 20;
const SCARES = loadGameContent().all(ScareType);
/** Both may come again (the first one is once a game): enough to see the pace. */
const AGAIN = SCARES.map((s) => ({ ...s, firstOnly: false }));

interface Put {
  tick: number;
  scareId: string;
  x: number;
  z: number;
  player: ScarePlayer;
  cover: { x: number; z: number; r: number } | null;
}

function world(opts: {
  seed?: string;
  scares?: readonly ScareDef[];
  player?: (t: number) => Partial<ScarePlayer>;
  seenWithin?: number;
  met?: boolean;
  burstsAfter?: number;
}) {
  const put: Put[] = [];
  let cover: { x: number; z: number; r: number } | null = null;
  const alive = new Map<number, number>();
  let tick = 0;
  let next = 100;
  const player = (): ScarePlayer => ({
    eid: 1,
    x: 0,
    z: -tick * 0.07,
    yaw: 0,
    health: 1,
    fighting: false,
    atFire: false,
    ...opts.player?.(tick),
  });
  const trunks = [];
  for (let z = 0; z > -3000; z -= 5) for (const x of [-3.5, 3.5]) trunks.push({ x, z, r: 0.6 });
  const scares = createScares({
    rng: createRng(opts.seed ?? 'pace'),
    hz: HZ,
    scares: opts.scares ?? SCARES,
    trunks,
    players: () => [player()],
    phase: () => 'DAY',
    body: () => ({ radius: 0.35, height: 1.9 }),
    seen: (x, z) => {
      const p = player();
      return Math.hypot(x - p.x, z - p.z) < (opts.seenWithin ?? 0);
    },
    standable: () => true,
    inFirelight: () => false,
    everSpawned: () => opts.met ?? true,
    kindOf: (eid) => (alive.has(eid) ? 'enemy.hollowed' : null),
    position: (eid) => (alive.has(eid) ? { x: 0, z: player().z - 20 } : null),
    // It bursts (stops waiting) a while after it is put there.
    waiting: (eid) => alive.has(eid) && tick < alive.get(eid)! + (opts.burstsAfter ?? 20) * HZ,
    spawn: () => {
      const eid = next++;
      alive.set(eid, tick);
      return eid;
    },
    lieInWait: (_eid, _def, _player, c) => {
      cover = c;
    },
    remove: (eid) => void alive.delete(eid),
    started: (scareId, _eid, _player, at) =>
      put.push({ tick, scareId, ...at, player: player(), cover }),
  });
  return {
    put,
    scares,
    run(seconds: number) {
      for (let i = 0; i < seconds * HZ; i++) {
        tick++;
        scares.tick(tick);
      }
    },
  };
}

describe('scare pacing (#491)', () => {
  it('waits out the first minute and the calm, then keeps 3 to 6 minutes apart', () => {
    for (const seed of ['a', 'b', 'c', 'd']) {
      const w = world({ seed, scares: AGAIN });
      w.run(30 * 60);
      expect(w.put.length).toBeGreaterThanOrEqual(4);
      expect(w.put[0]!.tick).toBeGreaterThanOrEqual(
        Math.max(FIRST_CALM_SECONDS, CALM_SECONDS) * HZ,
      );
      for (let i = 1; i < w.put.length; i++) {
        const gap = (w.put[i]!.tick - w.put[i - 1]!.tick) / HZ;
        expect(gap).toBeGreaterThanOrEqual(GAP_SECONDS[0]);
        expect(gap).toBeLessThanOrEqual(GAP_SECONDS[1] + 1);
      }
    }
  });

  it('with three or more to choose from, never the same one twice in a row', () => {
    const three = [...AGAIN, { ...AGAIN[1]!, id: 'scare.behind-trunk-too' }];
    const w = world({ scares: three });
    w.run(60 * 60);
    expect(w.put.length).toBeGreaterThan(6);
    for (let i = 1; i < w.put.length; i++)
      expect(w.put[i]!.scareId).not.toBe(w.put[i - 1]!.scareId);
  });

  it('with fewer, one may come again: 5 minutes on at the least, from cover 25 m from the last', () => {
    // Met already: only the trunk scare can come, again and again.
    const w = world({ met: true });
    w.run(60 * 60);
    expect(w.put.length).toBeGreaterThanOrEqual(4);
    for (let i = 1; i < w.put.length; i++) {
      const [a, b] = [w.put[i - 1]!, w.put[i]!];
      expect(b.scareId).toBe('scare.behind-trunk');
      expect((b.tick - a.tick) / HZ).toBeGreaterThanOrEqual(AGAIN_AFTER_SECONDS);
      expect(Math.hypot(b.cover!.x - a.cover!.x, b.cover!.z - a.cover!.z)).toBeGreaterThanOrEqual(
        AGAIN_APART,
      );
    }
  });

  it('holds the first one’s kind back from other spawns until it springs, or for 4 minutes', () => {
    const w = world({ met: false });
    expect(w.scares.holds('enemy.hollowed')).toBe(true);
    expect(w.scares.holds('enemy.rattler')).toBe(false);
    w.run(100);
    expect(w.put[0]?.scareId).toBe('scare.first-one');
    expect(w.scares.holds('enemy.hollowed')).toBe(true);
    w.scares.burst('scare.first-one');
    expect(w.scares.holds('enemy.hollowed')).toBe(false);
    // Never sprung: let go after 4 minutes all the same.
    const late = world({ met: false, seenWithin: 1e9 });
    late.run(FIRST_HOLD_SECONDS - 1);
    expect(late.scares.holds('enemy.hollowed')).toBe(true);
    late.run(2);
    expect(late.scares.holds('enemy.hollowed')).toBe(false);
  });

  it('the first one only while its kind has not been met', () => {
    const fresh = world({ met: false });
    fresh.run(200);
    expect(fresh.put[0]?.scareId).toBe('scare.first-one');
    const met = world({ met: true });
    met.run(30 * 60);
    expect(met.put.map((p) => p.scareId)).not.toContain('scare.first-one');
  });

  it('none in a fight, below 30 % health or at the fire; each resets the calm', () => {
    const until = 400 * HZ;
    for (const [name, busy] of [
      ['fighting', { fighting: true }],
      ['hurt', { health: HURT_BELOW - 0.05 }],
      ['at the fire', { atFire: true }],
    ] as const) {
      const w = world({ scares: AGAIN, player: (t) => (t < until ? busy : {}) });
      w.run(600);
      expect(w.put.length, name).toBeGreaterThan(0);
      // Nothing while busy, and a whole calm after it ends.
      expect(w.put[0]!.tick, name).toBeGreaterThanOrEqual(until + CALM_SECONDS * HZ - HZ);
    }
  });

  it('never put where the player sees, nor nearer than 5 m', () => {
    const w = world({ seenWithin: 45 });
    w.run(30 * 60);
    for (const p of w.put) {
      const d = Math.hypot(p.x - p.player.x, p.z - p.player.z);
      expect(d).toBeGreaterThanOrEqual(Math.max(45, NEAREST));
    }
  });

  it('one that waited for nothing is taken away once its player has gone on', () => {
    // It never bursts; the player walks on past it.
    const w = world({ burstsAfter: 1e9 });
    w.run(30 * 60);
    // Given up and another put in its place: the same one may come again, never having sprung.
    expect(w.put.length).toBeGreaterThanOrEqual(2);
    expect(w.put[1]!.scareId).toBe(w.put[0]!.scareId);
  });
});
