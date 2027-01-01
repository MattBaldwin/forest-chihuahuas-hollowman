import {
  EnemyTableType,
  EnemyType,
  loadGameContent,
  type EnemyDef,
  type EnemyTableDef,
} from '@fch/content';
import { INPUT_BUTTON, type SimEvent } from '@fch/protocol';
import { createRng } from '@fch/shared';
import { describe, expect, it } from 'vitest';
import { DEFAULT_AI } from '../src/ai/config';
import { createSpawner } from '../src/ai/spawner';
import { FLAT_GROUND } from '../src/physics/static-world';
import { createSim, type Sim } from '../src/sim';

/**
 * Rattlers (#49), the real content: packs, swarming, the shriek (and its Dread hook), noise lures
 * and their weakness to wide sweeps. By day on flat ground.
 */

const BASE = loadGameContent();
const RATTLER = BASE.require(EnemyType, 'enemy.rattler');
const { areaWeakness: _weak, ...plainRattler } = RATTLER;
const CONTENT = loadGameContent().register([
  // The same toy without its weakness, to measure the weakness against.
  EnemyType.define({
    ...(plainRattler as Omit<EnemyDef, 'areaWeakness'>),
    id: 'enemy.test-sturdy-rattler',
  }),
  // The same toy without swarming, to compare how a pack arrives.
  EnemyType.define({
    ...(RATTLER as EnemyDef),
    id: 'enemy.test-lone-rattler',
    ai: { ...RATTLER.ai, swarm: undefined },
  }),
  EnemyTableType.define({
    id: 'enemy-table.test-rattlers',
    entries: [{ enemy: 'enemy.rattler', weight: 1, pack: { min: 3, max: 5 } }],
  }),
]);

const ofType = <T extends SimEvent['type']>(events: readonly SimEvent[], type: T) =>
  events.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);
const dist = (a: { x: number; z: number }, b: { x: number; z: number }) =>
  Math.hypot(a.x - b.x, a.z - b.z);
/** Yaw that faces from `a` to `b` (sim convention: yaw 0 faces -Z). */
const facing = (a: { x: number; z: number }, b: { x: number; z: number }) =>
  Math.atan2(-(b.x - a.x), -(b.z - a.z));

function field(player: { x: number; z: number } | null = { x: 0, z: 0 }) {
  const sim: Sim = createSim({
    seed: 'rattlers',
    mode: 'MULTIPLAYER',
    content: CONTENT,
    staticWorld: FLAT_GROUND,
  });
  let seq = 0;
  let yaw = 0;
  if (player) {
    sim.addPlayer('a', { displayName: 'a' });
    // These scenes are written for players in the dark: switch the flashlight (on from the start, #375) off.
    sim.handleIntent('a', { type: 'TOGGLE_FLASHLIGHT', on: false });
    const m = sim.getPlayerMotion('a')!;
    sim.setPlayerMotion('a', { ...m, x: player.x, z: player.z, vx: 0, vy: 0, vz: 0 });
  }
  const pos = (eid: number) => {
    const e = sim.snapshot().entities[eid]!;
    return { x: e.transform!.x, z: e.transform!.z };
  };
  return {
    sim,
    pos,
    look(y: number) {
      yaw = y;
    },
    run(ticks: number, each?: () => void): SimEvent[] {
      const events: SimEvent[] = [];
      for (let i = 0; i < ticks; i++) {
        each?.();
        if (player) {
          sim.applyInput('a', {
            seq: ++seq,
            tick: sim.tick + 1,
            moveX: 0,
            moveY: 0,
            yaw,
            pitch: 0,
            buttons: 0,
          });
        }
        sim.tickOnce();
        events.push(...sim.events.drain());
      }
      return events;
    },
  };
}

describe('Rattlers (#49)', () => {
  it('spawn as a pack of three to five, together, in one go', () => {
    const table = CONTENT.require(EnemyTableType, 'enemy-table.test-rattlers');
    const sizes: number[] = [];
    for (let seed = 0; seed < 12; seed++) {
      const spawns: { x: number; z: number }[] = [];
      let next = 1;
      const run = createSpawner({
        rng: createRng(`pack-${seed}`),
        config: { ...DEFAULT_AI.population, everyTicks: 1, max: 12, perPlayer: 12 },
        phase: () => 'NIGHT',
        players: () => [{ x: 0, z: 0 }],
        spawned: () => [],
        zoneAt: () => 'zone.test',
        tablesFor: (): EnemyTableDef[] => [table],
        enemy: (id) => CONTENT.get(EnemyType, id),
        walkable: () => true,
        watched: () => false,
        sourceLight: () => 0,
        spawn: (_id, x, z) => {
          spawns.push({ x, z });
          return next++;
        },
        despawn: () => {},
      });
      run(0); // one run: one pack
      sizes.push(spawns.length);
      // Huddled round the first.
      for (const s of spawns) expect(dist(s, spawns[0]!)).toBeLessThanOrEqual(1.21);
    }
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(3);
    expect(Math.max(...sizes)).toBeLessThanOrEqual(5);
    expect(new Set(sizes).size).toBeGreaterThan(1);
  });

  it('puts no pack member where the first could not stand: across a kept-clear edge (#46)', () => {
    const table = CONTENT.require(EnemyTableType, 'enemy-table.test-rattlers');
    const blocked = (x: number, z: number) => (((Math.floor(x) + Math.floor(z)) % 2) + 2) % 2 === 1;
    let placed = 0;
    for (let seed = 0; seed < 40; seed++) {
      const spawns: { x: number; z: number }[] = [];
      // Kept clear: every other square metre, a chequerboard of edges a pack would straddle.
      const run = createSpawner({
        rng: createRng(`edge-${seed}`),
        config: { ...DEFAULT_AI.population, everyTicks: 1, max: 12, perPlayer: 12 },
        phase: () => 'NIGHT',
        players: () => [{ x: 0, z: 0 }],
        spawned: () => [],
        zoneAt: () => 'zone.test',
        tablesFor: (): EnemyTableDef[] => [table],
        enemy: (id) => CONTENT.get(EnemyType, id),
        walkable: () => true,
        watched: () => false,
        sourceLight: () => 0,
        blockedAt: blocked,
        spawn: (_id, x, z) => {
          spawns.push({ x, z });
          return spawns.length;
        },
        despawn: () => {},
      });
      run(0);
      placed += spawns.length;
      for (const s of spawns) expect(blocked(s.x, s.z)).toBe(false);
    }
    expect(placed).toBeGreaterThan(0);
  });

  it('never spawns a pack past the population cap', () => {
    const table = CONTENT.require(EnemyTableType, 'enemy-table.test-rattlers');
    let count = 0;
    const run = createSpawner({
      rng: createRng('cap'),
      config: { ...DEFAULT_AI.population, everyTicks: 1, max: 2, perPlayer: 2 },
      phase: () => 'NIGHT',
      players: () => [{ x: 0, z: 0 }],
      spawned: () => [],
      zoneAt: () => 'zone.test',
      tablesFor: (): EnemyTableDef[] => [table],
      enemy: (id) => CONTENT.get(EnemyType, id),
      walkable: () => true,
      watched: () => false,
      sourceLight: () => 0,
      spawn: () => ++count,
      despawn: () => {},
    });
    run(0);
    expect(count).toBe(2);
  });

  it('swarm: a pack closes in on a player from all round, not in a bunch from one side', () => {
    /** How wide an arc of bearings round the player a pack arrives over, radians. */
    const arrivalArc = (enemyId: string) => {
      const f = field({ x: 0, z: 0 });
      const pack = [-1.2, 0, 1.2, 2.4].map((dx) => f.sim.spawnEnemy(enemyId, { x: dx, z: -14 }));
      f.look(facing({ x: 0, z: 0 }, { x: 0, z: -14 }));
      // Each one's bearing from the player when it first comes within 1.8 m.
      const bearings = new Map<number, number>();
      f.run(20 * 12, () => {
        for (const eid of pack) {
          const p = f.pos(eid);
          if (!bearings.has(eid) && Math.hypot(p.x, p.z) <= 1.8) {
            bearings.set(eid, Math.atan2(p.z, p.x));
          }
        }
      });
      f.sim.dispose();
      expect(bearings.size).toBe(pack.length);
      // The arc they span: the whole circle less its widest empty gap.
      const sorted = [...bearings.values()].sort((a, b) => a - b);
      let widestGap = sorted[0]! + 2 * Math.PI - sorted[sorted.length - 1]!;
      for (let i = 1; i < sorted.length; i++) {
        widestGap = Math.max(widestGap, sorted[i]! - sorted[i - 1]!);
      }
      return 2 * Math.PI - widestGap;
    };
    const swarming = arrivalArc('enemy.rattler');
    const bunched = arrivalArc('enemy.test-lone-rattler');
    expect(bunched).toBeLessThan(Math.PI / 3); // all from the front
    expect(swarming).toBeGreaterThan((2 * Math.PI) / 3); // from more than a third of the way round
    expect(swarming).toBeGreaterThan(bunched * 3);
  });

  it('shrieks once on giving chase: it sets off the pack and nearby enemies, and frightens the players who hear it', () => {
    const f = field({ x: 0, z: 0 });
    // It faces the player (yaw π faces +Z), 10 m off.
    const seer = f.sim.spawnEnemy('enemy.rattler', { x: 0, z: -10 }, Math.PI);
    // These face away, too far to sense the player: only a call sets them off.
    const other = f.sim.spawnEnemy('enemy.rattler', { x: 0, z: -28 }, 0);
    const hollowed = f.sim.spawnEnemy('enemy.hollowed', { x: 14, z: -18 }, 0);
    const far = f.sim.spawnEnemy('enemy.rattler', { x: 0, z: -60 }, 0);
    const all = f.run(20 * 6);
    const shrieks = ofType(all, 'ENEMY_SHRIEKED');
    expect(shrieks).toHaveLength(1);
    const cry = shrieks[0]!;
    expect(cry.entityId).toBe(seer);
    expect(cry.targetId).toBe(f.sim.playerEntity('a'));
    expect(cry.dread).toBeCloseTo(RATTLER.ai.shriek!.dread);
    expect(cry.heardBy).toEqual([f.sim.playerEntity('a')]);
    expect(cry.alerted).toEqual(expect.arrayContaining([other, hollowed]));
    expect(cry.alerted).not.toContain(far);
    expect(f.sim.getAi(other)!.state).toMatch(/CHASE|ATTACK/);
    expect(f.sim.getAi(far)!.state).not.toMatch(/CHASE|ATTACK/);
    // Those it set off do not shriek in turn.
    expect(ofType(f.run(20 * 3), 'ENEMY_SHRIEKED')).toEqual([]);
  });

  it('is drawn by a noise lure from much further than a Hollowed', () => {
    const f = field(null);
    const rattler = f.sim.spawnEnemy('enemy.rattler', { x: -15, z: 0 });
    const hollowed = f.sim.spawnEnemy('enemy.hollowed', { x: 15, z: 0 });
    f.run(5);
    // A lure (no maker) 20 m from each, as loud as a 10 m noise.
    f.sim.emitNoise({ x: 0, y: 0, z: 20 }, 10);
    f.run(10);
    expect(f.sim.getAi(rattler)!.state).toBe('INVESTIGATE');
    expect(f.sim.getAi(hollowed)!.state).not.toBe('INVESTIGATE');
    f.run(20 * 10);
    // From 25 m off to the lure (it stops short to look round).
    expect(dist(f.pos(rattler), { x: 0, z: 20 })).toBeLessThan(8);
  });

  it('breaks twice as fast under a wide sweep, and takes a narrow blow as usual', () => {
    const blow = (enemyId: string, moveset: string) => {
      const f = field(null);
      const target = f.sim.spawnEnemy(enemyId, { x: 0, z: 0 });
      const foe = f.sim.spawnCombatant({
        faction: 'PLAYERS',
        position: { x: 0, y: 0, z: 1.0 },
        yaw: 0, // faces -Z: the Rattler
        healthMax: 10_000,
        stats: { DAMAGE: 6 },
        moveset,
      });
      for (let i = 0; i < 80; i++) {
        f.sim.setCombatantControl(foe, { buttons: i % 2 === 0 ? INPUT_BUTTON.ATTACK_LIGHT : 0 });
        const hit = ofType(f.run(1), 'ENTITY_DAMAGED').find((e) => e.entityId === target);
        if (hit) {
          f.sim.dispose();
          return hit.amount;
        }
      }
      f.sim.dispose();
      throw new Error('no blow landed');
    };
    // The two-hander's light swing is 90° wide: an area attack.
    const sweep = blow('enemy.rattler', 'moveset.heavy-two-handed');
    const sweepSturdy = blow('enemy.test-sturdy-rattler', 'moveset.heavy-two-handed');
    expect(sweep / sweepSturdy).toBeCloseTo(RATTLER.areaWeakness!.multiplier, 5);
    // Bare fists swing 30°: no more than usual.
    expect(blow('enemy.rattler', 'moveset.unarmed')).toBeCloseTo(
      blow('enemy.test-sturdy-rattler', 'moveset.unarmed'),
      5,
    );
  });

  it('tells clients which enemy each is, on spawn and whole on join', () => {
    const f = field(null);
    f.sim.events.drain();
    const r = f.sim.spawnEnemy('enemy.rattler', { x: 0, z: 0 });
    const h = f.sim.spawnEnemy('enemy.hollowed', { x: 5, z: 0 });
    expect(ofType(f.sim.events.drain(), 'ENEMIES')).toEqual([
      expect.objectContaining({ full: false, enemies: [{ entity: r, enemyId: 'enemy.rattler' }] }),
      expect.objectContaining({ full: false, enemies: [{ entity: h, enemyId: 'enemy.hollowed' }] }),
    ]);
    expect(f.sim.enemySync()).toMatchObject({
      type: 'ENEMIES',
      full: true,
      enemies: [
        { entity: r, enemyId: 'enemy.rattler' },
        { entity: h, enemyId: 'enemy.hollowed' },
      ],
    });
  });

  it('keeps out of firelight like every minion', () => {
    // A beam only makes it flinch aside (#486).
    expect(RATTLER.light).toEqual({
      kind: 'AVOID',
      threshold: 0.25,
      beams: { flinchMs: 500, againMs: 4000 },
    });
  });
});
