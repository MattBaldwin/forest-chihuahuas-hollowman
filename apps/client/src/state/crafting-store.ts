/**
 * Crafting (#307): the recipes the local player knows, as the authority last said
 * (`RECIPES_KNOWN`). `known` is null until the first full sync, and stays null in a game without
 * crafting (the authority never sends one), so the crafting screen only appears where crafting is
 * on. The client never decides what is known or what a craft makes (bible Non-Negotiable #3).
 */
import type { SimEvent } from '@fch/protocol';
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';
import { gameStore, onGameEvents } from './game-store';

export interface CraftingState {
  /** The ids of the recipes the player knows; null when this game has no crafting (yet). */
  known: ReadonlySet<string> | null;
  /** Recipes learnt since the screen last showed them (marked new there). */
  fresh: ReadonlySet<string>;
  /**
   * Whether the authority says the player stands where campfire recipes are made
   * (`CRAFT_PLACE`, #362). False until it says so: a campfire recipe is never shown ready on a
   * guess.
   */
  atCampfire: boolean;
}

export const INITIAL_CRAFTING_STATE: CraftingState = {
  known: null,
  fresh: new Set(),
  atCampfire: false,
};

export const craftingStore = createStore<CraftingState>()(() => INITIAL_CRAFTING_STATE);

export function useCraftingState<T>(selector: (s: CraftingState) => T): T {
  return useStore(craftingStore, selector);
}

/** Apply the authority's events (exported for tests; installed on the game store below). */
export function receiveCraftingEvents(events: readonly SimEvent[]): void {
  const me = gameStore.getState().localEntityId;
  let { known, fresh, atCampfire } = craftingStore.getState();
  let changed = false;
  for (const e of events) {
    if (e.type === 'CRAFT_PLACE' && e.entityId === me) {
      changed ||= e.atCampfire !== atCampfire;
      atCampfire = e.atCampfire;
      continue;
    }
    if (e.type !== 'RECIPES_KNOWN' || e.entityId !== me) continue;
    known = new Set(e.recipeIds);
    fresh = e.full ? new Set() : new Set([...fresh, ...e.learned]);
    changed = true;
  }
  if (changed) craftingStore.setState({ known, fresh, atCampfire });
}

/** The screen showed these recipes: they are no longer new. */
export function markRecipesSeen(): void {
  if (craftingStore.getState().fresh.size) craftingStore.setState({ fresh: new Set() });
}

/** Forget everything (leaving a game). */
export function resetCraftingState(): void {
  craftingStore.setState(INITIAL_CRAFTING_STATE, true);
}

onGameEvents(receiveCraftingEvents);
