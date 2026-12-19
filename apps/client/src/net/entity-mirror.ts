import type { EntityId, EntityState, SnapshotMessage, TransformState } from '@fch/protocol';
import { InterpolationBuffer, lerpTransform } from '../characters/interpolation';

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
      }
    }
    for (const [key, state] of Object.entries(message.entities)) {
      const id = Number(key);
      if (!this.states.has(id)) changes.added.push(id);
      this.states.set(id, state);
      if (state.transform) {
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

  /** A plain record of every entity (for the UI store). */
  toRecord(): Record<EntityId, EntityState> {
    return Object.fromEntries(this.states);
  }

  /** The entity's transform at `timeMs` (sim time), interpolated between snapshots. */
  transformAt(id: EntityId, timeMs: number): TransformState | undefined {
    return this.buffers.get(id)?.sample(timeMs);
  }

  clear(): void {
    this.states.clear();
    this.buffers.clear();
    this.lastTick = -1;
    this.timeMs = 0;
  }
}
