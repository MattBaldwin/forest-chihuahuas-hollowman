import { EnemyType, loadGameContent, type ContentRegistry } from '@fch/content';
import { INPUT_BUTTON, type InputCommand } from '@fch/protocol';
import { describe, expect, it, vi } from 'vitest';
import { FLAT_GROUND, type StaticPrimitive } from '../src/physics/static-world';
import { createSim, type Sim } from '../src/sim';
import { REST } from '../src/systems/character-motor';

/*
 * Bodies at rest (#381): the character motor skips an enemy that stands on the ground wanting no
 * move, and wakes it the tick anything could move it.
 */

function content(): ContentRegistry {
  return loadGameContent().register([
    EnemyType.define({
      id: 'enemy.test-rester',
      name: 'Rester',
      healthMax: 60,
      model: 'models/test',
      xpTier: 1,
      ai: { patrolRadius: 0 }, // stands at its post until it notices someone
    }),
    EnemyType.define({
      id: 'enemy.test-walker',
      name: 'Walker',
      healthMax: 60,
      model: 'models/test',
      xpTier: 1,
    }),
  ]);
}
const CONTENT = content();
const ENEMY = 'enemy.test-rester';

function arena(o: { primitives?: StaticPrimitive[]; seed?: string; rest?: boolean } = {}) {
  const sim = createSim({
    seed: o.seed ?? 'rest',
    mode: 'MULTIPLAYER',
    content: CONTENT,
    staticWorld: { ...FLAT_GROUND, primitives: o.primitives ?? [] },
  });
  sim.physics.restBodies = o.rest ?? true;
  sim.addPlayer('p', { displayName: 'P' });
  let seq = 0;
  const step = (extra: Partial<InputCommand> = {}) => {
    sim.applyInput('p', {
      seq: ++seq,
      tick: sim.tick + 1,
      moveX: 0,
      moveY: 0,
      yaw: 0,
      pitch: 0,
      buttons: 0,
      ...extra,
    });
    sim.tickOnce();
  };
  const run = (ticks: number, extra: Partial<InputCommand> = {}) => {
    for (let i = 0; i < ticks; i++) step(extra);
  };
  const at = (eid: number) => {
    const t = sim.snapshot().entities[eid]!.transform!;
    return { x: t.x, y: t.y, z: t.z };
  };
  run(5);
  return { sim, step, run, at };
}

/** Counts the motor's controller moves per entity. */
function countMoves(sim: Sim) {
  const moves = new Map<number, number>();
  const real = sim.physics.moveCharacter.bind(sim.physics);
  vi.spyOn(sim.physics, 'moveCharacter').mockImplementation((eid, delta, grounded) => {
    moves.set(eid, (moves.get(eid) ?? 0) + 1);
    return real(eid, delta, grounded);
  });
  return moves;
}

/** Far behind the player (who spawns near the origin, facing +z), out of sight and earshot. */
const FAR = { x: 60, z: -60 };

describe('bodies at rest (#381)', () => {
  it('skips an enemy standing still, but moves it every recheck', () => {
    const { sim, run } = arena();
    const eid = sim.spawnEnemy(ENEMY, FAR);
    run(40); // lands and settles
    const moves = countMoves(sim);
    run(100);
    expect(['IDLE', 'PATROL']).toContain(sim.getAi(eid)!.state);
    expect(moves.get(eid)).toBe(100 / REST.recheckTicks);
  });

  it('never skips a player, even standing still', () => {
    const { sim, run } = arena();
    const moves = countMoves(sim);
    run(50);
    const player = [...moves.keys()].filter((e) => sim.getAi(e) === undefined);
    expect(player).toHaveLength(1);
    expect(moves.get(player[0]!)).toBe(50);
  });

  it('falls the tick the ground under it is taken away', () => {
    const ledge: StaticPrimitive = {
      shape: { type: 'BOX', halfExtents: { x: 2, y: 0.5, z: 2 } },
      position: { x: FAR.x, y: 2.5, z: FAR.z },
    };
    const { sim, run, step, at } = arena();
    const box = sim.physics.addPrimitive(ledge);
    sim.physics.step(); // the new collider into the query structures
    const eid = sim.spawnEnemy(ENEMY, { ...FAR, y: 3 });
    run(40);
    const top = at(eid).y;
    expect(top).toBeCloseTo(3, 1);
    const moves = countMoves(sim);
    run(3);
    const before = moves.get(eid) ?? 0;
    sim.physics.removeStatic(box);
    // Not on its recheck tick: woken by the change itself.
    while ((sim.tick + 1 + eid) % REST.recheckTicks === 0) step();
    const n = moves.get(eid) ?? 0;
    step();
    expect(moves.get(eid)).toBe(n + 1);
    expect(before).toBeLessThan(3);
    run(30);
    expect(at(eid).y).toBeLessThan(top - 2);
  });

  it('wakes for a player standing close, and only then', () => {
    const { sim, run, at } = arena();
    const me = at(sim.playerEntity('p')!);
    // Behind them (they face +z), still: it neither sees nor hears them.
    const close = sim.spawnEnemy(ENEMY, { x: me.x, z: me.z - 1.2 });
    const off = sim.spawnEnemy(ENEMY, { x: me.x + 2.5, z: me.z - 2.5 });
    run(40);
    const moves = countMoves(sim);
    run(50);
    expect(sim.getAi(close)!.state).not.toBe('CHASE');
    expect(moves.get(close)).toBe(50);
    expect(moves.get(off)).toBe(50 / REST.recheckTicks);
  });

  it('a resting group on a slope neither creeps nor sinks over 60 s', () => {
    const angle = (20 * Math.PI) / 180;
    const slope: StaticPrimitive = {
      shape: { type: 'BOX', halfExtents: { x: 8, y: 0.5, z: 8 } },
      position: { x: FAR.x, y: 3, z: FAR.z },
      rotation: { x: Math.sin(angle / 2), y: 0, z: 0, w: Math.cos(angle / 2) },
    };
    const { sim, run, at } = arena({ primitives: [slope] });
    const group = [-3, -1.5, 0, 1.5, 3].map((dx, i) =>
      sim.spawnEnemy(ENEMY, { x: FAR.x + dx, y: 8, z: FAR.z + (i % 2) * 2 - 1 }),
    );
    run(60); // land and settle
    const settled = group.map(at);
    run(60 * 20);
    group.forEach((eid, i) => {
      const now = at(eid);
      const was = settled[i]!;
      expect(Math.hypot(now.x - was.x, now.y - was.y, now.z - was.z)).toBeLessThan(1e-3);
    });
  });

  it('the same seed gives the same state twice', () => {
    const play = () => {
      const { sim, run } = arena({ seed: 'twice' });
      const ids = [
        sim.spawnEnemy(ENEMY, { x: 12, z: 10 }),
        sim.spawnEnemy(ENEMY, FAR),
        sim.spawnEnemy(ENEMY, { x: -20, z: 4 }),
      ];
      for (let i = 0; i < 300; i++) {
        run(1, {
          moveY: i % 80 < 40 ? 1 : 0,
          moveX: i % 50 < 10 ? 1 : 0,
          buttons: i % 30 < 10 ? INPUT_BUTTON.SPRINT : 0,
        });
      }
      return JSON.stringify(ids.map((e) => [sim.getAi(e)?.state, sim.snapshot().entities[e]]));
    };
    expect(play()).toBe(play());
  });

  it('plays a fight exactly as without the skip', () => {
    const play = (rest: boolean) => {
      const { sim, run, at } = arena({ seed: 'same-fight', rest });
      const ids = [
        sim.spawnEnemy(ENEMY, { x: 12, z: 10 }),
        sim.spawnEnemy(ENEMY, FAR),
        sim.spawnEnemy('enemy.test-walker', { x: -6, z: 14 }),
        sim.spawnEnemy('enemy.test-walker', { x: 40, z: 40 }),
      ];
      const trace: { x: number; y: number; z: number }[][] = [];
      for (let i = 0; i < 400; i++) {
        run(1, {
          moveY: i % 120 < 50 ? 1 : 0,
          moveX: i % 70 < 15 ? -1 : 0,
          buttons: i % 30 < 10 ? INPUT_BUTTON.SPRINT : 0,
        });
        trace.push(ids.map(at));
      }
      return trace;
    };
    const a = play(true);
    const b = play(false);
    let worst = 0;
    a.forEach((tick, i) =>
      tick.forEach((p, j) => {
        const q = b[i]![j]!;
        worst = Math.max(worst, Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z));
      }),
    );
    expect(worst).toBe(0);
  });
});
