import { rapierModule } from '../physics/rapier-wasm';
import type { WorkerPort } from './worker-transport';

/**
 * Keeps one sim worker loaded ahead of time. A new worker loads the sim's code and is sent the
 * page's compiled Rapier module (one download and one compile per page, #161), so a pre-warmed
 * worker starts single player with no network access. Workers are reused: a finished game hands
 * its worker back for the next one.
 */
let idle: WorkerPort | null = null;

function spawn(): WorkerPort {
  const worker = new Worker(new URL('./worker/sim.worker.ts', import.meta.url), {
    type: 'module',
    name: 'fch-sim',
  }) as unknown as WorkerPort;
  rapierModule().then(
    (rapier) => worker.postMessage({ type: 'INIT', rapier }),
    (error: unknown) => worker.postMessage({ type: 'INIT', error: String(error) }),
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

/** Return a worker whose game has ended; it is kept for the next game. */
export function releaseSimWorker(worker: WorkerPort): void {
  if (idle) worker.terminate();
  else idle = worker;
}
