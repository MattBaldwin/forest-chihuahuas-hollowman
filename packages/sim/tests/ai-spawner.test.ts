import { EnemyTableType, EnemyType, loadGameContent, type EnemyTableDef } from '@fch/content';
import type { Phase } from '@fch/protocol';
import { createRng } from '@fch/shared';
import { describe, expect, it } from 'vitest';
import { DEFAULT_AI } from '../src/ai/config';
import { createSpawner, pickEnemy, type SpawnerDeps } from '../src/ai/spawner';
import { createSim } from '../src/sim';
import { ringOneWorld } from './ring-one-world';

/*
 * The zone and phase spawner (#44). The spawner runs on its inputs alone, so these tests give it
 * a made-up forest: zones by side of x = 0, ground and sight as plain functions.
 */

const CONTENT = loadGameContent().register([
  EnemyType.define({
    id: 'enemy.test-day',
    name: 'D',
    model: 'models/test',
    healthMax: 10,
    xpTier: 1,
  }),
  EnemyType.define({
    id: 'enemy.test-night',
    name: 'N',
    model: 'models/test',
    healthMax: 10,
    xpTier: 1,
  }),
  EnemyType.define({
    id: 'enemy.test-shy',
    name: 'S',
    model: 'models/test',
    healthMax: 10,
    xpTier: 1,
    light: { kind: 'AVOID', threshold: 0.25 },
  }),
  EnemyTableType.define({
    id: 'enemy-table.test-west',
    entries: [
      { enemy: 'enemy.test-day', weight: 1, phases: ['DAY'] },
      { enemy: 'enemy.test-night', weight: 3, phases: ['NIGHT', 'DUSK'] },
    ],
  }),
  EnemyTableType.define({
    id: 'enemy-table.test-east',
    entries: [{ enemy: 'enemy.test-shy', weight: 1 }],
  }),
]);
const table = (id: string) => CONTENT.require(EnemyTableType, id);

interface Fake {
  spawns: { enemyId: string; x: number; z: number }[];
  despawned: number[];
  tick(n: number): void;
}

function forest(
  o: Partial<Omit<SpawnerDeps, 'phase'>> & { seed?: string; phase?: Phase } = {},
): Fake {
  const spawns: Fake['spawns'] = [];
  const despawned: number[] = [];
  const alive = new Map<number, { eid: number; x: number; z: number; up: boolean }>();
  let next = 100;
  const run = createSpawner({
    rng: createRng(o.seed ?? 'spawner'),
    config: { ...DEFAULT_AI.population, everyTicks: 1 },
    phase: () => o.phase ?? 'NIGHT',
    players: () => [{ x: 0, z: 0 }],
    spawned: () => [...alive.values()],
    zoneAt: (x) => (x < 0 ? 'zone.west' : 'zone.east'),
    tablesFor: (zone): EnemyTableDef[] =>
      zone === 'zone.west' ? [table('enemy-table.test-west')] : [table('enemy-table.test-east')],
    enemy: (id) => CONTENT.get(EnemyType, id),
    walkable: () => true,
    watched: () => false,
    sourceLight: () => 0,
    spawn: (enemyId, x, z) => {
      spawns.push({ enemyId, x, z });
      alive.set(next, { eid: next, x, z, up: true });
      return next++;
    },
    despawn: (eid) => {
      despawned.push(eid);
      alive.delete(eid);
    },
    ...Object.fromEntries(Object.entries(o).filter(([k]) => k !== 'phase' && k !== 'seed')),
  });
  return {
    spawns,
    despawned,
    tick(n) {
      for (let i = 0; i < n; i++) run(i);
    },
  };
}

describe('enemy spawner (#44)', () => {
  it('picks from the zone tables by weight, only what spawns in the phase', () => {
    const rng = createRng('pick');
    const west = [table('enemy-table.test-west')];
    const night = Array.from({ length: 200 }, () => pickEnemy(west, 'NIGHT', rng));
    expect(new Set(night)).toEqual(new Set(['enemy.test-night']));
    const day = Array.from({ length: 50 }, () => pickEnemy(west, 'DAY', rng));
    expect(new Set(day)).toEqual(new Set(['enemy.test-day']));
    expect(pickEnemy(west, 'DAWN', rng)).toBeNull();
    expect(pickEnemy([], 'NIGHT', rng)).toBeNull();
  });

  it('fills to its population, one at a time, out of reach of the players', () => {
    const f = forest();
    f.tick(1);
    expect(f.spawns).toHaveLength(1);
    f.tick(20);
    expect(f.spawns).toHaveLength(DEFAULT_AI.population.perPlayer);
    for (const s of f.spawns) {
      const r = Math.hypot(s.x, s.z);
      expect(r).toBeGreaterThanOrEqual(DEFAULT_AI.population.spawnMin);
      expect(r).toBeLessThanOrEqual(DEFAULT_AI.population.spawnMax);
      // Each from the table of the zone it landed in.
      expect(s.enemyId).toBe(s.x < 0 ? 'enemy.test-night' : 'enemy.test-shy');
    }
  });

  it('spawns nothing where it is seen, cannot stand, or stands in light it answers', () => {
    expect(forest({ watched: () => true }).spawns).toHaveLength(0);
    const seen = forest({ watched: () => true });
    seen.tick(50);
    expect(seen.spawns).toHaveLength(0);
    const wet = forest({ walkable: () => false });
    wet.tick(50);
    expect(wet.spawns).toHaveLength(0);
    // The light-shy enemy keeps out of the lit east; the west's night table still fills.
    const lit = forest({ sourceLight: (x) => (x < 0 ? 0 : 1) });
    lit.tick(50);
    expect(lit.spawns.length).toBeGreaterThan(0);
    expect(lit.spawns.every((s) => s.enemyId === 'enemy.test-night')).toBe(true);
  });

  it('spawns nothing in a phase no table entry has, or with no zones', () => {
    const dawn = forest({ phase: 'DAWN', zoneAt: () => 'zone.west' });
    dawn.tick(50);
    expect(dawn.spawns).toHaveLength(0);
    const none = forest({ zoneAt: () => null });
    none.tick(50);
    expect(none.spawns).toHaveLength(0);
  });

  it('removes its enemies once every player is far away, and then spawns again', () => {
    let player = { x: 0, z: 0 };
    const f = forest({ players: () => [player] });
    f.tick(20);
    expect(f.spawns).toHaveLength(3);
    player = { x: 500, z: 500 };
    f.tick(1);
    expect(f.despawned).toHaveLength(3);
    f.tick(20);
    expect(f.spawns).toHaveLength(6);
  });

  it('is deterministic for a seed', () => {
    const a = forest({ seed: 's' });
    const b = forest({ seed: 's' });
    const c = forest({ seed: 't' });
    a.tick(20);
    b.tick(20);
    c.tick(20);
    expect(a.spawns).toEqual(b.spawns);
    expect(a.spawns).not.toEqual(c.spawns);
  });

  it('takes nobody away from around someone down, and sends new ones only to those up', () => {
    const down = { x: -400, z: 0 };
    let up = [{ x: 0, z: 0 }, down];
    let there = up;
    const f = forest({ players: () => up, present: () => there });
    f.tick(40);
    const near = (p: { x: number; z: number }) =>
      f.spawns.filter((s) => Math.hypot(s.x - p.x, s.z - p.z) <= DEFAULT_AI.population.despawn);
    const [here, about] = [near(up[0]!).length, near(down).length];
    expect(about).toBeGreaterThan(0);
    // The second one goes down, and the first is up on a fresh spot.
    up = [{ x: 400, z: 0 }];
    there = [...up, down];
    f.tick(200);
    expect(near(down)).toHaveLength(about);
    expect(near(up[0]!).length).toBeGreaterThan(0);
    expect(f.despawned).toHaveLength(here);
    // Nobody up at all: nobody new comes, and nobody goes.
    const all = f.spawns.length;
    [up, there] = [[], [down, up[0]!]];
    f.tick(200);
    expect(f.spawns).toHaveLength(all);
    expect(f.despawned).toHaveLength(here);
    there = [{ x: 9000, z: 0 }];
    f.tick(1);
    expect(f.despawned).toHaveLength(all);
  });

  it('spawns nothing in the shipped game: every preset keeps spawning off until models land (#46)', () => {
    const content = loadGameContent();
    // The first ring is all the spawner can reach from a player at camp in these ticks
    // (spawns land 35–60 m away; the ring reaches past 200 m).
    const world = ringOneWorld(content, 'spawner-world');
    const sim = createSim({ seed: 'spawner-world', mode: 'MULTIPLAYER', world, content });
    sim.addPlayer('p', { displayName: 'P' });
    for (let i = 0; i < 100; i++) sim.tickOnce();
    expect(sim.aiCost().enemies).toBe(0);
    sim.dispose();
  });
});
