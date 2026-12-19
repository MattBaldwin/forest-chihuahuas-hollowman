import { createContext, useContext } from 'react';
import { useStore } from 'zustand';
import type { AppActions, AppState, AppStore } from '../state/app-store';

export const AppStoreContext = createContext<AppStore | null>(null);

/** Select from the app store (scene, settings, join code, actions). */
export function useApp<T>(selector: (state: AppState & AppActions) => T): T {
  const store = useContext(AppStoreContext);
  if (!store) throw new Error('useApp must be used inside <AppStoreContext.Provider>');
  return useStore(store, selector);
}
