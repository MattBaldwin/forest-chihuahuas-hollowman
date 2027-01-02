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
  FIRST_FAILS_BEFORE_NEXT,
  GAP_SECONDS,
  HURT_BELOW,
  NEAREST,
  RETRY_SECONDS,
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
/** From behind the trunk alone (the day's other scares, such as "Behind you", left out). */
const TRUNK = SCARES.filter((s) => (s.id as string) === 'scare.behind-trunk');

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
  /** The game's day (from 1). */
  day?: number;
  burstsAfter?: number;
  /** Where it can stand, and come to the player from; everywhere, if absent. */
  standable?: (x: number, z: number, p: ScarePlayer) => boolean;
  reachable?: (x: number, z: number) => boolean;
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
    standable: (x, z) => opts.standable?.(x, z, player()) ?? true,
    ...(opts.reachable ? { reachable: opts.reachable } : {}),
    inFirelight: () => false,
    everSpawned: () => opts.met ?? true,
    day: () => opts.day ?? 1,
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
    const three = [...AGAIN, { ...AGAIN[1]!, id: 'scare.behind-trunk-too' as ScareDef['id'] }];
    const w = world({ scares: three });
    w.run(60 * 60);
    expect(w.put.length).toBeGreaterThan(6);
    for (let i = 1; i < w.put.length; i++)
      expect(w.put[i]!.scareId).not.toBe(w.put[i - 1]!.scareId);
  });

  it('with fewer, one may come again: 5 minutes on at the least, from cover 25 m from the last', () => {
    // Only the trunk scare, again and again.
    const w = world({ met: true, scares: TRUNK });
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
    w.run(FIRST_CALM_SECONDS + 10);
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

  it('the first one: open on day 1 until it has run, even after its kind was met (#505)', () => {
    // Its kind met already (another scare came first): it is still open on day 1.
    const met = world({ met: true });
    met.run(200);
    expect(met.put[0]?.scareId).toBe('scare.first-one');
    // Once it has run, never again.
    const ran = world({ met: true });
    ran.run(200);
    expect(ran.put[0]?.scareId).toBe('scare.first-one');
    ran.scares.burst('scare.first-one');
    const before = ran.put.length;
    ran.run(30 * 60);
    expect(ran.put.slice(before).map((p) => p.scareId)).not.toContain('scare.first-one');
    // From day 2 it is closed, run or not.
    const later = world({ met: false, day: 2 });
    later.run(30 * 60);
    expect(later.put.map((p) => p.scareId)).not.toContain('scare.first-one');
  });

  it('none in a fight or below 30 % health, and each resets the calm', () => {
    const until = 400 * HZ;
    for (const [name, busy] of [
      ['fighting', { fighting: true }],
      ['hurt', { health: HURT_BELOW - 0.05 }],
    ] as const) {
      const w = world({ scares: AGAIN, player: (t) => (t < until ? busy : {}) });
      w.run(600);
      expect(w.put.length, name).toBeGreaterThan(0);
      // Nothing while busy, and a whole calm after it ends.
      expect(w.put[0]!.tick, name).toBeGreaterThanOrEqual(until + CALM_SECONDS * HZ - HZ);
    }
  });

  it('none at the fire, but the fire does not start the calm over (#505)', () => {
    const until = 400 * HZ;
    const w = world({ scares: AGAIN, player: (t) => (t < until ? { atFire: true } : {}) });
    w.run(600);
    expect(w.put.length).toBeGreaterThan(0);
    expect(w.put[0]!.tick).toBeGreaterThanOrEqual(until);
    expect(w.put[0]!.tick).toBeLessThan(until + CALM_SECONDS * HZ);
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
    const w = world({ burstsAfter: 1e9, scares: TRUNK });
    w.run(30 * 60);
    // Given up and another put in its place: the same one may come again, never having sprung.
    expect(w.put.length).toBeGreaterThanOrEqual(2);
    expect(w.put[1]!.scareId).toBe(w.put[0]!.scareId);
  });

  it('the first one: 22 to 45 m off, anywhere within 60° of where they look (#505)', () => {
    for (const seed of ['r-a', 'r-b', 'r-c', 'r-d', 'r-e', 'r-f']) {
      const w = world({ seed, met: false });
      w.run(FIRST_CALM_SECONDS + 5);
      const f = w.put[0]!;
      expect(f.scareId).toBe('scare.first-one');
      const dx = f.x - f.player.x;
      const dz = f.z - f.player.z;
      expect(Math.hypot(dx, dz)).toBeGreaterThanOrEqual(22 - 1e-9);
      expect(Math.hypot(dx, dz)).toBeLessThanOrEqual(45 + 1e-9);
      // They look along -z (yaw 0).
      const off = (Math.abs(Math.atan2(dx, -dz)) * 180) / Math.PI;
      expect(off).toBeLessThanOrEqual(60 + 1e-9);
    }
  });

  it('never where it could not come to them from on the nav grid (#505)', () => {
    const w = world({ met: false, reachable: () => false });
    w.run(20 * 60);
    expect(w.put).toEqual([]);
    const some = world({ met: false, reachable: (x) => x > 0 });
    some.run(20 * 60);
    expect(some.put.length).toBeGreaterThan(0);
    for (const p of some.put) expect(p.x).toBeGreaterThan(0);
  });

  it('after tries that found no place for one, the next gets its turn (#505): six for the first one', () => {
    // Room only within 12 m of them: the first one (22 to 45 m) never finds a place. It keeps its
    // turn for six tries (it must stand hidden yet in their picture; another Hollowed coming first
    // would take its place for good), then the next has its turn.
    const w = world({
      met: false,
      standable: (x, z, p) => Math.hypot(x - p.x, z - p.z) <= 12,
    });
    w.run(FIRST_CALM_SECONDS + (FIRST_FAILS_BEFORE_NEXT + 1) * RETRY_SECONDS + 5);
    expect(w.put[0]?.scareId).toBeDefined();
    expect(w.put[0]!.scareId).not.toBe('scare.first-one');
    expect(w.put[0]!.tick / HZ).toBeGreaterThanOrEqual(
      FIRST_CALM_SECONDS + FIRST_FAILS_BEFORE_NEXT * RETRY_SECONDS - 1,
    );
  });

  it('passing through firelight holds one back, but does not start the calm over (#505)', () => {
    // At the fire every other 10 s for the first 140 s, as a walk round a small camp.
    const w = world({
      met: false,
      player: (t) => ({ atFire: t / HZ < 140 && Math.floor(t / HZ / 10) % 2 === 0 }),
    });
    w.run(FIRST_CALM_SECONDS + 20);
    expect(w.put[0]?.tick).toBeDefined();
    expect(w.put[0]!.tick / HZ).toBeLessThan(FIRST_CALM_SECONDS + 11);
  });
});
