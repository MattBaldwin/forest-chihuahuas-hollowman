/** Messages between the main thread and the world and texture workers (#161). */
export type ToWorldWorker = { type: 'BUILD'; id: number; seed: string };
export type ToTextureWorker = { type: 'TEXTURES'; id: number };

/**
 * Replies. Buffers are transferred, never cloned: `world` packs the `WorldData` and the terrain's
 * mesh data, `textures` the procedural texture pixels (its own buffer, so its memory is freed as
 * soon as the textures are on the GPU). See `transfer.ts`.
 */
export type FromWorldWorker =
  | { type: 'BUILT'; id: number; world: ArrayBuffer }
  | { type: 'TEXTURES'; id: number; textures: ArrayBuffer }
  | { type: 'FAILED'; id: number; message: string };
