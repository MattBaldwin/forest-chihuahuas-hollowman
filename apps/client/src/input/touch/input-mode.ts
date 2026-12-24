/**
 * Which kind of pointer the player is using right now (#219): touch controls show only for a
 * finger, and switch off live the moment a mouse is used (an iPad with a trackpad, a touchscreen
 * laptop), and back on at the next touch.
 */
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';
import { touchPrimary } from '../../engine/touch';

export type InputMode = 'TOUCH' | 'MOUSE';

export const inputModeStore = createStore<{ mode: InputMode }>()(() => ({
  mode: touchPrimary() ? 'TOUCH' : 'MOUSE',
}));

export function setInputMode(mode: InputMode): void {
  if (inputModeStore.getState().mode !== mode) inputModeStore.setState({ mode });
}

/** The mode a pointer event implies, or null for one that says nothing (no movement). */
export function modeForPointer(
  pointerType: string,
  type: string,
  movementX = 0,
  movementY = 0,
): InputMode | null {
  if (pointerType === 'touch' || pointerType === 'pen') return 'TOUCH';
  if (pointerType !== 'mouse') return null;
  // A mouse "appears" when it moves or clicks; a still cursor says nothing.
  if (type === 'pointermove' && movementX === 0 && movementY === 0) return null;
  return 'MOUSE';
}

let watching = false;

/** Start following the pointer (idempotent; the listeners last for the page's life). */
export function watchInputMode(win: Window = window): void {
  if (watching) return;
  watching = true;
  const onPointer = (e: PointerEvent) => {
    const mode = modeForPointer(e.pointerType, e.type, e.movementX, e.movementY);
    if (mode) setInputMode(mode);
  };
  win.addEventListener('pointerdown', onPointer, { capture: true, passive: true });
  win.addEventListener('pointermove', onPointer, { capture: true, passive: true });
  const coarse = win.matchMedia?.('(pointer: coarse)');
  coarse?.addEventListener?.('change', (e) => setInputMode(e.matches ? 'TOUCH' : 'MOUSE'));
}

export function useInputMode(): InputMode {
  return useStore(inputModeStore, (s) => s.mode);
}
