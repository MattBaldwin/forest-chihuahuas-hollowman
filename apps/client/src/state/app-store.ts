import { createStore } from 'zustand/vanilla';
import type { QualityLevel } from '../engine/quality';
import type { PointerOwner, SceneId } from '../scenes/types';

export interface Settings {
  quality: QualityLevel;
  /** Radians of camera rotation per pixel of mouse movement, × 1000. */
  mouseSensitivity: number;
  invertY: boolean;
  /** The name other players see (free text, trimmed and length-limited by the server). */
  displayName: string;
  /** The chosen `appearance-preset` content ID (until the character builder exists). */
  appearancePreset: string;
}

export interface AppState {
  scene: SceneId;
  pointer: PointerOwner;
  /** True while a scene transition is loading. */
  loading: boolean;
  /** A game code to pre-fill in the join flow (from `/join/:code`). */
  joinCode: string | null;
  settings: Settings;
  /** A message for the main menu, e.g. why joining failed. Cleared when dismissed. */
  notice: string | null;
}

export interface AppActions {
  /** Request a scene change. Wired to the SceneManager at boot. */
  goTo(scene: SceneId, params?: Record<string, unknown>): void;
  setJoinCode(code: string | null): void;
  setNotice(notice: string | null): void;
  updateSettings(patch: Partial<Settings>): void;
}

export const DEFAULT_SETTINGS: Settings = {
  quality: 'MEDIUM',
  mouseSensitivity: 2.2,
  invertY: false,
  displayName: '',
  appearancePreset: 'appearance-preset.camp-counselor',
};

export type AppStore = ReturnType<typeof createAppStore>;

export function createAppStore(initial: Partial<AppState> = {}) {
  return createStore<AppState & AppActions>()((set) => ({
    scene: 'MENU',
    pointer: 'UI',
    loading: false,
    joinCode: null,
    notice: null,
    settings: DEFAULT_SETTINGS,
    ...initial,
    goTo: () => {
      throw new Error('appStore.goTo called before the scene manager was bound');
    },
    setJoinCode: (joinCode) => set({ joinCode }),
    setNotice: (notice) => set({ notice }),
    updateSettings: (patch) => set((s) => ({ settings: { ...s.settings, ...patch } })),
  }));
}
