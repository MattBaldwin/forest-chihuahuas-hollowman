import { REVIVE_REACH_M } from '../gathering/interaction-targets';
import { PACK_GROUND_RADIUS } from '../gathering/target-heights';
import { SERVER_TICK_HZ, type DownedState } from '@fch/protocol';
import type { MarkerEntry } from '../../comms/ping-markers';
import { guideMarker } from '../../ui/guide/guide-point';
import { gameStore } from '../../state/game-store';
import { interactionStore } from '../../state/interaction-store';

/** Status markers sit above ping ids, so the two never share a pooled element's id. */
const PACK_ID_BASE = 1_000_000;
/** Warm red for someone down; the flame colour for a pack (warm means yours, art direction). */
export const DOWNED_COLOR = '#e98b8b';
const PACK_COLOR = '#ffc45c';
/** The teammate to crawl to while down with a team (#397): a calm blue, not the downed pink. */
export const MATE_COLOR = '#8fc8ff';
const MATE_ID_BASE = 2_000_000;
/** A pack's marker floats this high, metres: its label clears the pack's bandana (#42). */
export const PACK_MARKER_RISE = 2.4;
/** The top of a dropped pack as drawn (its walking stick, world-items-view), metres. */
export const PACK_DRAWN_TOP = 1.16;
/**
 * Within this many metres (on the ground) a pack has no marker (#397 blind review of 2ec8df25: at
 * 1 m, "YOUR PACK" stood on the player's back, over the guide's marker). It lies at the player's
 * feet by then, with its own ring once Use names it.
 */
export const PACK_MARKER_NEAR_M = 2;

/**
 * Under this many seconds a downed teammate is urgent (#296 round 12, F): the row's time, the
 * row's arc, the marker's ring and the ground ring all turn red at this one moment (round 12
 * blind review: the number turned red at 30 s and the rings in their last quarter, so with 40 s
 * to bleed out the number was red nearly always and the two never agreed).
 */
export const URGENT_SECONDS = 15;

/** Whole seconds left before a downed player bleeds out, from the authority's tick. */
export function secondsLeft(endsTick: number, tick: number): number {
  return Math.max(0, Math.ceil((endsTick - tick) / SERVER_TICK_HZ));
}

/**
 * What is left of a downed player's time, 1 (just down) to 0 (#296 round 10: the marker's ring).
 * Without the full length (an older authority), full until the end.
 */
export function timeLeft(down: DownedState, tick: number): number {
  const length = down.bleedOutTicks;
  if (!length || length <= 0) return 1;
  return Math.min(1, Math.max(0, (down.bleedOutEndsTick - tick) / length));
}

/** Time left as minutes and seconds (#296 round 8): "9:22", never "562 s". */
export function clockText(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * The markers that tell a player where to go (#42), drawn by the same layer as pings so they read
 * at night and on a phone: every downed teammate (a disc on their body, its ring emptying with
 * the time they have left), and every pack the local player may take (theirs, or a teammate's once it is shared).
 * A pack's marker goes away while its Take prompt (or the take itself) shows, or once it is within
 * `PACK_MARKER_NEAR_M`: by then the pack is at the player's feet, and "1 m" over it says nothing.
 */
export function statusMarkers(): MarkerEntry[] {
  const { entities, packs, localEntityId, localPlayerId, tick } = gameStore.getState();
  const { prompt, channel } = interactionStore.getState();
  const atHand = (id: number): boolean =>
    [prompt?.target, channel?.target].some((t) => t?.kind === 'PACK' && t.id === id);
  const me = localEntityId === null ? undefined : entities[localEntityId]?.transform;
  const nearMe = (x: number, z: number): boolean =>
    me !== undefined && Math.hypot(x - me.x, z - me.z) < PACK_MARKER_NEAR_M;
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
        // On the body, a ring that empties with their time (#296 round 10); the words are in
        // the rows at the top (`TeammateRows`).
        ring: timeLeft(down, tick),
        // Past REVIVE's reach, their name on the marker too (#397, the supervisor); never while
        // Use names them (REVIVE, or reviving them).
        whoBeyond: REVIVE_REACH_M,
        whoHidden: [prompt?.target, channel?.target].some(
          (t) => t?.kind === 'DOWNED_PLAYER' && t.id === id,
        ),
        urgent: secondsLeft(down.bleedOutEndsTick, tick) < URGENT_SECONDS,
      },
    });
  }
  for (const pack of Object.values(packs)) {
    const mine = pack.ownerId === localPlayerId;
    if ((!mine && !pack.shared) || atHand(pack.packId) || nearMe(pack.x, pack.z)) continue;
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
        top: PACK_DRAWN_TOP,
        ground: PACK_GROUND_RADIUS,
      },
    });
  }
  // Down with a team (#397, the supervisor): "Crawl toward your teammate" gets that teammate's
  // marker, the nearest one on their feet, for as long as the player is down.
  const myDown = localEntityId === null ? undefined : entities[localEntityId]?.player?.downed;
  if (myDown && !myDown.alone && me) {
    let best: { id: number; d: number } | null = null;
    for (const [key, e] of Object.entries(entities)) {
      const id = Number(key);
      if (id === localEntityId || !e.player || e.player.downed || !e.transform) continue;
      if (e.combat && e.combat.health <= 0) continue;
      const d = Math.hypot(e.transform.x - me.x, e.transform.z - me.z);
      if (!best || d < best.d) best = { id, d };
    }
    const mate = best ? entities[best.id] : undefined;
    if (best && mate?.transform && mate.player)
      out.push({
        pingId: MATE_ID_BASE + best.id,
        playerId: mate.player.playerId,
        entityId: best.id,
        pingType: 'status.mate',
        x: mate.transform.x,
        y: mate.transform.y,
        z: mate.transform.z,
        remainingMs: 0,
        expiresAt: Number.POSITIVE_INFINITY,
        receivedAt: 0,
        look: {
          icon: 'MATE',
          name: mate.player.displayName,
          color: MATE_COLOR,
          who: '',
          rise: 2,
          top: 1.8,
        },
      });
  }
  // Where the first minutes' guide points (#393): the nearest deadfall, the fire. It rests while
  // the player's own pack waits to be taken (#397 blind review: its marker printed over the
  // pack's), and comes back once it is.
  const guide = guideMarker();
  const packWaits = Object.values(packs).some((p) => p.ownerId === localPlayerId);
  if (guide && !packWaits) out.push(guide);
  return out;
}
