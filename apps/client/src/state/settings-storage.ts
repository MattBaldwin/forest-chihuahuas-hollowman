import { DEFAULT_APPEARANCE, MAX_DISPLAY_NAME_LENGTH, sanitizeAppearance } from '@fch/protocol';
import { presetAppearance } from '../characters/presets';
import { IMPACT_EFFECT_LEVELS } from '../combat-fx/impact-feel';
import { DEFAULT_QUALITY, QUALITY_LEVELS } from '../engine/quality';
import { DEFAULT_SETTINGS, type Settings } from './app-store';

const KEY = 'fch.settings.v1';

/** Read settings from localStorage, ignoring anything malformed. */
export function parseSettings(raw: string | null): Settings {
  if (!raw) return DEFAULT_SETTINGS;
  try {
    const value = JSON.parse(raw) as Partial<Settings>;
    const validQuality = (QUALITY_LEVELS as readonly string[]).includes(value.quality as string);
    return {
      quality: validQuality ? (value.quality as Settings['quality']) : DEFAULT_SETTINGS.quality,
      qualityChosen: qualityChosen(value, validQuality),
      softwareNoticeDismissed: value.softwareNoticeDismissed === true,
      mouseSensitivity:
        typeof value.mouseSensitivity === 'number' && Number.isFinite(value.mouseSensitivity)
          ? value.mouseSensitivity
          : DEFAULT_SETTINGS.mouseSensitivity,
      invertY: typeof value.invertY === 'boolean' ? value.invertY : DEFAULT_SETTINGS.invertY,
      displayName:
        typeof value.displayName === 'string'
          ? value.displayName.slice(0, MAX_DISPLAY_NAME_LENGTH)
          : DEFAULT_SETTINGS.displayName,
      reduceGore: value.reduceGore === true,
      impactEffects: (IMPACT_EFFECT_LEVELS as readonly unknown[]).includes(value.impactEffects)
        ? (value.impactEffects as Settings['impactEffects'])
        : DEFAULT_SETTINGS.impactEffects,
      ...parseLook(value),
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

/**
 * Whether the saved quality is the player's own choice (#178). Settings saved before the flag
 * existed stored the default (Medium) whenever anything else changed, so there only a level other
 * than the default counts as chosen.
 */
function qualityChosen(value: Partial<Settings>, validQuality: boolean): boolean {
  if (!validQuality) return false;
  if (typeof value.qualityChosen === 'boolean') return value.qualityChosen;
  return value.quality !== DEFAULT_QUALITY;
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
