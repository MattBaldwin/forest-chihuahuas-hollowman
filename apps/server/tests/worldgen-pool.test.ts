import { threadId } from 'node:worker_threads';
import { sceneryFingerprint, worldFingerprint } from '@fch/worldgen';
import { afterAll, describe, expect, it } from 'vitest';
import { roomWorld, type WorldOptions } from '../src/world';
import { WorldgenPool, defaultPoolSize } from '../src/worldgen/pool';
import { transferablesOf } from '../src/worldgen/messages';
import { runInSlices } from '../src/worldgen/slices';

// Cheap worlds (#186): the pool's job is moving worldgen off this thread, not worldgen itself.
const CHEAP: WorldOptions = { vegetation: false, cellSize: 32 };

describe('WorldgenPool (#149)', () => {
  const pool = new WorldgenPool({ size: 1 });
  afterAll(() => pool.close());

  it('builds on a worker thread exactly the world this thread builds from the seed', async () => {
    const world = await pool.generate('pool-seed', CHEAP);
    const here = roomWorld('pool-seed', CHEAP);
    expect(pool.builtBy.get(world)).not.toBe(threadId);
    expect(pool.builtBy.get(world)).toBeGreaterThan(0);
    expect(worldFingerprint(world)).toBe(worldFingerprint(here));
    expect(sceneryFingerprint(world)).toBe(sceneryFingerprint(here));
    expect(world.heightmap.heights).toBeInstanceOf(Float32Array);
  }, 30_000);

  it('queues requests beyond its workers and answers each with its own seed', async () => {
    const worlds = await Promise.all(['q1', 'q2', 'q3'].map((s) => pool.generate(s, CHEAP)));
    expect(worlds.map((w) => w.seed)).toEqual(['q1', 'q2', 'q3']);
    expect(pool.workers).toBe(1);
  }, 30_000);

  it('replaces a worker that runs out of time, and fails only that job', async () => {
    const impatient = new WorldgenPool({ size: 1, timeoutMs: 1 });
    try {
      await expect(impatient.generate('slow', CHEAP)).rejects.toThrow(/no world in 1 ms/);
      expect(impatient.workers).toBe(0);
    } finally {
      await impatient.close();
    }
  }, 30_000);

  it('sizes itself to leave a core for the ticks', () => {
    expect(defaultPoolSize()).toBeGreaterThanOrEqual(1);
    expect(defaultPoolSize()).toBeLessThanOrEqual(2);
  });

  it('transfers each typed-array buffer once', () => {
    const shared = new ArrayBuffer(16);
    const value = {
      a: new Float32Array(shared, 0, 2),
      b: [new Float32Array(shared, 8, 2), { c: new Uint8Array(4) }],
      d: 1,
    };
    const list = transferablesOf(value);
    expect(list).toHaveLength(2);
    expect(list).toContain(shared);
  });
});

describe('runInSlices (#149)', () => {
  function* counter(n: number): Generator<void, string, undefined> {
    for (let i = 0; i < n; i++) yield;
    return `done ${n}`;
  }

  it('runs every step and returns the result', async () => {
    await expect(runInSlices(counter(1000))).resolves.toBe('done 1000');
  });

  it('lets other callbacks run between slices', async () => {
    let ran = 0;
    const interleaved: number[] = [];
    const other = setInterval(() => ran++, 0);
    function* busy(): Generator<void, void, undefined> {
      for (let i = 0; i < 20; i++) {
        const until = performance.now() + 2;
        while (performance.now() < until); // 2 ms of work per step
        interleaved.push(ran);
        yield;
      }
    }
    try {
      await runInSlices(busy(), 1); // a 1 ms slice: yield after every step
    } finally {
      clearInterval(other);
    }
    // The interval ran while the steps were still going, not only after them.
    expect(interleaved[interleaved.length - 1]).toBeGreaterThan(0);
  });
});
