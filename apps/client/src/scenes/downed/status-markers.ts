import { SERVER_TICK_HZ } from '@fch/protocol';
import type { MarkerEntry } from '../../comms/ping-markers';
import { gameStore } from '../../state/game-store';
import { interactionStore } from '../../state/interaction-store';

/** Status markers sit above ping ids, so the two never share a pooled element's id. */
const PACK_ID_BASE = 1_000_000;
/** Warm red for someone down; the flame colour for a pack (warm means yours, art direction). */
const DOWNED_COLOR = '#e98b8b';
const PACK_COLOR = '#ffc45c';
/** A pack's marker floats this high, metres: its label clears the pack's bandana (#42). */
export const PACK_MARKER_RISE = 2.4;

/** Whole seconds left before a downed player bleeds out, from the authority's tick. */
export function secondsLeft(endsTick: number, tick: number): number {
  return Math.max(0, Math.ceil((endsTick - tick) / SERVER_TICK_HZ));
}

/** Time left as minutes and seconds (#296 round 8): "9:22", never "562 s". */
export function clockText(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * The markers that tell a player where to go (#42), drawn by the same layer as pings so they read
 * at night and on a phone: every downed teammate (their name, "Down" and the seconds they have
 * left, on one solid plate), and every pack the local player may take (theirs, or a teammate's once it is shared).
 * A pack's marker goes away while its Take prompt (or the take itself) shows: by then the pack is
 * at the player's feet, and "0 m" over it says nothing.
 */
export function statusMarkers(): MarkerEntry[] {
  const { entities, packs, localEntityId, localPlayerId, tick } = gameStore.getState();
  const { prompt, channel } = interactionStore.getState();
  const atHand = (id: number): boolean =>
    [prompt?.target, channel?.target].some((t) => t?.kind === 'PACK' && t.id === id);
  const out: MarkerEntry[] = [];
  for (const [key, e] of Object.entries(entities)) {
    const id = Number(key);
    const down = e.player?.downed;
    if (!down || !e.transform || id === localEntityId) continue;
    out.push({
      pingId: id,
      playerId: e.player!.playerId,
      entityId: id,
      pingType: 'status.downed',
      x: e.transform.x,
      y: e.transform.y,
      z: e.transform.z,
      remainingMs: 0,
      expiresAt: Number.POSITIVE_INFINITY,
      receivedAt: 0,
      look: {
        icon: 'DOWNED',
        name: `DOWN ${clockText(secondsLeft(down.bleedOutEndsTick, tick))}`,
        color: DOWNED_COLOR,
        who: e.player!.displayName,
        // The most urgent thing in a co-op game (#296 round 8): one plate, never faint.
        plate: true,
      },
    });
  }
  for (const pack of Object.values(packs)) {
    const mine = pack.ownerId === localPlayerId;
    if ((!mine && !pack.shared) || atHand(pack.packId)) continue;
    out.push({
      pingId: PACK_ID_BASE + pack.packId,
      playerId: pack.ownerId,
      entityId: null,
      pingType: 'status.pack',
      x: pack.x,
      y: pack.y,
      z: pack.z,
      remainingMs: 0,
      expiresAt: Number.POSITIVE_INFINITY,
      receivedAt: 0,
      look: {
        icon: 'PACK',
        name: mine ? 'Your pack' : `${pack.ownerName}’s pack`,
        color: PACK_COLOR,
        // "Your pack, 24 m" says it all: no line under it.
        who: '',
        // High enough that the label clears the pack and its bandana (1.15 m) from a few metres.
        rise: PACK_MARKER_RISE,
      },
    });
  }
  return out;
}
