/**
 * Touch-control settings (#219): stick size and opacity, look sensitivity and the left-handed
 * mirror. Kept apart from the main `Settings` (and their storage key), so the settings screen
 * restyle (#213) and this issue never edit the same lines; Invert Y stays the shared setting.
 */
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';

export interface TouchSettings {
  /** The stick's size as a multiple of the default (1 = 112 pt across). */
  stickScale: number;
  /** Opacity of the stick and buttons at rest, 0.2–1. */
  opacity: number;
  /** Look sensitivity as a multiple of `TOUCH_LOOK_RADIANS_PER_PT`. */
  lookSensitivity: number;
  /** Mirror the layout: stick on the right, buttons on the left. */
  leftHanded: boolean;
}

export const DEFAULT_TOUCH_SETTINGS: TouchSettings = {
  stickScale: 1,
  opacity: 0.7,
  lookSensitivity: 1,
  leftHanded: false,
};

/** Each numeric setting's range, for the sliders and for clamping stored values. */
export const TOUCH_SETTING_RANGES = {
  stickScale: { min: 0.75, max: 1.5, step: 0.05 },
  opacity: { min: 0.2, max: 1, step: 0.05 },
  lookSensitivity: { min: 0.3, max: 3, step: 0.05 },
} as const;

const KEY = 'fch.touch.v1';

function clampTo(value: unknown, range: { min: number; max: number }, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(range.max, Math.max(range.min, value));
}

/** Read stored touch settings, ignoring anything malformed. */
export function parseTouchSettings(raw: string | null): TouchSettings {
  if (!raw) return DEFAULT_TOUCH_SETTINGS;
  try {
    const v = JSON.parse(raw) as Partial<TouchSettings>;
    const d = DEFAULT_TOUCH_SETTINGS;
    const r = TOUCH_SETTING_RANGES;
    return {
      stickScale: clampTo(v.stickScale, r.stickScale, d.stickScale),
      opacity: clampTo(v.opacity, r.opacity, d.opacity),
      lookSensitivity: clampTo(v.lookSensitivity, r.lookSensitivity, d.lookSensitivity),
      leftHanded: typeof v.leftHanded === 'boolean' ? v.leftHanded : d.leftHanded,
    };
  } catch {
    return DEFAULT_TOUCH_SETTINGS;
  }
}

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export const touchSettingsStore = createStore<TouchSettings>()(() =>
  parseTouchSettings(storage()?.getItem(KEY) ?? null),
);

touchSettingsStore.subscribe((s) => {
  try {
    storage()?.setItem(KEY, JSON.stringify(s));
  } catch {
    // Private browsing or a full quota: the settings still apply for this visit.
  }
});

export function updateTouchSettings(patch: Partial<TouchSettings>): void {
  touchSettingsStore.setState(patch);
}

export function useTouchSettings<T>(selector: (s: TouchSettings) => T): T {
  return useStore(touchSettingsStore, selector);
}
