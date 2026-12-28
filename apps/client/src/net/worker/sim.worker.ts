/// <reference lib="webworker" />
/**
 * The single-player sim worker. It initializes the sim and physics as soon as the page sends it
 * the compiled Rapier module (INIT), so a pre-warmed worker can start a game offline, and then
 * hosts one game at a time. It generates each game's world from the seed itself (the same world
 * the page's world worker builds for drawing), so no world data crosses `postMessage` (#161).
 * The same worker is reused for the next game.
 */
import * as simModule from '@fch/sim';
import { worldForSeed } from '../../world';
import { LocalGameHost } from '../local-host';
import { transferables, type FromWorker, type ToWorker } from './messages';
import { HeldOutbox } from './outbox';

declare const self: DedicatedWorkerGlobalScope;

const postNow = (message: FromWorker) => self.postMessage(message, transferables(message));
/** Game traffic waits while the page is silent, then goes as one batch (#406). */
const outbox = new HeldOutbox(postNow, () => performance.now());
const post = (message: FromWorker) =>
  message.type === 'READY' || message.type === 'FATAL' ? postNow(message) : outbox.send(message);
let host: LocalGameHost | null = null;
let gameId = -1;

let init: (message: Extract<ToWorker, { type: 'INIT' }>) => void = () => undefined;
const ready = new Promise<WebAssembly.Module>((resolve, reject) => {
  init = (message) =>
    'rapier' in message ? resolve(message.rapier) : reject(new Error(message.error));
})
  .then((rapier) => simModule.initSim({ wasm: rapier }))
  .then(() => post({ type: 'READY' }));
// A START before INIT waits on `ready`; a failed INIT fails it (reported as FATAL).
ready.catch(() => undefined);

self.onmessage = (event: MessageEvent<ToWorker>) => {
  const message = event.data;
  if (message.type === 'INIT') {
    init(message);
    return;
  }
  if (message.type === 'START') {
    host?.stop();
    outbox.reset();
    const id = message.gameId;
    gameId = id;
    const options = message.options;
    const game = new LocalGameHost(
      // The world comes from the seed, generated here when the game starts.
      { ...options, world: options.world ?? (() => worldForSeed(options.seed, options.stamp)) },
      (m) => post({ type: 'SERVER', gameId: id, message: m }),
      undefined,
      (timings) => post({ type: 'PERF', gameId: id, timings }),
    );
    host = game;
    ready
      .then(() => game.start(simModule))
      .catch((error: unknown) => post({ type: 'FATAL', gameId: id, message: String(error) }));
    return;
  }
  if (message.gameId !== gameId) return;
  if (message.type === 'STOP') {
    host?.stop();
    host = null;
  } else if (message.type === 'PROFILE') {
    host?.setProfiling(message.on);
  } else if (message.type === 'PAUSE') {
    host?.setPaused(message.paused);
  } else if (message.type === 'ALIVE') {
    host?.alive();
    outbox.alive();
  } else {
    host?.receive(message.message);
  }
};
