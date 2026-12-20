import { createRequire } from 'node:module';
import { availableParallelism } from 'node:os';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import type { WorldData } from '@fch/worldgen';
import type { WorldOptions } from '../world';
import type { WorkerReply, WorkerRequest } from './messages';

/**
 * How long one world may take before its worker is presumed stuck and replaced. Generous: a
 * world takes about 0.7 s on a desktop and a few seconds on a loaded runner.
 */
export const WORLDGEN_TIMEOUT_MS = 60_000;

/**
 * Worker threads for worldgen: one less than the cores (the main thread ticks the rooms), at
 * least one, at most two. Two cover a burst of hosts; more would only compete with the ticks.
 */
export function defaultPoolSize(): number {
  return Math.max(1, Math.min(2, availableParallelism() - 1));
}

/**
 * Where the worker's code is. From source (`tsx`, Vitest) it is `worker.ts` next to this file and
 * needs tsx's loader; the production bundle (`scripts/bundle.ts`) emits it as
 * `worldgen-worker.js` next to `main.js`.
 */
function workerEntry(): { url: URL; execArgv?: string[] } {
  if (import.meta.url.endsWith('.ts')) {
    const tsx = pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href;
    return { url: new URL('./worker.ts', import.meta.url), execArgv: ['--import', tsx] };
  }
  return { url: new URL('./worldgen-worker.js', import.meta.url) };
}

interface Job {
  request: WorkerRequest;
  resolve: (world: WorldData) => void;
  reject: (error: Error) => void;
}

interface Slot {
  worker: Worker;
  job: Job | null;
  timer: ReturnType<typeof setTimeout> | null;
}

export interface WorldgenPoolOptions {
  size?: number;
  timeoutMs?: number;
}

/**
 * Generates room worlds on worker threads (#149), so creating a room never stalls the ticks of
 * the rooms already running on this process. Workers start on first use (or `warm()`), take one
 * job at a time, and are replaced if they crash or time out. Worldgen is deterministic, so a
 * world from a worker is exactly the world a client rebuilds from the same seed.
 */
export class WorldgenPool {
  /** Which thread built each world, by world object (tests). */
  readonly builtBy = new WeakMap<WorldData, number>();
  private readonly size: number;
  private readonly timeoutMs: number;
  private readonly slots: Slot[] = [];
  private readonly queue: Job[] = [];
  private nextId = 1;

  constructor(options: WorldgenPoolOptions = {}) {
    this.size = Math.max(1, options.size ?? defaultPoolSize());
    this.timeoutMs = options.timeoutMs ?? WORLDGEN_TIMEOUT_MS;
  }

  /** The world for `seed`, built on a worker thread. */
  generate(seed: string, options?: WorldOptions): Promise<WorldData> {
    return new Promise((resolve, reject) => {
      const request: WorkerRequest = { id: this.nextId++, seed, ...(options ? { options } : {}) };
      this.queue.push({ request, resolve, reject });
      this.dispatch();
    });
  }

  /** Start every worker now, so the first room does not wait for one to load. */
  warm(): void {
    while (this.slots.length < this.size) this.spawn();
  }

  /** Workers running now (tests). */
  get workers(): number {
    return this.slots.length;
  }

  /** Stop every worker; queued and running jobs fail. The pool starts new workers if used again. */
  async close(): Promise<void> {
    for (const job of this.queue.splice(0)) job.reject(new Error('worldgen pool closed'));
    await Promise.all(this.slots.map((slot) => slot.worker.terminate()));
  }

  private spawn(): Slot {
    const { url, execArgv } = workerEntry();
    const worker = new Worker(url, { name: 'fch-worldgen', ...(execArgv ? { execArgv } : {}) });
    const slot: Slot = { worker, job: null, timer: null };
    // An idle worker never keeps the process alive; a busy one does (see `dispatch`).
    worker.unref();
    worker.on('message', (reply: WorkerReply) => this.receive(slot, reply));
    worker.on('error', (error) => this.retire(slot, error));
    worker.on('exit', (code) => this.retire(slot, new Error(`worldgen worker exited (${code})`)));
    this.slots.push(slot);
    return slot;
  }

  private dispatch(): void {
    while (this.queue.length > 0) {
      const slot =
        this.slots.find((s) => s.job === null) ??
        (this.slots.length < this.size ? this.spawn() : null);
      if (!slot) return;
      const job = this.queue.shift()!;
      slot.job = job;
      slot.worker.ref();
      slot.timer = setTimeout(() => {
        this.retire(slot, new Error(`worldgen worker: no world in ${this.timeoutMs} ms`));
      }, this.timeoutMs);
      slot.worker.postMessage(job.request);
    }
  }

  private receive(slot: Slot, reply: WorkerReply): void {
    if (reply.type === 'READY') return;
    const job = slot.job;
    if (!job || job.request.id !== reply.id) return;
    this.finish(slot);
    if (reply.type === 'WORLD') {
      this.builtBy.set(reply.world, reply.threadId);
      job.resolve(reply.world);
    } else {
      job.reject(new Error(`worldgen worker: ${reply.message}`));
    }
    this.dispatch();
  }

  private finish(slot: Slot): void {
    if (slot.timer) clearTimeout(slot.timer);
    slot.timer = null;
    slot.job = null;
    slot.worker.unref();
  }

  /** A worker crashed, exited or timed out: fail its job, drop it, and serve the queue anew. */
  private retire(slot: Slot, error: Error): void {
    const index = this.slots.indexOf(slot);
    if (index < 0) return;
    this.slots.splice(index, 1);
    const job = slot.job;
    this.finish(slot);
    void slot.worker.terminate();
    job?.reject(error);
    this.dispatch();
  }
}

/** The process's worldgen workers. */
export const worldgenPool = new WorldgenPool();

/** `GameRoom`'s world source: the room's world built on a worldgen worker. */
export function roomWorldOffThread(seed: string): Promise<WorldData> {
  return worldgenPool.generate(seed);
}
