import { DEFAULT_APPEARANCE, MAX_DISPLAY_NAME_LENGTH, sanitizeAppearance } from '@fch/protocol';
import { presetAppearance } from '../characters/presets';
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
      ...parseLook(value),
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

/**
 * The saved look. Settings from before the character builder hold only a preset ID: that
 * preset's look is used (an unknown ID falls back to the default look). A look saved before
 * body frames existed has no `bodyFrame`: it keeps the masculine frame it was built on, not
 * the default preset's frame.
 */
function parseLook(value: Partial<Settings>): Pick<Settings, 'appearance' | 'appearancePreset'> {
  const preset =
    typeof value.appearancePreset === 'string' || value.appearancePreset === null
      ? value.appearancePreset
      : DEFAULT_SETTINGS.appearancePreset;
  if (value.appearance && typeof value.appearance === 'object') {
    return {
      appearance: sanitizeAppearance(value.appearance, {
        ...DEFAULT_SETTINGS.appearance,
        bodyFrame: DEFAULT_APPEARANCE.bodyFrame,
      }),
      appearancePreset: preset,
    };
  }
  return { appearance: presetAppearance(preset), appearancePreset: preset };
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
