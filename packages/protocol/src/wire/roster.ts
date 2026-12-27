/**
 * The roster (ADR 0027): who each player entity is and how it looks. It changes rarely, so it
 * travels in `ROSTER` messages (in full on join and reconnect, as a diff when it changes) instead
 * of in every snapshot. Entries are keyed by entity id, so a snapshot entity needs no extra field
 * to find its entry.
 */
import { DEFAULT_APPEARANCE } from '../appearance';
import type { RosterEntry, RosterMessage } from '../messages';
import type { EntityId, WorldSnapshot } from '../snapshot';
import type { PlayerIdentity } from './fields';

/** Deep equality for small plain data (appearance, visible equipment). */
function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every(
    (k) =>
      Object.hasOwn(b, k) &&
      same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]),
  );
}

function sameEntry(a: RosterEntry, b: RosterEntry): boolean {
  return (
    a.playerId === b.playerId &&
    a.displayName === b.displayName &&
    same(a.appearance, b.appearance) &&
    same(a.equipment, b.equipment) &&
    same(a.light, b.light) &&
    same(a.downed, b.downed)
  );
}

/** The authority's roster: compares each tick's players with what it last published. */
export class RosterTracker {
  private readonly entries = new Map<EntityId, RosterEntry>();

  /** Bring the roster up to date with `snapshot`. Returns the diff, or null if nothing changed. */
  update(snapshot: WorldSnapshot): RosterMessage | null {
    const changed: RosterEntry[] = [];
    const seen = new Set<EntityId>();
    for (const [key, entity] of Object.entries(snapshot.entities)) {
      const p = entity.player;
      if (!p) continue;
      const entityId = Number(key);
      seen.add(entityId);
      const entry: RosterEntry = {
        entityId,
        playerId: p.playerId,
        displayName: p.displayName,
        appearance: p.appearance,
      };
      if (p.equipment) entry.equipment = p.equipment;
      if (p.light) entry.light = p.light;
      if (p.downed) entry.downed = p.downed;
      const known = this.entries.get(entityId);
      if (known && sameEntry(known, entry)) continue;
      this.entries.set(entityId, entry);
      changed.push(entry);
    }
    const removed = [...this.entries.keys()].filter((id) => !seen.has(id));
    for (const id of removed) this.entries.delete(id);
    if (changed.length === 0 && removed.length === 0) return null;
    return { type: 'ROSTER', full: false, entries: changed, removed };
  }

  /** Everything, for a client that has nothing (join, reconnect). */
  full(): RosterMessage {
    return { type: 'ROSTER', full: true, entries: [...this.entries.values()], removed: [] };
  }
}

/** The client's roster, built from `ROSTER` messages. */
export class RosterView {
  private readonly entries = new Map<EntityId, PlayerIdentity>();
  private readonly versions = new Map<EntityId, number>();
  private nextVersion = 1;

  apply(message: RosterMessage): void {
    if (message.full) this.entries.clear();
    for (const id of message.removed ?? []) this.entries.delete(id);
    for (const e of message.entries ?? []) {
      const identity: PlayerIdentity = {
        playerId: String(e.playerId),
        displayName: String(e.displayName),
        appearance: e.appearance ?? DEFAULT_APPEARANCE,
      };
      if (e.equipment) identity.equipment = e.equipment;
      if (e.light) identity.light = e.light;
      if (e.downed) identity.downed = e.downed;
      this.entries.set(e.entityId, identity);
      this.versions.set(e.entityId, this.nextVersion++);
    }
  }

  get(id: EntityId): PlayerIdentity | undefined {
    return this.entries.get(id);
  }

  /** Changes whenever the entry for `id` is replaced (0 when there is none). */
  version(id: EntityId): number {
    return this.entries.has(id) ? (this.versions.get(id) ?? 0) : 0;
  }

  clear(): void {
    this.entries.clear();
  }
}
