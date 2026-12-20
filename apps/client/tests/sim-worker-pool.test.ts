import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WorkerPort } from '../src/net/worker-transport';

const rapier = vi.hoisted(() => ({ next: null as Promise<unknown> | null }));
vi.mock('../src/physics/rapier-wasm', () => ({
  rapierModule: () => rapier.next ?? Promise.resolve({}),
}));

const { releaseSimWorker, setSimWorkerSpawner, takeSimWorker, warmSimWorker } =
  await import('../src/net/sim-worker-pool');

class StubWorker {
  posted: unknown[] = [];
  terminated = false;
  postMessage(message: unknown): void {
    this.posted.push(message);
  }
  addEventListener(): void {}
  removeEventListener(): void {}
  terminate(): void {
    this.terminated = true;
  }
}

function stubs(): StubWorker[] {
  const made: StubWorker[] = [];
  setSimWorkerSpawner(() => {
    const w = new StubWorker();
    made.push(w);
    return w as unknown as WorkerPort;
  });
  return made;
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => {
  rapier.next = null;
  setSimWorkerSpawner(null);
});

describe('sim worker pool (#161)', () => {
  it('sends a new worker the compiled Rapier module and reuses released workers', async () => {
    const made = stubs();
    const module = {};
    rapier.next = Promise.resolve(module);
    warmSimWorker();
    await settle();
    expect(made[0]!.posted).toEqual([{ type: 'INIT', rapier: module }]);
    const worker = takeSimWorker();
    expect(worker).toBe(made[0]);
    releaseSimWorker(worker);
    expect(takeSimWorker()).toBe(made[0]);
    expect(made).toHaveLength(1);
  });

  it('drops a pre-warmed worker whose Rapier load failed, so the next game starts a fresh one', async () => {
    const made = stubs();
    rapier.next = Promise.reject(new Error('offline'));
    warmSimWorker();
    await settle();
    expect(made[0]!.terminated).toBe(true);

    rapier.next = Promise.resolve({});
    const worker = takeSimWorker();
    expect(worker).not.toBe(made[0]);
    await settle();
    expect(made[1]!.posted).toEqual([{ type: 'INIT', rapier: {} }]);
  });

  it('tells a worker already taken that Rapier failed, so its game fails instead of hanging', async () => {
    const made = stubs();
    rapier.next = Promise.reject(new Error('offline'));
    const worker = takeSimWorker();
    await settle();
    expect(worker).toBe(made[0]);
    expect(made[0]!.posted).toEqual([{ type: 'INIT', error: 'Error: offline' }]);
  });
});
