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
}

export interface WorldWorkers {
  world: WorkerPort<ToWorldWorker>;
  textures: WorkerPort<ToTextureWorker>;
}

let workers: WorldWorkers | null = null;
let nextId = 1;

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

/** Send one request and wait for its reply (matched by id). */
function request<In, Out>(
  port: WorkerPort<In>,
  message: In & { id: number },
  read: (reply: FromWorldWorker) => Out | undefined,
): Promise<Out> {
  return new Promise((resolve, reject) => {
    const done = () => {
      port.removeEventListener('message', onMessage);
      port.removeEventListener('error', onError);
    };
    const onError = (event: ErrorEvent) => {
      done();
      // A worker that failed to load is useless: the next load starts new ones.
      if (workers && (workers.world === port || workers.textures === port)) workers = null;
      reject(new Error(`World worker: ${event.message || 'failed to start'}`));
    };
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
export async function loadClientWorld(seed: string): Promise<LoadedWorld> {
  warmWorldWorker();
  const { world: worldPort, textures: texturePort } = workers!;
  const [world, textures] = await Promise.all([
    request(worldPort, { type: 'BUILD', id: nextId++, seed }, (r) =>
      r.type === 'BUILT' ? unpack<ClientWorld>(r.world) : undefined,
    ),
    request(texturePort, { type: 'TEXTURES', id: nextId++ }, (r) =>
      r.type === 'TEXTURES' ? unpack<TexturePixels>(r.textures) : undefined,
    ),
  ]);
  return { ...world, textures };
}
