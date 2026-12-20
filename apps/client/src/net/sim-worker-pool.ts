import { rapierModule } from '../physics/rapier-wasm';
import type { WorkerPort } from './worker-transport';

/**
 * Keeps one sim worker loaded ahead of time. A new worker loads the sim's code and is sent the
 * page's compiled Rapier module (one download and one compile per page, #161), so a pre-warmed
 * worker starts single player with no network access. Workers are reused: a finished game hands
 * its worker back for the next one.
 */
let idle: WorkerPort | null = null;

/** Starts a sim worker. Swappable for tests. */
type SpawnWorker = () => WorkerPort;
const spawnModuleWorker: SpawnWorker = () =>
  new Worker(new URL('./worker/sim.worker.ts', import.meta.url), {
    type: 'module',
    name: 'fch-sim',
  }) as unknown as WorkerPort;
let spawnWorker = spawnModuleWorker;

/** Tests: replace how workers are started (null restores the default) and forget the idle one. */
export function setSimWorkerSpawner(spawn: SpawnWorker | null): void {
  spawnWorker = spawn ?? spawnModuleWorker;
  idle = null;
}

function spawn(): WorkerPort {
  const worker = spawnWorker();
  rapierModule().then(
    (rapier) => worker.postMessage({ type: 'INIT', rapier }),
    (error: unknown) => {
      // A worker without physics can never host a game. If it is still waiting in the pool, drop
      // it, so the next game starts a new worker and the Rapier download is tried again. One
      // already taken gets the error and fails its game (FATAL), and its transport terminates it.
      if (idle === worker) {
        idle = null;
        worker.terminate();
      } else {
        worker.postMessage({ type: 'INIT', error: String(error) });
      }
    },
  );
  return worker;
}

/** Load a sim worker in the background (idempotent). */
export function warmSimWorker(): void {
  idle ??= spawn();
}

/** Take the idle worker, or start a new one. */
export function takeSimWorker(): WorkerPort {
  const worker = idle ?? spawn();
  idle = null;
  return worker;
}

/**
 * Return a worker whose game has ended; it is kept for the next game. A worker whose sim failed
 * is terminated by its transport instead and never comes back here.
 */
export function releaseSimWorker(worker: WorkerPort): void {
  if (idle) worker.terminate();
  else idle = worker;
}
