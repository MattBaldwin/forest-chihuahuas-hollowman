/**
 * Client-only view state the HUD needs from the render side (camera/input),
 * which is not game state and never comes from the sim.
 */
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';

export interface ViewState {
  pointerLocked: boolean;
  aiming: boolean;
  /** The inventory screen is open (#36). */
  inventoryOpen: boolean;
  /** The inventory screen shows the camp stash beside the pack (#38). Only while it is open. */
  stashOpen: boolean;
  /** The XP bar is showing (#296 round 3): the touch chat feed sits below it meanwhile. */
  xpShown: boolean;
}

export const INITIAL_VIEW_STATE: ViewState = {
  pointerLocked: false,
  aiming: false,
  inventoryOpen: false,
  stashOpen: false,
  xpShown: false,
};

export const viewStore = createStore<ViewState>()(() => INITIAL_VIEW_STATE);

export function useViewState<T>(selector: (s: ViewState) => T): T {
  return useStore(viewStore, selector);
}
