/**
 * Whether something low overhead holds the local player crouched (#333), for the Crouch button.
 * Told every frame by the scene, from the predicted player; only a change reaches the HUD.
 */
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';

export const crouchCue = createStore(() => ({ held: false }));

export function setCrouchHeld(held: boolean): void {
  if (crouchCue.getState().held !== held) crouchCue.setState({ held });
}

export const useCrouchHeld = (): boolean => useStore(crouchCue, (s) => s.held);
