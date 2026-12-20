import { loadGameContent, worldContent } from '@fch/content';
import { INPUT_BUTTON, emptyInput } from '@fch/protocol';
import { generateWorld, type WorldData } from '@fch/worldgen';
import { beforeAll, describe, expect, it } from 'vitest';
import { TickProfiler, quantile, type SimProfiler } from '../src/profiling';
import { createSim, initSim } from '../src/sim';
import { defineSystem } from '../src/systems/types';

beforeAll(() => initSim());

/** A clock that advances 1 ms every time it is read, so timings are exact. */
function steppingClock(): () => number {
  let t = 0;
  return () => t++;
}

function drive(profiler?: SimProfiler) {
  const sim = createSim({
    seed: 'profiling',
    mode: 'SINGLE_PLAYER',
    ...(profiler ? { profiler } : {}),
  });
  sim.addPlayer('a', { displayName: 'A' });
  sim.addPlayer('b', { displayName: 'B' });
  for (let i = 1; i <= 30; i++) {
    sim.applyInput('a', { ...emptyInput(i, i), moveY: 1, yaw: 0.3 });
    sim.applyInput('b', { ...emptyInput(i, i), moveX: -1 });
    sim.tickOnce();
  }
  const snapshot = sim.snapshot();
  const names = sim.systemNames;
  sim.dispose();
  return { snapshot, names };
}

describe('sim timing hook', () => {
  it('reports every system, in run order, without changing the simulation', () => {
    const records: string[] = [];
    const ticks: number[] = [];
    const now = steppingClock();
    const profiled = drive({
      now,
      system: (name) => records.push(name),
      tick: (ms) => ticks.push(ms),
    });
    const plain = drive();
    // Same order, same state: the profiler only observes.
    expect(profiled.names).toEqual(plain.names);
    expect(profiled.snapshot).toEqual(plain.snapshot);
    expect(records.slice(0, plain.names.length)).toEqual(plain.names);
    expect(records).toHaveLength(plain.names.length * 30);
    // One clock read per system plus one at the start: each system took exactly 1 "ms".
    expect(ticks).toHaveLength(30);
    expect(ticks.every((t) => t === plain.names.length)).toBe(true);
  });

  // The shipped zones (trees, rocks, POIs, landmarks) put the physics-heavy systems to work.
  // Generated once, in a hook, so the test's own time limit covers only the ticks (#186).
  let world: WorldData;
  beforeAll(() => {
    world = generateWorld({ seed: 'profiling-world', ...worldContent(loadGameContent()) });
  });

  it('leaves a generated world with several players unchanged over 200 ticks', () => {
    const PLAYERS = 6;
    const TICKS = 220;
    const run = (profiler?: TickProfiler) => {
      const sim = createSim({
        seed: 'profiling-world',
        mode: 'MULTIPLAYER',
        world,
        ...(profiler ? { profiler } : {}),
      });
      const ids = Array.from({ length: PLAYERS }, (_, i) => `p${i}`);
      for (const id of ids) sim.addPlayer(id, { displayName: id });
      const hashes: string[] = [];
      for (let t = 1; t <= TICKS; t++) {
        ids.forEach((id, i) => {
          // Each player wanders differently: walking, strafing, sprinting, turning, jumping.
          const phase = Math.floor(t / 40) + i;
          sim.applyInput(id, {
            ...emptyInput(t, t),
            moveY: phase % 3 === 0 ? 0 : 1,
            moveX: phase % 2 === 0 ? 0.5 : -0.5,
            yaw: (t * 0.02 + i) % (Math.PI * 2),
            buttons:
              (phase % 4 === 1 ? INPUT_BUTTON.SPRINT : 0) |
              (t % 50 === i ? INPUT_BUTTON.JUMP : 0) |
              (phase % 5 === 2 ? INPUT_BUTTON.FLASHLIGHT : 0),
          });
        });
        sim.tickOnce();
        if (t % 20 === 0) hashes.push(JSON.stringify(sim.snapshot()));
      }
      const snapshot = sim.snapshot();
      sim.dispose();
      return { snapshot, hashes };
    };
    const profiler = new TickProfiler(steppingClock(), 1000);
    const profiled = run(profiler);
    const plain = run();
    expect(profiler.recorded).toBe(TICKS);
    expect(profiled.hashes).toEqual(plain.hashes);
    expect(profiled.snapshot).toEqual(plain.snapshot);
    expect(Object.values(plain.snapshot.entities).filter((e) => e.kind === 'PLAYER')).toHaveLength(
      PLAYERS,
    );
  }, 120_000);

  it('runs a plain loop with no clock reads while the profiler is disabled', () => {
    let reads = 0;
    const profiler = new TickProfiler(() => reads++, 10);
    profiler.enabled = false;
    const sim = createSim({ seed: 'off', mode: 'SINGLE_PLAYER', profiler });
    sim.addPlayer('a', { displayName: 'A' });
    for (let i = 0; i < 5; i++) sim.tickOnce();
    expect(reads).toBe(0);
    expect(profiler.recorded).toBe(0);
    profiler.enabled = true;
    sim.tickOnce();
    expect(profiler.recorded).toBe(1);
    sim.dispose();
  });

  it('runs a test system list through the profiler too', () => {
    const order: string[] = [];
    const sys = (name: string, n: number) =>
      defineSystem({ name, stage: 'GAMEPLAY', order: n, setup: () => () => order.push(name) });
    const seen: string[] = [];
    const sim = createSim({
      seed: 's',
      mode: 'SINGLE_PLAYER',
      systems: [sys('second', 2), sys('first', 1)],
      profiler: { now: steppingClock(), system: (n) => seen.push(n), tick: () => undefined },
    });
    sim.tickOnce();
    expect(order).toEqual(['first', 'second']);
    expect(seen).toEqual(['first', 'second']);
    sim.dispose();
  });
});

describe('TickProfiler', () => {
  it('summarises a rolling window of ticks and per-system means', () => {
    const p = new TickProfiler(() => 0, 4);
    for (const ms of [1, 2, 3, 4, 10]) {
      p.system('move', ms / 2);
      p.tick(ms);
    }
    const s = p.summary();
    // The window keeps the last 4 ticks: 2, 3, 4, 10.
    expect(s.ticks).toBe(4);
    expect(s.mean).toBeCloseTo(4.75);
    expect(s.max).toBe(10);
    expect(s.p95).toBe(10);
    expect(s.systems).toEqual([{ name: 'move', mean: 2, max: 5 }]);
    p.reset();
    expect(p.summary()).toMatchObject({ ticks: 0, mean: 0, systems: [] });
  });

  it('quantile uses nearest rank', () => {
    expect(quantile([], 0.5)).toBe(0);
    expect(quantile([5, 1, 3, 2, 4], 0.5)).toBe(3);
    expect(quantile([5, 1, 3, 2, 4], 0.99)).toBe(5);
    expect(quantile([5, 1, 3, 2, 4], 0)).toBe(1);
  });
});
