import { requestPause } from '../../../state/game-store';
import { viewStore } from '../../../state/view-store';

/**
 * Open or close the inventory screen (#36). Opening frees the mouse (leaves pointer lock) and
 * pauses single player; multiplayer never pauses (`requestPause` is a no-op there), so the world
 * keeps going while one player sorts their pack.
 */
export function setInventoryOpen(
  open: boolean,
  doc: Document | undefined = globalThis.document,
): void {
  if (viewStore.getState().inventoryOpen === open) return;
  if (open && doc?.pointerLockElement) doc.exitPointerLock();
  viewStore.setState({ inventoryOpen: open });
  requestPause(open);
}

export function toggleInventory(): void {
  setInventoryOpen(!viewStore.getState().inventoryOpen);
}

/** Whether a key event comes from a text field (where `I` is typing, not a shortcut). */
export function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || typeof el.tagName !== 'string') return false;
  return el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName);
}
