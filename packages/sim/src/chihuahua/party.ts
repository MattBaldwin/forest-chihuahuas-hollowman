import {
  MAX_PARTY_SIZE,
  PARTY_RECORD_VERSION,
  type Party,
  type PartyChangeReason,
  type PartyRecord,
  type SimEvent,
} from '@fch/protocol';
import type { EventBus } from '../events';

/*
 * Each player's party of recruited chihuahuas (#64). Owned by `playerId`, never by an entity id,
 * so it survives reconnects; records are versioned for saves (#65 and the save system add to
 * them). The cap (`MAX_PARTY_SIZE`) is enforced here, on the server.
 *
 * #64 needs only adding, naming and sending home. #65 adds the party panel, dismissing to the
 * forest, passives and the rest by extending this store, not by replacing it.
 */

export interface PartyStore {
  /** A copy of `playerId`'s party (empty if they have none yet). */
  get(playerId: string): Party;
  /** How many members `playerId` has. */
  size(playerId: string): number;
  /** The member `instanceId` of `playerId`'s party, or undefined. */
  member(playerId: string, instanceId: string): PartyRecord | undefined;
  /**
   * Add a chihuahua to the party, sending `sendHome` home first in the same step (a full party
   * makes room only as the new one joins). Returns the new record, or null if it doesn't fit.
   */
  add(
    playerId: string,
    /** `named`: the name is the one it answers to already (a start's crew, #465): no prompt. */
    entry: { chihuahuaId: string; name: string; day: number; named?: boolean },
    sendHome?: string,
  ): PartyRecord | null;
  /** Remove member `instanceId`. Returns whether it was there. */
  sendHome(playerId: string, instanceId: string): boolean;
  /**
   * Dismiss member `instanceId` (#458): it leaves the party. Returns its record (the caller puts it
   * back in the forest), or null if it was not there.
   */
  dismiss(playerId: string, instanceId: string): PartyRecord | null;
  /**
   * Mark member `instanceId` taken or given back (#71 calls it). Returns whether that changed
   * anything.
   */
  setTaken(playerId: string, instanceId: string, taken: boolean): boolean;
  /** Set member `instanceId`'s chosen name (already checked). Returns whether it was there. */
  rename(playerId: string, instanceId: string, name: string): boolean;
  /** A `PARTY_CHANGED` `SYNC` for `playerId`, not emitted (join, reconnect, reload). */
  sync(playerId: string, tick: number): SimEvent;
}

export function createPartyStore(deps: {
  events: EventBus;
  tick: () => number;
  /**
   * Who is in `playerId`'s party, or whether they are taken, changed (#458: the owner's stats
   * follow, in the same tick). Not called for a new name.
   */
  onChanged?: (playerId: string) => void;
}): PartyStore {
  const parties = new Map<string, PartyRecord[]>();
  let nextId = 1;

  const membersOf = (playerId: string): PartyRecord[] => {
    let m = parties.get(playerId);
    if (!m) {
      m = [];
      parties.set(playerId, m);
    }
    return m;
  };

  const snapshot = (playerId: string): Party => ({
    version: PARTY_RECORD_VERSION,
    owner: playerId,
    members: membersOf(playerId).map((r) => ({ ...r })),
  });

  const changed = (playerId: string, reason: PartyChangeReason, instanceId?: string): SimEvent => ({
    type: 'PARTY_CHANGED',
    tick: deps.tick(),
    audience: playerId,
    reason,
    party: snapshot(playerId),
    ...(instanceId !== undefined ? { instanceId } : {}),
  });

  return {
    get: snapshot,
    size: (playerId) => membersOf(playerId).length,
    member(playerId, instanceId) {
      const r = membersOf(playerId).find((m) => m.instanceId === instanceId);
      return r && { ...r };
    },
    add(playerId, entry, sendHome) {
      const members = membersOf(playerId);
      const leaving =
        sendHome === undefined ? -1 : members.findIndex((m) => m.instanceId === sendHome);
      if (sendHome !== undefined && leaving < 0) return null;
      if (members.length - (leaving >= 0 ? 1 : 0) >= MAX_PARTY_SIZE) return null;
      if (leaving >= 0) {
        members.splice(leaving, 1);
        deps.events.emit(changed(playerId, 'SENT_HOME', sendHome));
      }
      const record: PartyRecord = {
        version: PARTY_RECORD_VERSION,
        instanceId: `chihuahua-${nextId++}`,
        chihuahuaId: entry.chihuahuaId,
        name: entry.name,
        named: entry.named === true,
        level: 1,
        joinedDay: entry.day,
      };
      members.push(record);
      deps.events.emit(changed(playerId, 'RECRUITED', record.instanceId));
      deps.onChanged?.(playerId);
      return { ...record };
    },
    sendHome(playerId, instanceId) {
      const members = membersOf(playerId);
      const i = members.findIndex((m) => m.instanceId === instanceId);
      if (i < 0) return false;
      members.splice(i, 1);
      deps.events.emit(changed(playerId, 'SENT_HOME', instanceId));
      deps.onChanged?.(playerId);
      return true;
    },
    dismiss(playerId, instanceId) {
      const members = membersOf(playerId);
      const i = members.findIndex((m) => m.instanceId === instanceId);
      if (i < 0) return null;
      const [gone] = members.splice(i, 1) as [PartyRecord];
      deps.events.emit(changed(playerId, 'DISMISSED', instanceId));
      deps.onChanged?.(playerId);
      return { ...gone };
    },
    setTaken(playerId, instanceId, taken) {
      const r = membersOf(playerId).find((m) => m.instanceId === instanceId);
      if (!r || (r.taken === true) === taken) return false;
      if (taken) r.taken = true;
      else delete r.taken;
      deps.events.emit(changed(playerId, taken ? 'TAKEN' : 'RETURNED', instanceId));
      deps.onChanged?.(playerId);
      return true;
    },
    rename(playerId, instanceId, name) {
      const r = membersOf(playerId).find((m) => m.instanceId === instanceId);
      if (!r) return false;
      r.name = name;
      r.named = true;
      deps.events.emit(changed(playerId, 'NAMED', instanceId));
      return true;
    },
    sync: (playerId, tick) => ({ ...changed(playerId, 'SYNC'), tick }),
  };
}
