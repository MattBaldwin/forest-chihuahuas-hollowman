import type { WorkerPort } from './worker-transport';

/**
 * Keeps one sim worker loaded ahead of time. The worker fetches and initializes the sim and
 * physics WASM when it is created, so a pre-warmed worker starts single player with no network
 * access. Workers are reused: a finished game hands its worker back for the next one.
 */
let idle: WorkerPort | null = null;

function spawn(): WorkerPort {
  const worker = new Worker(new URL('./worker/sim.worker.ts', import.meta.url), {
    type: 'module',
    name: 'fch-sim',
  });
  return worker as unknown as WorkerPort;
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
