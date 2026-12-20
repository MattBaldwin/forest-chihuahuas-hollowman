import { emptyInput } from '@fch/protocol';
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
