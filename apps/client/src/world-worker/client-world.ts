import type { WorldStamp } from '@fch/worldgen';
import type { TexturePixels } from '../scenes/flora/texture-pixels';
import type { ClientWorld } from './build';
import type { FromWorldWorker, ToTextureWorker, ToWorldWorker } from './messages';
import { unpack } from './transfer';

export type { ClientWorld };

/** A loaded world plus the texture pixels to hand to `provideTexturePixels`. */
export interface LoadedWorld extends ClientWorld {
  textures: TexturePixels;
}

/** The part of a `Worker` the loader uses (a fake in tests). */
export interface WorkerPort<In> {
  postMessage(message: In): void;
  addEventListener(type: 'message', listener: (event: MessageEvent<FromWorldWorker>) => void): void;
  addEventListener(type: 'error', listener: (event: ErrorEvent) => void): void;
  removeEventListener(
    type: 'message',
    listener: (event: MessageEvent<FromWorldWorker>) => void,
  ): void;
  removeEventListener(type: 'error', listener: (event: ErrorEvent) => void): void;
  terminate(): void;
}

export interface WorldWorkers {
  world: WorkerPort<ToWorldWorker>;
  textures: WorkerPort<ToTextureWorker>;
}

let workers: WorldWorkers | null = null;
let nextId = 1;

/**
 * How long a load waits for the workers before giving up (the game then shows its normal
 * load-error message). Generous: both builds take about a second on a desktop, and a slow phone
 * that is still loading the worker code needs more.
 */
export const WORLD_WORKER_TIMEOUT_MS = 60_000;

function spawn(): WorldWorkers {
  return {
    world: new Worker(new URL('./world.worker.ts', import.meta.url), {
      type: 'module',
      name: 'fch-world',
    }) as unknown as WorkerPort<ToWorldWorker>,
    textures: new Worker(new URL('./textures.worker.ts', import.meta.url), {
      type: 'module',
      name: 'fch-textures',
    }) as unknown as WorkerPort<ToTextureWorker>,
  };
}

/**
 * Load the world and texture workers in the background (idempotent), so a game can start with no
 * network once the page has loaded. They serve every load and keep nothing between them.
 */
export function warmWorldWorker(): void {
  workers ??= spawn();
}

/** Use given ports instead of real workers (tests); `null` forgets them. */
export function setWorldWorkers(ports: WorldWorkers | null): void {
  workers = ports;
}

/**
 * Stop both workers of a pair that failed (an error event, or no answer in time) and forget them,
 * so the next load starts new ones. Both go: the pair is only useful together.
 */
function retire(pair: WorldWorkers): void {
  if (workers === pair) workers = null;
  pair.world.terminate();
  pair.textures.terminate();
}

/**
 * Send one request and wait for its reply (matched by id). Rejects on the worker's FAILED reply,
 * on an error event, or after `timeoutMs`; the last two retire the pair (see `retire`).
 */
function request<In, Out>(
  pair: WorldWorkers,
  port: WorkerPort<In>,
  message: In & { id: number },
  read: (reply: FromWorldWorker) => Out | undefined,
  timeoutMs: number,
): Promise<Out> {
  return new Promise((resolve, reject) => {
    const done = () => {
      clearTimeout(timer);
      port.removeEventListener('message', onMessage);
      port.removeEventListener('error', onError);
    };
    const giveUp = (reason: string) => {
      done();
      retire(pair);
      reject(new Error(`World worker: ${reason}`));
    };
    const timer = setTimeout(() => giveUp(`no answer in ${timeoutMs} ms`), timeoutMs);
    const onError = (event: ErrorEvent) => giveUp(event.message || 'failed to start');
    const onMessage = (event: MessageEvent<FromWorldWorker>) => {
      const reply = event.data;
      if (reply.id !== message.id) return;
      done();
      if (reply.type === 'FAILED') reject(new Error(`World worker: ${reply.message}`));
      else {
        const value = read(reply);
        if (value === undefined) reject(new Error(`World worker: unexpected ${reply.type}`));
        else resolve(value);
      }
    };
    port.addEventListener('message', onMessage);
    port.addEventListener('error', onError);
    port.postMessage(message);
  });
}

/**
 * The client's world for `seed`: worldgen and the terrain's mesh data from the world worker, and
 * the texture pixels from the texture worker, built in parallel off the main thread and received
 * by transfer. The main thread only unpacks views onto the buffers.
 */
export async function loadClientWorld(
  seed: string,
  timeoutMs = WORLD_WORKER_TIMEOUT_MS,
  stamp?: WorldStamp | Promise<WorldStamp | undefined>,
): Promise<LoadedWorld> {
  warmWorldWorker();
  const place = stamp ? await stamp : undefined;
  warmWorldWorker(); // the pair may have been retired meanwhile
  const pair = workers!;
  const [world, textures] = await Promise.all([
    request(
      pair,
      pair.world,
      { type: 'BUILD', id: nextId++, seed, ...(place ? { stamp: place } : {}) },
      (r) => (r.type === 'BUILT' ? unpack<ClientWorld>(r.world) : undefined),
      timeoutMs,
    ),
    request(
      pair,
      pair.textures,
      { type: 'TEXTURES', id: nextId++ },
      (r) => (r.type === 'TEXTURES' ? unpack<TexturePixels>(r.textures) : undefined),
      timeoutMs,
    ),
  ]);
  return { ...world, textures };
}

/**
 * A fresh set of texture pixels from the texture worker, for textures whose pixels must be
 * uploaded again (a restored WebGL context, `restoreTextures`).
 */
export function loadTexturePixels(timeoutMs = WORLD_WORKER_TIMEOUT_MS): Promise<TexturePixels> {
  warmWorldWorker();
  const pair = workers!;
  return request(
    pair,
    pair.textures,
    { type: 'TEXTURES', id: nextId++ },
    (r) => (r.type === 'TEXTURES' ? unpack<TexturePixels>(r.textures) : undefined),
    timeoutMs,
  );
}
