/**
 * Whether the local player's attack is waiting for stamina (#310), for the attack button's cue.
 * Told every frame by the scene, from the predicted fighter; only a change reaches the HUD.
 */
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';

const store = createStore(() => ({ waiting: false }));

export function setAttackWaiting(waiting: boolean): void {
  if (store.getState().waiting !== waiting) store.setState({ waiting });
}

export const attackWaiting = (): boolean => store.getState().waiting;

export const useAttackWaiting = (): boolean => useStore(store, (s) => s.waiting);
