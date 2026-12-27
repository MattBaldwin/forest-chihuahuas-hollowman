/// <reference lib="webworker" />
/**
 * The world worker (#161): builds the client's world from a seed (worldgen and the terrain's mesh
 * data) off the main thread and hands it over by transfer, so the main thread never runs worldgen
 * and no world data is structured-cloned. It keeps nothing between builds: everything it makes
 * is transferred away.
 */
import { buildClientWorld } from './build';
import type { FromWorldWorker, ToWorldWorker } from './messages';
import { pack } from './transfer';

declare const self: DedicatedWorkerGlobalScope;

self.onmessage = (event: MessageEvent<ToWorldWorker>) => {
  const { id, seed, stamp } = event.data;
  let message: FromWorldWorker;
  try {
    const world = pack(buildClientWorld(seed, stamp));
    message = { type: 'BUILT', id, world };
    self.postMessage(message, [world]);
  } catch (error) {
    message = { type: 'FAILED', id, message: String(error) };
    self.postMessage(message);
  }
};
