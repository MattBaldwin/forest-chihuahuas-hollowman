import { MAX_DISPLAY_NAME_LENGTH } from '@fch/protocol';
import { QUALITY_LEVELS } from '../engine/quality';
import { DEFAULT_SETTINGS, type Settings } from './app-store';

const KEY = 'fch.settings.v1';

/** Read settings from localStorage, ignoring anything malformed. */
export function parseSettings(raw: string | null): Settings {
  if (!raw) return DEFAULT_SETTINGS;
  try {
    const value = JSON.parse(raw) as Partial<Settings>;
    return {
      quality: (QUALITY_LEVELS as readonly string[]).includes(value.quality as string)
        ? (value.quality as Settings['quality'])
        : DEFAULT_SETTINGS.quality,
      mouseSensitivity:
        typeof value.mouseSensitivity === 'number' && Number.isFinite(value.mouseSensitivity)
          ? value.mouseSensitivity
          : DEFAULT_SETTINGS.mouseSensitivity,
      invertY: typeof value.invertY === 'boolean' ? value.invertY : DEFAULT_SETTINGS.invertY,
      displayName:
        typeof value.displayName === 'string'
          ? value.displayName.slice(0, MAX_DISPLAY_NAME_LENGTH)
          : DEFAULT_SETTINGS.displayName,
      // An unknown preset ID is harmless: it falls back to the default look when resolved.
      appearancePreset:
        typeof value.appearancePreset === 'string'
          ? value.appearancePreset
          : DEFAULT_SETTINGS.appearancePreset,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function loadSettings(): Settings {
  try {
    return parseSettings(localStorage.getItem(KEY));
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // Private mode or storage disabled: settings last for this session only.
  }
}
