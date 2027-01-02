import { useSyncExternalStore } from 'react';
import { useStore } from 'zustand';
/**
 * What the touch buttons' visibility depends on (#219): from the interaction prompt (#34) and
 * the authority's equipment and snapshot. Display only; nothing here decides an outcome.
 */
import { ItemType } from '@fch/content';
import type { EntityId, EntityState, SimEvent } from '@fch/protocol';
import type { ClientGameState } from '../../state/game-store';
import { gameStore, onGameEvents, useGameState } from '../../state/game-store';
import { useInteractionState, type InteractionState } from '../../state/interaction-store';
import { tagStore } from '../../state/tag-store';
import { fuelAction, useOffered } from '../../camera/use-in-view';
import { fightUse } from '../../camera/fight-quiet';
import { gameContent } from '../../content';
import {
  DEFAULT_ASSIST,
  hostileWithin,
  isHostile,
  meleeAssistTarget,
} from '../../input/touch/aim-assist';
import { REVIVE_CALM_RANGE, type TouchContext } from '../../input/touch/touch-layout';

/** A hostile within this many metres puts the touch HUD in a fight (block and dodge show). */
export const THREAT_RANGE = 12;
/**
 * #296 round 3: BLOCK also shows while a foe is coming for the player from further off. The
 * snapshot carries no enemy awareness, so the HUD reads it from what it has: a hostile within
 * this many metres closing on the player (`CLOSING_*`), or one whose pack call named the player
 * (`ENEMY_ALERTED`) in the last `CALLED_MS`.
 */
export const AWARE_RANGE = 25;
/** Closing: its ground speed is at least this, m/s (a walk is about 1.5)… */
export const CLOSING_SPEED = 1.5;
/** …and points at the player within this cosine (about 45 degrees). */
export const CLOSING_COS = 0.7;
export const CALLED_MS = 8000;

/** Whether the local player holds a weapon in the main hand. */
export function selectArmed(s: ClientGameState): boolean {
  const main = s.equipment?.MAIN_HAND;
  if (!main) return false;
  return gameContent().get(ItemType, main.itemId)?.category === 'WEAPON';
}

/**
 * Whether a hostile stands where a swing would land now (#296 round 4: the aim dot reacts): in
 * reach and inside the melee assist's cone from the way the local player faces.
 */
export function selectFoeInAim(s: ClientGameState): boolean {
  return selectFoeTarget(s) !== null;
}

/**
 * The foe a swing would land on now (#296 round 12: the HUD marks it on that enemy): the melee
 * assist's own choice, from the way the local player faces, or null.
 */
export function selectFoeTarget(s: ClientGameState): EntityId | null {
  const id = s.localEntityId;
  const me = id === null ? undefined : s.entities[id]?.transform;
  if (!me) return null;
  const reach = s.stats?.REACH ?? DEFAULT_ASSIST.defaultReach;
  return meleeAssistTarget(me.x, me.z, me.yaw, s.entities, id, reach)?.id ?? null;
}

/** Whether `e` is a hostile within `AWARE_RANGE` of (x, z) running at it. */
export function closingOn(e: EntityState, x: number, z: number): boolean {
  if (!isHostile(e) || !e.transform || !e.velocity) return false;
  const dx = x - e.transform.x;
  const dz = z - e.transform.z;
  const d = Math.hypot(dx, dz);
  if (d > AWARE_RANGE || d < 1e-3) return false;
  const speed = Math.hypot(e.velocity.x, e.velocity.z);
  if (speed < CLOSING_SPEED) return false;
  return (e.velocity.x * dx + e.velocity.z * dz) / (speed * d) >= CLOSING_COS;
}

/** When each hostile last called its pack on the local player (`performance.now()`). */
const calledOnMe = new Map<EntityId, number>();
let localForCalls: EntityId | null = null;

const clock = () => (typeof performance === 'undefined' ? Date.now() : performance.now());

/** Remember pack calls that name the local player (an `onGameEvents` listener). */
export function receiveThreatEvents(
  events: readonly SimEvent[],
  localEntityId: EntityId | null,
  at = clock(),
): void {
  if (localEntityId !== localForCalls) {
    calledOnMe.clear();
    localForCalls = localEntityId;
  }
  let called = false;
  for (const ev of events) {
    if (ev.type !== 'ENEMY_ALERTED' || ev.targetId !== localEntityId) continue;
    for (const id of [ev.entityId, ...ev.alerted]) calledOnMe.set(id, at);
    called = true;
  }
  if (called) callsChanged(at);
}

/** Forget every pack call (tests, leaving a game). */
export function resetThreatMemory(): void {
  calledOnMe.clear();
  localForCalls = null;
  callsChanged(clock());
}

/**
 * The time the pack calls are read at in React (#393): it moves only when a call arrives or one
 * runs out, so a store selector given it answers the same for the same state. Reading the clock
 * inside a selector made two reads of one state disagree.
 */
let callsAt = clock();
const callsListeners = new Set<() => void>();
let callsExpiry: ReturnType<typeof setTimeout> | null = null;

function callsChanged(at: number): void {
  callsAt = at;
  if (callsExpiry !== null) clearTimeout(callsExpiry);
  callsExpiry = null;
  // Wake when the earliest call still counting runs out.
  let next = Number.POSITIVE_INFINITY;
  for (const t of calledOnMe.values()) {
    const ends = t + CALLED_MS;
    if (ends >= at && ends < next) next = ends;
  }
  if (Number.isFinite(next)) {
    callsExpiry = setTimeout(() => callsChanged(Math.max(clock(), next + 1)), next + 1 - at);
  }
  for (const listener of callsListeners) listener();
}

/** `callsAt` now (tests). */
export const threatNow = (): number => callsAt;

function subscribeCalls(listener: () => void): () => void {
  callsListeners.add(listener);
  return () => callsListeners.delete(listener);
}

/** `selectThreat` for React: the store and the pack calls, without a clock in the selector. */
export function useThreat(): boolean {
  const at = useSyncExternalStore(subscribeCalls, threatNow, threatNow);
  return useGameState((s) => selectThreat(s, at));
}

/**
 * Whether a foe is near or coming for the local player: within `THREAT_RANGE`, closing from
 * within `AWARE_RANGE`, or having called its pack on the player within `CALLED_MS` (and still
 * within `AWARE_RANGE`).
 */
export function selectThreat(s: ClientGameState, at = clock()): boolean {
  if (s.localEntityId === null) return false;
  const me = s.entities[s.localEntityId]?.transform;
  if (!me) return false;
  if (hostileWithin(me.x, me.z, THREAT_RANGE, s.entities)) return true;
  for (const id in s.entities) {
    const e = s.entities[id]!;
    if (closingOn(e, me.x, me.z)) return true;
    const called = calledOnMe.get(Number(id));
    if (called === undefined || at - called > CALLED_MS) continue;
    if (isHostile(e) && e.transform) {
      if (Math.hypot(e.transform.x - me.x, e.transform.z - me.z) <= AWARE_RANGE) return true;
    }
  }
  return false;
}

onGameEvents((events) => receiveThreatEvents(events, gameStore.getState().localEntityId));

// #296 round 7: what the player can't afford lives with the game state (it reads the sim's rule).
export { CANT, selectUnaffordable } from '../../state/affordable';

/** Whether the local player is down (#42): they can only crawl, so the fight buttons go. */
export function selectDowned(s: ClientGameState): boolean {
  if (s.localEntityId === null) return false;
  return Boolean(s.entities[s.localEntityId]?.player?.downed);
}

/**
 * Whether the local player is down with nobody who can come (the supervisor's decision on #397
 * rule 4): alone in single player, or every connected player down. Then there is no stick and no
 * Light; with a teammate still up the stick stays (crawl toward them) and so does Light.
 */
export function selectDownAlone(s: ClientGameState): boolean {
  if (s.localEntityId === null) return false;
  const down = s.entities[s.localEntityId]?.player?.downed;
  if (!down) return false;
  if (down.alone) return true;
  const players = Object.values(s.entities).filter((e) => e.player?.connected);
  return players.length > 0 && players.every((e) => e.player?.downed);
}

/**
 * Whether the prompt in reach is held back for the fight (#397 rule 3, `fightUse`): Use shows
 * neither it nor its glyph, lit or grey, and the scene draws no ring for it.
 */
export function useFightHeld(threat: boolean): boolean {
  const close = useGameState(selectFoeClose);
  const held = useInteractionState((s) => promptHeld(s, close));
  return threat && held;
}

/**
 * Whether the prompt in `s` is held back in a fight (`fightUse`), with a foe in reach or attacking
 * (`close`) or not. `useFightHeld` is this while there is a threat.
 */
export function promptHeld(
  s: Pick<InteractionState, 'prompt' | 'campfire'>,
  close: boolean,
): boolean {
  return s.prompt !== null && !fightUse(s.prompt, s.campfire, close);
}

/** A foe this near, metres, is in reach: Use offers only a revive (`fightUse`'s `close`). */
export const FOE_CLOSE_RANGE = REVIVE_CALM_RANGE;
/** A foe mid-attack (wind-up or strike) this near, metres, counts as attacking the player. */
export const FOE_ATTACKING_RANGE = 6;

/** Whether a foe is in reach of the local player, or attacking near them (#397). */
export function selectFoeClose(s: ClientGameState): boolean {
  if (s.localEntityId === null) return false;
  const me = s.entities[s.localEntityId]?.transform;
  if (!me) return false;
  for (const id in s.entities) {
    const e = s.entities[id]!;
    if (!isHostile(e) || !e.transform) continue;
    const d = Math.hypot(e.transform.x - me.x, e.transform.z - me.z);
    if (d <= FOE_CLOSE_RANGE) return true;
    const striking = e.combat?.phase === 'WINDUP' || e.combat?.phase === 'ACTIVE';
    if (striking && d <= FOE_ATTACKING_RANGE) return true;
  }
  return false;
}

export function useTouchContext(): TouchContext {
  const prompt = useInteractionState((s) => s.prompt !== null);
  const channel = useInteractionState((s) => s.channel !== null);
  const armed = useGameState(selectArmed);
  const threat = useThreat();
  const down = useGameState(selectDowned);
  const downAlone = useGameState(selectDownAlone);
  const reviving = useInteractionState((s) => s.prompt?.target.kind === 'DOWNED_PLAYER');
  const foeClose = useGameState((s) => {
    const me = s.localEntityId === null ? undefined : s.entities[s.localEntityId]?.transform;
    return !!me && hostileWithin(me.x, me.z, REVIVE_CALM_RANGE, s.entities);
  });
  // Down (#397 rule 4, the supervisor's decision): no fight, jump or crouch buttons. With nobody
  // who can come, no stick and no Light either; with a teammate up, crawl toward them, lit.
  // In a fight, Use only while its thing is in the free part of the picture (#397 blind review,
  // rule 1); a downed teammate excepted (reviving is what a fight is for), and keeping the fire
  // going (by the kind of action: the supervisor, Feed with the fire behind you).
  const outOfView = useStore(tagStore, (st) => st.useOutOfView);
  const fuel = useInteractionState((s) => fuelAction(s.prompt?.act));
  // #397 rule 3: in a fight only a revive and your own pack (and, asked, the fire) light Use.
  const fightHeld = useFightHeld(threat);
  if (down) return { interact: false, armed: false, threat: false, down: true, downAlone };
  const offered = useOffered(prompt, threat, outOfView, reviving || fuel) && !fightHeld;
  return { interact: offered || channel, armed, threat, reviveCalm: reviving && !foeClose };
}
