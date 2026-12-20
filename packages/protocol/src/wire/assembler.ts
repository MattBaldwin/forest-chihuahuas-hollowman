/**
 * Client side (ADR 0027): turns decoded snapshots plus the roster into the `SnapshotMessage`
 * every client system already consumes, with every entity in full.
 *
 * An entity held back by interest management decodes to an older state than one the client may
 * already show (a later message updated it, against a different baseline). The assembler keeps
 * showing the newest state it has seen for each entity, and lists held-back entities in `stale`
 * so the interpolation history gets no repeated sample for them.
 *
 * An entity id the sim reused for a new entity (a different `born` tick) is listed in `removed`
 * as well as in `entities`, so the mirror drops the old entity's state and interpolation history
 * before it adds the new one.
 *
 * Unchanged entities keep their `EntityState` objects from one snapshot to the next, so
 * identity-based consumers (the UI store, memoized views) see no change.
 */
import type { SnapshotMessage } from '../messages';
import type { EntityId, EntityState } from '../snapshot';
import type { DecodedSnapshot } from './codec';
import { fromWire, sameWire, type ChainEntity, type WireEntity } from './fields';
import type { RosterView } from './roster';

interface Shown {
  born: number;
  wire: WireEntity;
  state: EntityState;
  rosterVersion: number;
}

export class SnapshotAssembler {
  private shown = new Map<EntityId, Shown>();
  private readonly roster: RosterView;

  constructor(roster: RosterView) {
    this.roster = roster;
  }

  assemble(d: DecodedSnapshot): SnapshotMessage {
    const entities: Record<EntityId, EntityState> = {};
    const stale: EntityId[] = [];
    const respawned: EntityId[] = [];
    const shown = new Map<EntityId, Shown>();
    for (const id of d.ids) {
      const chain = d.entities.get(id) as ChainEntity;
      const decoded = chain.wire;
      let prev = this.shown.get(id);
      if (prev && prev.born !== chain.born) {
        respawned.push(id);
        prev = undefined;
      }
      let wire = decoded;
      if (decoded.origin < d.tick) {
        stale.push(id);
        if (prev && prev.wire.origin > decoded.origin) wire = prev.wire;
      }
      const rosterVersion = this.roster.version(id);
      const state =
        prev && prev.rosterVersion === rosterVersion && sameWire(prev.wire, wire)
          ? prev.state
          : fromWire(wire, this.roster.get(id));
      shown.set(id, { born: chain.born, wire, state, rosterVersion });
      entities[id] = state;
    }
    this.shown = shown;
    const message: SnapshotMessage = {
      type: 'SNAPSHOT',
      tick: d.tick,
      timeMs: d.timeMs,
      phase: d.phase,
      baseTick: null,
      ack: d.ack,
      entities,
      removed: respawned,
    };
    if (stale.length > 0) message.stale = stale;
    return message;
  }

  clear(): void {
    this.shown.clear();
  }
}
