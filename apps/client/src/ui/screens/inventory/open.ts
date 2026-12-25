import type { SimEvent } from '@fch/protocol';
import { gameStore, requestPause } from '../../../state/game-store';
import { viewStore } from '../../../state/view-store';

/**
 * Open or close the inventory screen (#36). Opening frees the mouse (leaves pointer lock) and
 * pauses single player; multiplayer never pauses (`requestPause` is a no-op there), so the world
 * keeps going while one player sorts their pack. Closing it also closes the camp stash view.
 */
export function setInventoryOpen(
  open: boolean,
  doc: Document | undefined = globalThis.document,
): void {
  if (viewStore.getState().inventoryOpen === open) return;
  if (open && doc?.pointerLockElement) doc.exitPointerLock();
  viewStore.setState(open ? { inventoryOpen: true } : { inventoryOpen: false, stashOpen: false });
  requestPause(open);
}

export function toggleInventory(): void {
  setInventoryOpen(!viewStore.getState().inventoryOpen);
}

/**
 * The authority let the local player open the camp stash (#38, `STASH_OPENED`): show the
 * inventory screen with the stash beside the pack.
 */
export function openStash(doc: Document | undefined = globalThis.document): void {
  viewStore.setState({ stashOpen: true });
  setInventoryOpen(true, doc);
}

/** Open the stash view when the authority says this player opened it (an `onGameEvents` listener). */
export function receiveStashEvents(events: readonly SimEvent[]): void {
  const me = gameStore.getState().localEntityId;
  if (events.some((e) => e.type === 'STASH_OPENED' && e.entityId === me)) openStash();
}

/** Back to the plain inventory (the player walked away from the stash). */
export function closeStash(): void {
  if (viewStore.getState().stashOpen) viewStore.setState({ stashOpen: false });
}

/** Whether a key event comes from a text field (where `I` is typing, not a shortcut). */
export function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || typeof el.tagName !== 'string') return false;
  return el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName);
}
