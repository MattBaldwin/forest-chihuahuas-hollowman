import { EnemyType, loadGameContent } from '@fch/content';
import { INPUT_BUTTON } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { FLAT_GROUND, type StaticPrimitive } from '../src/physics/static-world';
import { createSim } from '../src/sim';

/*
 * One that flees with a wall at its back (#393: out at the wood's closed edge a Snot Meat stood in
 * FLEE for minutes, 10 m from the player, its refuge behind the edge and no way to it). It runs
 * round what is in the way; boxed in, it stops fleeing instead of standing still.
 */

const CONTENT = loadGameContent().register([
  EnemyType.define({
    id: 'enemy.test-coward',
    name: 'Coward',
    healthMax: 30,
    ai: { fleeBelowHealth: 0.95 },
    model: 'models/test',
    xpTier: 1,
  }),
]);

/**
 * The longest it may stand still in FLEE, ticks (3 s): each way is checked after a second, and
 * pinned in a corner the first three (straight away and either side) run into the same wall.
 */
const STANDS_AT_MOST = 60;

const wall = (x: number, z: number, hx: number, hz: number): StaticPrimitive => ({
  shape: { type: 'BOX', halfExtents: { x: hx, y: 1.5, z: hz } },
  position: { x, y: 1.5, z },
});

/** The player punches a coward 1.3 m in front of them until it flees, then stands and watches. */
function flight(seed: string, walls: (p: { x: number; z: number }) => StaticPrimitive[]) {
  const probe = createSim({
    seed,
    mode: 'MULTIPLAYER',
    content: CONTENT,
    staticWorld: FLAT_GROUND,
  });
  probe.addPlayer('p', { displayName: 'P' });
  const start = probe.getPlayerMotion('p')!;
  probe.dispose();
  const p = { x: start.x, z: start.z };
  const sim = createSim({
    seed,
    mode: 'MULTIPLAYER',
    content: CONTENT,
    staticWorld: { ...FLAT_GROUND, primitives: walls(p) },
  });
  sim.addPlayer('p', { displayName: 'P' });
  sim.handleIntent('p', { type: 'TOGGLE_FLASHLIGHT', on: false });
  let seq = 0;
  const step = (buttons = 0) => {
    sim.applyInput('p', {
      seq: ++seq,
      tick: sim.tick + 1,
      moveX: 0,
      moveY: 0,
      // Facing -Z, at the coward.
      yaw: 0,
      pitch: 0,
      buttons,
    });
    sim.tickOnce();
  };
  const me = () => sim.getPlayerMotion('p')!;
  const eid = sim.spawnEnemy('enemy.test-coward', { x: p.x, z: p.z - 1.3 }, Math.PI);
  const pos = () => sim.snapshot().entities[eid]!.transform!;
  for (let i = 0; i < 40 && sim.getCombatant(eid)!.health >= 30; i++) {
    step(INPUT_BUTTON.ATTACK_LIGHT);
    for (let k = 0; k < 5; k++) step();
  }
  expect(sim.getCombatant(eid)!.health).toBeLessThan(30);
  for (let k = 0; k < 5; k++) step();
  expect(sim.getAi(eid)!.state).toBe('FLEE');
  // Then: the longest it stands still while fleeing, and how far it gets, over 20 s.
  let [stood, longest, far] = [0, 0, 0];
  let was = pos();
  let left = Infinity;
  for (let i = 0; i < 400; i++) {
    step();
    const now = pos();
    const state = sim.getAi(eid)!.state;
    if (state !== 'FLEE') left = Math.min(left, i);
    stood = state === 'FLEE' && Math.hypot(now.x - was.x, now.z - was.z) < 0.02 ? stood + 1 : 0;
    longest = Math.max(longest, stood);
    const m = me();
    far = Math.max(far, Math.hypot(now.x - m.x, now.z - m.z));
    was = now;
  }
  return { longest, far, left };
}

describe('fleeing with a wall at its back', () => {
  it.each(['a', 'b', 'c'])('runs round the wall and gets clear: %s', (seed) => {
    // A long wall 3 m behind it, across the way it would run.
    const r = flight(seed, (p) => [wall(p.x, p.z - 4.3, 12, 0.2)]);
    // Never stands in FLEE for more than a few seconds (it did for minutes).
    expect(r.longest).toBeLessThanOrEqual(STANDS_AT_MOST);
    expect(r.far).toBeGreaterThan(8);
  });

  it.each(['a', 'b', 'c'])('boxed in, it stops fleeing instead of standing: %s', (seed) => {
    // Walls all round it, the player inside too, nowhere to go.
    const r = flight(seed, (p) => [
      wall(p.x, p.z - 4.3, 3, 0.2),
      wall(p.x, p.z + 1.7, 3, 0.2),
      wall(p.x - 3, p.z - 1.3, 0.2, 3),
      wall(p.x + 3, p.z - 1.3, 0.2, 3),
    ]);
    expect(r.longest).toBeLessThanOrEqual(STANDS_AT_MOST);
    // It tries each way round (seven, a second or two each) and then stops fleeing: within 15 s.
    expect(r.left).toBeLessThan(300);
  });
});
