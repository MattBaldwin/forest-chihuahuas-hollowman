import type { WorldData } from '@fch/worldgen';
import type { WorldOptions } from '../world';

/** Pool → worker: generate the world for one seed. */
export interface WorkerRequest {
  id: number;
  seed: string;
  options?: WorldOptions;
}

/** Worker → pool. `threadId` says which thread did the work (tests check it was not the main). */
export type WorkerReply =
  | { type: 'READY'; threadId: number }
  | { type: 'WORLD'; id: number; world: WorldData; threadId: number }
  | { type: 'FAILED'; id: number; message: string };

/**
 * Every distinct `ArrayBuffer` under the world's typed arrays (the heightmap, the tree and
 * ground-cover columns), so `postMessage` moves them instead of copying megabytes. Each buffer
 * is listed once: a transfer list with duplicates throws.
 */
export function transferablesOf(value: unknown): ArrayBuffer[] {
  const buffers = new Set<ArrayBuffer>();
  const seen = new Set<object>();
  const visit = (v: unknown): void => {
    if (v === null || typeof v !== 'object' || seen.has(v)) return;
    seen.add(v);
    if (ArrayBuffer.isView(v)) {
      if (v.buffer instanceof ArrayBuffer) buffers.add(v.buffer);
      return;
    }
    for (const child of Array.isArray(v) ? v : Object.values(v)) visit(child);
  };
  visit(value);
  return [...buffers];
}
