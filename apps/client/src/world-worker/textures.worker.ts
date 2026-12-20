/// <reference lib="webworker" />
/**
 * The texture worker (#161): generates the forest's procedural texture pixels off the main
 * thread, alongside the world worker (they do not depend on the world), and transfers them.
 * Nothing is kept between requests.
 */
import { generateTexturePixels } from '../scenes/flora/texture-pixels';
import type { FromWorldWorker, ToTextureWorker } from './messages';
import { pack } from './transfer';

declare const self: DedicatedWorkerGlobalScope;

self.onmessage = (event: MessageEvent<ToTextureWorker>) => {
  const { id } = event.data;
  let message: FromWorldWorker;
  try {
    const textures = pack(generateTexturePixels());
    message = { type: 'TEXTURES', id, textures };
    self.postMessage(message, [textures]);
  } catch (error) {
    message = { type: 'FAILED', id, message: String(error) };
    self.postMessage(message);
  }
};
