/**
 * The UI's typed bridge to the game. UI code reads game state through
 * `useGameState(selector)` and sends player requests with `dispatchIntent()`.
 * It never imports `@fch/sim` (lint-enforced): state arrives here from the
 * transport (snapshots), and intents leave through it, so single player and
 * multiplayer look identical to the UI.
 */
import type {
  CharacterStatsState,
  EntityId,
  EntityState,
  EquipmentState,
  GameMode,
  Intent,
  IntentResultMessage,
  InventoryState,
  LobbyState,
  Phase,
  ProgressionState,
  PackState,
  SimEvent,
  StashPosition,
  XpSource,
} from '@fch/protocol';
import { TICK_MS } from '@fch/protocol';
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';
import { callEach, guardListeners } from './guarded-listeners';

export interface ClientGameState {
  connected: boolean;
  /** The connection dropped and the game is trying to get it back. */
  reconnecting: boolean;
  localPlayerId: string | null;
  localEntityId: EntityId | null;
  /** The multiplayer game code, or null in single player. */
  gameCode: string | null;
  /** The multiplayer lobby (players, ready state, settings, started), or null. */
  lobby: LobbyState | null;
  tick: number;
  /** The authoritative day/night phase, from the newest snapshot. */
  phase: Phase;
  /**
   * The day/night clock from the authority's `PHASE_SYNC` and `PHASE_CHANGED` events (#29), or
   * null before the first. Its times are sim ms, so time left is `endsAtMs - tick × TICK_MS`.
   */
  phaseClock: PhaseClockView | null;
  entities: Readonly<Record<EntityId, EntityState>>;
  /** Most recent domain events, newest last (bounded). */
  recentEvents: readonly SimEvent[];
  /** Single player or multiplayer, from WELCOME; null before connecting. */
  mode: GameMode | null;
  /**
   * The local player's inventory, equipment and stats as the authority last sent them
   * (`INVENTORY_CHANGED` / `EQUIPMENT_CHANGED`, private to this player). Null until the first
   * sync. The UI only displays these; changes go out as intents (#36).
   */
  inventory: InventoryState | null;
  equipment: EquipmentState | null;
  stats: CharacterStatsState | null;
  /**
   * The local player's XP and level (#43) from the authority's private `XP_CHANGED`, or null
   * before the first sync.
   */
  progression: ProgressionState | null;
  /** The newest XP award (not a sync), for the HUD's gain and level-up feedback. */
  lastXpGain: XpGainView | null;
  /** The newest refused intent (`INTENT_RESULT` with `ok: false`), for UI feedback. */
  lastRefusal: IntentResultMessage | null;
  /** The newest hit on the local player (`ENTITY_DAMAGED`), for the vitals HUD (#337). */
  lastHit: HitView | null;
  /**
   * The local player ran their stamina dry and cannot sprint, block, attack or dodge until it
   * refills (`EXHAUSTION_CHANGED`, #337). False until told otherwise.
   */
  exhausted: boolean;
  /** Single player only: the authority is paused (the inventory is open). */
  paused: boolean;
  /**
   * The shared camp stash (#38) from the authority's public `STASH_CHANGED` events: where it
   * stands and what it holds. Null until the first sync. Changes go out as intents.
   */
  stash: StashView | null;
  /**
   * Packs left where players bled out (#42), by entity id, from the public `PACK_CHANGED`
   * events: where each lies, whose it is, whether teammates may take it, what is in it.
   */
  packs: Readonly<Record<EntityId, PackState>>;
}

/** The newest hit on the local player, as the store keeps it. */
export interface HitView {
  /** Rises with every hit, so two equal hits in a row still show. */
  seq: number;
  amount: number;
  /** Health after the hit, when the event carries it. */
  health: number | null;
  blocked: boolean;
  /** When it arrived (`performance.now()`). */
  at: number;
  /** Where the attacker stood when it landed, or null when there was none (a fall, a fire). */
  source: { x: number; z: number } | null;
}

/** The camp stash as the UI sees it. */
export interface StashView {
  id: EntityId;
  position: StashPosition;
  radius: number;
  inventory: InventoryState;
}

/** One XP award as the HUD shows it; `seq` rises with every award so repeats still animate. */
export interface XpGainView {
  seq: number;
  source: XpSource;
  gained: number;
  multiplier: number;
  levelsGained: number;
  level: number;
}

/** Controls a session offers the UI besides intents. */
export interface SessionControls {
  /**
   * Pause or resume the authority. Single player only: the multiplayer transport has no pause,
   * so this returns false there and the world keeps running (#36).
   */
  setPaused(paused: boolean): boolean;
}

/** Where the day/night loop is, as the authority last said. */
export interface PhaseClockView {
  phase: Phase;
  /** 1-based; Night N belongs to day N. */
  day: number;
  startedAtMs: number;
  endsAtMs: number;
  /** Planned days before the final assault. */
  days: number;
}

/** The clock an event carries, or null for any other event. */
export function phaseClockOf(event: SimEvent): PhaseClockView | null {
  if (event.type === 'PHASE_SYNC') {
    const { phase, day, startedAtMs, endsAtMs, days } = event;
    return { phase, day, startedAtMs, endsAtMs, days };
  }
  if (event.type === 'PHASE_CHANGED') {
    const { to, day, startedAtMs, endsAtMs, days } = event;
    return { phase: to, day, startedAtMs, endsAtMs, days };
  }
  return null;
}

export interface IntentSink {
  /** Send an intent to the authority; returns the request id. */
  sendIntent(intent: Intent): number;
}

export const MAX_RECENT_EVENTS = 50;

export const INITIAL_GAME_STATE: ClientGameState = {
  connected: false,
  reconnecting: false,
  localPlayerId: null,
  localEntityId: null,
  gameCode: null,
  lobby: null,
  tick: 0,
  phase: 'DAY',
  phaseClock: null,
  entities: {},
  recentEvents: [],
  mode: null,
  inventory: null,
  equipment: null,
  stats: null,
  progression: null,
  lastHit: null,
  exhausted: false,
  lastXpGain: null,
  lastRefusal: null,
  paused: false,
  stash: null,
  packs: {},
};

export const gameStore = guardListeners(
  createStore<ClientGameState>()(() => INITIAL_GAME_STATE),
  'game',
);

let sink: IntentSink | null = null;
let controls: SessionControls | null = null;

/** Transport layer: connect (or disconnect with null) the intent sink. */
export function bindIntentSink(next: IntentSink | null): void {
  sink = next;
}

/** Transport layer: connect (or disconnect with null) the session controls. */
export function bindSessionControls(next: SessionControls | null): void {
  controls = next;
  // Each game starts unpaused: a reason left from the last game does not carry over.
  pauseReasons.clear();
}

/**
 * Why single player is paused (#406). The game is paused while any reason holds, so one being
 * lifted never lifts another: coming back to the page does not close a pause the player set.
 * - `PANEL`: a full panel is open (the bag, #36).
 * - `MENU`: the in-game menu is open.
 * - `HIDDEN`: the page is in the background.
 * - `BREATH`: the page just came back; a moment before the world moves again.
 */
export type PauseReason = 'PANEL' | 'MENU' | 'HIDDEN' | 'BREATH';
const pauseReasons = new Set<PauseReason>();

/**
 * Hold or lift one reason to pause. Only single player pauses; returns whether the game is now
 * paused (for any reason).
 */
export function setPauseReason(reason: PauseReason, on: boolean): boolean {
  if (on) pauseReasons.add(reason);
  else pauseReasons.delete(reason);
  const want = pauseReasons.size > 0;
  const done = controls?.setPaused(want) ?? false;
  const now = want && done;
  if (gameStore.getState().paused !== now) gameStore.setState({ paused: now });
  return now;
}

/** The reasons the game is held paused now (tests, debugging). */
export function pauseReasonsNow(): readonly PauseReason[] {
  return [...pauseReasons];
}

/**
 * UI: pause or resume the game while a screen such as the inventory is open. Only single
 * player pauses; returns whether the game is now paused.
 */
export function requestPause(paused: boolean): boolean {
  return setPauseReason('PANEL', paused);
}

/** UI: ask the authority to do something. Returns the request id, or null when offline. */
export function dispatchIntent(intent: Intent): number | null {
  return sink ? sink.sendIntent(intent) : null;
}

/**
 * Transport layer: publish new authoritative state to the UI. An empty patch notifies nobody;
 * build per-tick patches with `changedSlices` so subscribers only hear about real changes.
 */
export function publishGameState(patch: Partial<ClientGameState>): void {
  const out = held ? withHeldPhase(patch, gameStore.getState()) : patch;
  if (Object.keys(out).length > 0) write(out);
}

/** While a batch runs: the writes so far, merged, not yet in the store (#406). */
let batch: Partial<ClientGameState> | null = null;
/** Bumped by each write into the running batch, so `gameStateNow` knows its merge is stale. */
let batchVersion = 0;
/** Event listener calls held until the running batch is in the store. */
let heldCalls: (() => void)[] = [];
/** `gameStateNow`'s last merge, kept while neither the store nor the batch has changed. */
let merged: { base: ClientGameState; version: number; state: ClientGameState } | null = null;

/**
 * The game state as it is now, the running batch's writes included (#406). Outside a batch it is
 * the store's own state. In one, the same object comes back until the store or the batch
 * changes, so a selector or `changedSlices` over it sees nothing new between writes.
 */
export function gameStateNow(): ClientGameState {
  const base = gameStore.getState();
  if (batch === null) return base;
  if (merged?.base !== base || merged.version !== batchVersion) {
    merged = { base, version: batchVersion, state: { ...base, ...batch } };
  }
  return merged.state;
}

/** Write to the store, or into the running batch. */
function write(
  update: Partial<ClientGameState> | ((s: ClientGameState) => Partial<ClientGameState>),
): void {
  if (batch === null) {
    gameStore.setState(update);
    return;
  }
  const patch = typeof update === 'function' ? update(gameStateNow()) : update;
  Object.assign(batch, patch);
  batchVersion++;
}

/**
 * Transport layer: publish everything `run` publishes as one store write (#406). For a backlog
 * of messages arriving at once (after the page stalled): React hears one change, not one per
 * old snapshot. Event listeners (`onGameEvents`) still hear each batch of events, in order, once
 * the batch is in the store: what they read there includes what the batch added (an entity that
 * appears and acts in the same backlog). A batch inside a batch joins the outer one.
 */
export function batchGameState(run: () => void): void {
  if (batch !== null) {
    run();
    return;
  }
  batch = {};
  try {
    run();
  } finally {
    const patch = batch;
    const calls = heldCalls;
    batch = null;
    heldCalls = [];
    merged = null;
    if (Object.keys(patch).length > 0) gameStore.setState(patch);
    for (const call of calls) call();
  }
}

/** The phase review captures hold the game at (debug builds), or null. */
let held: { phase: Phase; clock: PhaseClockView } | null = null;

/**
 * Review captures only (debug builds, `__FCH__.holdPhase`): the store shows `phase`, and a clock
 * on day `day` with 2:41 left, whatever the authority says, until released with null. Applied
 * where the store is published, once per write (#393): the capture scripts used to write the
 * phase back from inside a store subscription, which fought the real clock and set off React's
 * update limit (#185).
 */
export function holdPhaseForCaptures(phase: Phase | null, day = 3): void {
  if (phase === null) {
    held = null;
    return;
  }
  const now = gameStore.getState().tick * TICK_MS;
  held = {
    phase,
    clock: { phase, day, startedAtMs: now - 60_000, endsAtMs: now + 161_000, days: 10 },
  };
  gameStore.setState({ phase, phaseClock: held.clock });
}

/** `patch` with the held phase and clock in place of the authority's, and nothing else changed. */
function withHeldPhase(
  patch: Partial<ClientGameState>,
  state: ClientGameState,
): Partial<ClientGameState> {
  if (!held || (!('phase' in patch) && !('phaseClock' in patch))) return patch;
  const out = { ...patch };
  if ('phase' in out) {
    if (state.phase === held.phase) delete out.phase;
    else out.phase = held.phase;
  }
  if ('phaseClock' in out) {
    if (state.phaseClock === held.clock) delete out.phaseClock;
    else out.phaseClock = held.clock;
  }
  return out;
}

/** The fields of `patch` whose values differ (by identity) from `state`. */
export function changedSlices(
  state: ClientGameState,
  patch: Partial<ClientGameState>,
): Partial<ClientGameState> {
  const out: Partial<ClientGameState> = {};
  for (const key of Object.keys(patch) as (keyof ClientGameState)[]) {
    if (!Object.is(state[key], patch[key])) (out as Record<string, unknown>)[key] = patch[key];
  }
  return out;
}

const eventListeners = new Set<(events: readonly SimEvent[]) => void>();

/**
 * Hear every batch of domain events as it arrives, after the store has been updated (feature
 * stores that keep their own state from events, e.g. resource nodes and interactions, #34).
 * Returns the unsubscribe function.
 */
export function onGameEvents(listener: (events: readonly SimEvent[]) => void): () => void {
  eventListeners.add(listener);
  return () => eventListeners.delete(listener);
}

/**
 * Transport layer: append domain events for the UI. The local player's own inventory,
 * equipment and XP events also replace the `inventory`, `equipment`, `stats` and `progression`
 * slices.
 */
export function publishEvents(events: readonly SimEvent[]): void {
  if (events.length === 0) return;
  publishToStore(events);
  const call = () => callEach('game events', eventListeners, events);
  if (batch === null) call();
  else heldCalls.push(call);
}

function publishToStore(events: readonly SimEvent[]): void {
  write((s) => withHeldPhase(eventsPatch(s, events), s));
}

function eventsPatch(s: ClientGameState, events: readonly SimEvent[]): Partial<ClientGameState> {
  const patch: Partial<ClientGameState> = {
    recentEvents: [...s.recentEvents, ...events].slice(-MAX_RECENT_EVENTS),
  };
  for (const e of events) {
    // The day/night clock is public: every PHASE_SYNC / PHASE_CHANGED updates it (#29).
    const clock = phaseClockOf(e);
    if (clock) patch.phaseClock = clock;
    // The camp stash is shared: everyone hears every change (#38).
    if (e.type === 'STASH_CHANGED') {
      patch.stash = {
        id: e.entityId,
        position: e.position,
        radius: e.radius,
        inventory: e.inventory,
      };
      continue;
    }
    // Packs are public, so teammates can find them (#42).
    if (e.type === 'PACK_CHANGED') {
      const packs = { ...(patch.packs ?? s.packs) };
      if (e.pack) packs[e.packId] = e.pack;
      else delete packs[e.packId];
      patch.packs = packs;
      continue;
    }
    // Inventory and equipment events are private (`audience`): the authority sends a client
    // only its own player's, so they are mine even before WELCOME has been published.
    const mine = e.audience !== undefined || ('entityId' in e && e.entityId === s.localEntityId);
    if (!mine) continue;
    if (e.type === 'EXHAUSTION_CHANGED') {
      patch.exhausted = e.exhausted;
      continue;
    }
    if (e.type === 'ENTITY_DAMAGED') {
      // Where the attacker stood as the blow landed, for the hit's direction (#337).
      const from = e.sourceId === null ? undefined : s.entities[e.sourceId]?.transform;
      patch.lastHit = {
        seq: ((patch.lastHit ?? s.lastHit)?.seq ?? 0) + 1,
        amount: e.amount,
        health: e.health ?? null,
        blocked: e.blocked ?? false,
        at: typeof performance === 'undefined' ? Date.now() : performance.now(),
        source: from ? { x: from.x, z: from.z } : null,
      };
      continue;
    }
    if (e.type === 'INVENTORY_CHANGED') patch.inventory = e.inventory;
    else if (e.type === 'EQUIPMENT_CHANGED') {
      patch.equipment = e.equipment;
      patch.stats = e.stats;
    } else if (e.type === 'XP_CHANGED') {
      patch.progression = e.progression;
      if (e.source !== 'SYNC' && e.source !== 'START') {
        const seq = (patch.lastXpGain ?? s.lastXpGain)?.seq ?? 0;
        patch.lastXpGain = {
          seq: seq + 1,
          source: e.source,
          gained: e.gained,
          multiplier: e.multiplier,
          levelsGained: e.levelsGained,
          level: e.progression.level,
        };
      }
    }
  }
  return patch;
}

/** Transport layer: an intent was answered. Refusals are kept for UI feedback. */
export function publishIntentResult(result: IntentResultMessage): void {
  if (!result.ok) write({ lastRefusal: result });
}

export function resetGameState(): void {
  gameStore.setState(INITIAL_GAME_STATE, true);
}

/** React hook: select a slice of game state. */
export function useGameState<T>(selector: (state: ClientGameState) => T): T {
  return useStore(gameStore, selector);
}

/** Selector helpers. */
export const selectLocalPlayer = (s: ClientGameState): EntityState | undefined =>
  s.localEntityId === null ? undefined : s.entities[s.localEntityId];

export const selectPlayerCount = (s: ClientGameState): number =>
  Object.values(s.entities).filter((e) => e.kind === 'PLAYER').length;
