import type { AppStore, ContentWarningView } from './app-store';

/** localStorage key holding the player's 18+ confirmation (#93). */
export const AGE_CONFIRMATION_KEY = 'fch.age-confirmed.v1';

/** Whether this browser has confirmed 18+. Storage that throws (private mode) reads as no. */
export function loadAgeConfirmed(storage: () => Storage = () => localStorage): boolean {
  try {
    return storage().getItem(AGE_CONFIRMATION_KEY) === 'true';
  } catch {
    return false;
  }
}

/** Remember the confirmation. If storage is unavailable it lasts for this page only. */
export function saveAgeConfirmed(storage: () => Storage = () => localStorage): void {
  try {
    storage().setItem(AGE_CONFIRMATION_KEY, 'true');
  } catch {
    // Private mode or storage disabled: the warning shows again on the next visit.
  }
}

/** The content warning to show at launch. */
export function initialContentWarning(confirmed: boolean): ContentWarningView {
  return confirmed ? 'NONE' : 'GATE';
}

/**
 * Persist the confirmation when the player gives it, and resolve once the gate is passed
 * (immediately if it already was). Anything that would take the player past the menu on its
 * own, such as resuming a game after a reload, waits for this.
 */
export function bindAgeGate(store: AppStore, save: () => void = saveAgeConfirmed): Promise<void> {
  const passed = () => {
    const view = store.getState().contentWarning;
    return view === 'NONE' || view === 'REVIEW';
  };
  if (passed()) return Promise.resolve();
  return new Promise((resolve) => {
    const unsubscribe = store.subscribe(() => {
      if (!passed()) return;
      unsubscribe();
      save();
      resolve();
    });
  });
}
