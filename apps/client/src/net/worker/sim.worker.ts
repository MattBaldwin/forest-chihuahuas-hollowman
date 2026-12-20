/// <reference lib="webworker" />
/**
 * The single-player sim worker. It loads the sim and physics WASM as soon as it starts (so a
 * pre-warmed worker can start a game offline) and then hosts one game at a time. The same
 * worker is reused for the next game.
 */
import * as simModule from '@fch/sim';
import { LocalGameHost } from '../local-host';
import { transferables, type FromWorker, type ToWorker } from './messages';

declare const self: DedicatedWorkerGlobalScope;

const post = (message: FromWorker) => self.postMessage(message, transferables(message));
let host: LocalGameHost | null = null;
let gameId = -1;

const ready = simModule.initSim().then(() => post({ type: 'READY' }));

self.onmessage = (event: MessageEvent<ToWorker>) => {
  const message = event.data;
  if (message.type === 'START') {
    host?.stop();
    const id = message.gameId;
    gameId = id;
    const game = new LocalGameHost(
      message.options,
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
  } else {
    host?.receive(message.message);
  }
};
