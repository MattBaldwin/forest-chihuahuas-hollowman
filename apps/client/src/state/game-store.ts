/**
 * The UI's typed bridge to the game. UI code reads game state through
 * `useGameState(selector)` and sends player requests with `dispatchIntent()`.
 * It never imports `@fch/sim` (lint-enforced): state arrives here from the
 * transport (snapshots), and intents leave through it, so single player and
 * multiplayer look identical to the UI.
 */
import type { EntityId, EntityState, Intent, LobbyState, Phase, SimEvent } from '@fch/protocol';
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';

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
  phase: Phase;
  entities: Readonly<Record<EntityId, EntityState>>;
  /** Most recent domain events, newest last (bounded). */
  recentEvents: readonly SimEvent[];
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
  entities: {},
  recentEvents: [],
};

export const gameStore = createStore<ClientGameState>()(() => INITIAL_GAME_STATE);

let sink: IntentSink | null = null;

/** Transport layer: connect (or disconnect with null) the intent sink. */
export function bindIntentSink(next: IntentSink | null): void {
  sink = next;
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
  if (Object.keys(patch).length > 0) gameStore.setState(patch);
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

/** Transport layer: append domain events for the UI. */
export function publishEvents(events: readonly SimEvent[]): void {
  if (events.length === 0) return;
  gameStore.setState((s) => ({
    recentEvents: [...s.recentEvents, ...events].slice(-MAX_RECENT_EVENTS),
  }));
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
