import type { EntityId, EntityState, SnapshotMessage, TransformState } from '@fch/protocol';
import {
  copyTransform,
  InterpolationBuffer,
  lerpTransform,
  lerpTransformInto,
} from '../characters/interpolation';
import { share } from './structural-share';

export interface MirrorChanges {
  added: EntityId[];
  removed: EntityId[];
}

/** Remote entities are drawn this far behind the estimated server time (about two ticks). */
export const INTERPOLATION_DELAY_MS = 100;

/**
 * The client's copy of the authoritative world, built only from snapshots. Applies full and
 * delta snapshots, and keeps a short transform history per entity so rendering can interpolate
 * between the two states that bracket the render time.
 */
export class EntityMirror {
  private readonly states = new Map<EntityId, EntityState>();
  private readonly buffers = new Map<EntityId, InterpolationBuffer<TransformState>>();
  private lastTick = -1;
  private timeMs = 0;
  /** The record `toRecord` returns, rebuilt only when an entity changed, appeared or left. */
  private record: Record<EntityId, EntityState> | null = null;

  /** Apply a snapshot. Stale (older or repeated) ticks are ignored. Returns what changed. */
  apply(message: SnapshotMessage): MirrorChanges {
    const changes: MirrorChanges = { added: [], removed: [] };
    if (message.tick <= this.lastTick) return changes;
    // A delta needs the state it was built against; one we never saw is unusable until a full one.
    if (message.baseTick !== null && this.lastTick < 0) return changes;
    this.lastTick = message.tick;
    this.timeMs = message.timeMs;

    const removed = new Set<EntityId>(message.removed);
    if (message.baseTick === null) {
      for (const id of this.states.keys()) if (!(id in message.entities)) removed.add(id);
    }
    for (const id of removed) {
      if (this.states.delete(id)) {
        this.buffers.delete(id);
        changes.removed.push(id);
        this.record = null;
      }
    }
    // Held back by interest management: shown as before, and not a new interpolation sample.
    const stale = message.stale && message.stale.length > 0 ? new Set(message.stale) : null;
    for (const [key, incoming] of Object.entries(message.entities)) {
      const id = Number(key);
      const previous = this.states.get(id);
      if (!previous) changes.added.push(id);
      // Keep the previous objects for everything that did not change (see structural-share.ts).
      const state = share(previous, incoming);
      if (state !== previous) {
        this.states.set(id, state);
        this.record = null;
      }
      if (state.transform && (!stale?.has(id) || !this.buffers.has(id))) {
        let buffer = this.buffers.get(id);
        if (!buffer) {
          buffer = new InterpolationBuffer(lerpTransform);
          this.buffers.set(id, buffer);
        }
        buffer.push(message.timeMs, state.transform);
      }
    }
    return changes;
  }

  get tick(): number {
    return this.lastTick;
  }

  /** Sim time of the newest applied snapshot. */
  get latestTimeMs(): number {
    return this.timeMs;
  }

  get(id: EntityId): EntityState | undefined {
    return this.states.get(id);
  }

  ids(): IterableIterator<EntityId> {
    return this.states.keys();
  }

  /**
   * A plain record of every entity (for the UI store). The same object until an entity changes,
   * appears or leaves, and unchanged entities (and unchanged parts of changed ones) keep their
   * objects, so identity-based selectors see only real changes.
   */
  toRecord(): Record<EntityId, EntityState> {
    this.record ??= Object.fromEntries(this.states);
    return this.record;
  }

  /** Every entity, by id, as the newest snapshot has it. */
  all(): IterableIterator<[EntityId, EntityState]> {
    return this.states.entries();
  }

  /** The entity's transform at `timeMs` (sim time), interpolated between snapshots. */
  transformAt(id: EntityId, timeMs: number): TransformState | undefined {
    return this.buffers.get(id)?.sample(timeMs);
  }

  /** `transformAt`, written into `out` (no allocation). Returns `out`, or undefined. */
  transformInto(id: EntityId, timeMs: number, out: TransformState): TransformState | undefined {
    return this.buffers.get(id)?.sampleInto(timeMs, out, lerpTransformInto, copyTransform);
  }

  clear(): void {
    this.record = null;
    this.states.clear();
    this.buffers.clear();
    this.lastTick = -1;
    this.timeMs = 0;
  }
}
