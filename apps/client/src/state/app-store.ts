import type { Appearance } from '@fch/protocol';
import { createStore } from 'zustand/vanilla';
import { presetAppearance } from '../characters/presets';
import type { ImpactEffectLevel } from '../combat-fx/impact-feel';
import type { QualityLevel } from '../engine/quality';
import type { PointerOwner, SceneId } from '../scenes/types';

export interface Settings {
  quality: QualityLevel;
  /**
   * True once the player has picked a quality preset in settings. Until then `quality` is only
   * the default this machine started on (Low on a software renderer, #178) and is re-decided at
   * every launch.
   */
  qualityChosen: boolean;
  /** The player closed the "no GPU acceleration" notice (#178); it does not come back. */
  softwareNoticeDismissed: boolean;
  /** Radians of camera rotation per pixel of mouse movement, × 1000. */
  mouseSensitivity: number;
  invertY: boolean;
  /** The name other players see (free text, trimmed and length-limited by the server). */
  displayName: string;
  /** The player's look, from the character builder. Sent when joining or starting a game. */
  appearance: Appearance;
  /** The `appearance-preset` the look was last set from; null once a field is edited by hand. */
  appearancePreset: string | null;
  /**
   * Comfort option (bible → Fear, default off): minimal blood, no dismemberment and a fade for
   * every entity (#40, art direction → Gore rules).
   */
  reduceGore: boolean;
  /** Camera shake and hit-stop in combat (#40): full, reduced or off. */
  impactEffects: ImpactEffectLevel;
}

export const DEFAULT_APPEARANCE_PRESET = 'appearance-preset.camp-counselor';

/**
 * The 18+ content warning (#93, bible Non-Negotiable #8). `GATE`: first launch, the player must
 * confirm they are 18 or older before anything else. `DECLINED`: they said they are not; a polite
 * exit screen. `REVIEW`: re-opened from settings after confirming. `NONE`: not shown.
 */
export type ContentWarningView = 'NONE' | 'GATE' | 'DECLINED' | 'REVIEW';

export interface AppState {
  scene: SceneId;
  contentWarning: ContentWarningView;
  /** The privacy notice (#244) is open, over whatever screen opened it. */
  privacyNotice: boolean;
  pointer: PointerOwner;
  /** True while a scene transition is loading. */
  loading: boolean;
  /** The scene that is loading, while `loading` (#353: what the loading line says). */
  loadingTo: SceneId | null;
  /** A game code to pre-fill in the join flow (from `/join/:code`). */
  joinCode: string | null;
  settings: Settings;
  /** A message for the main menu, e.g. why joining failed. Cleared when dismissed. */
  notice: string | null;
  /**
   * The game started on Low because WebGL runs on a software rasterizer (#178): the menu shows a
   * one-line notice until the player closes it or picks a preset.
   */
  softwareRenderer: boolean;
  /** The params the active scene was entered with (e.g. where the builder returns to). */
  sceneParams: Readonly<Record<string, unknown>>;
}

export interface AppActions {
  /** Request a scene change. Wired to the SceneManager at boot. */
  goTo(scene: SceneId, params?: Record<string, unknown>): void;
  setJoinCode(code: string | null): void;
  setNotice(notice: string | null): void;
  updateSettings(patch: Partial<Settings>): void;
  /**
   * Answer the content warning: confirmed 18+ (closes it), not (the exit screen), or null to go
   * back from the exit screen to the question (a misclick).
   */
  answerContentWarning(adult: boolean | null): void;
  /** Show the content warning again (from settings), or close it once confirmed. */
  reviewContentWarning(open: boolean): void;
  /** Open or close the privacy notice (#244): from the menu's settings or the lobby. */
  showPrivacyNotice(open: boolean): void;
}

export const DEFAULT_SETTINGS: Settings = {
  quality: 'MEDIUM',
  qualityChosen: false,
  softwareNoticeDismissed: false,
  mouseSensitivity: 2.2,
  invertY: false,
  displayName: '',
  appearance: presetAppearance(DEFAULT_APPEARANCE_PRESET),
  appearancePreset: DEFAULT_APPEARANCE_PRESET,
  reduceGore: false,
  impactEffects: 'FULL',
};

export type AppStore = ReturnType<typeof createAppStore>;

export function createAppStore(initial: Partial<AppState> = {}) {
  return createStore<AppState & AppActions>()((set) => ({
    scene: 'MENU',
    contentWarning: 'NONE',
    privacyNotice: false,
    pointer: 'UI',
    loading: false,
    loadingTo: null,
    joinCode: null,
    notice: null,
    softwareRenderer: false,
    sceneParams: {},
    settings: DEFAULT_SETTINGS,
    ...initial,
    goTo: () => {
      throw new Error('appStore.goTo called before the scene manager was bound');
    },
    setJoinCode: (joinCode) => set({ joinCode }),
    setNotice: (notice) => set({ notice }),
    updateSettings: (patch) => set((s) => ({ settings: { ...s.settings, ...patch } })),
    answerContentWarning: (adult) =>
      set((s) =>
        s.contentWarning === 'GATE' || s.contentWarning === 'DECLINED'
          ? { contentWarning: adult === null ? 'GATE' : adult ? 'NONE' : 'DECLINED' }
          : {},
      ),
    reviewContentWarning: (open) =>
      set((s) =>
        s.contentWarning === 'NONE' || s.contentWarning === 'REVIEW'
          ? { contentWarning: open ? 'REVIEW' : 'NONE' }
          : {},
      ),
    showPrivacyNotice: (open) => set({ privacyNotice: open }),
  }));
}
