import { appearancePresets, resolveText } from '@fch/content';
import { DEFAULT_APPEARANCE, type AgeBand, type Appearance } from '@fch/protocol';
import { gameContent } from '../../content';
import type { Settings } from '../../state/app-store';

export const AGE_BAND_LABELS: Readonly<Record<AgeBand, string>> = {
  TEEN: 'Teen',
  YOUNG_ADULT: 'Young adult',
  ADULT: 'Adult',
  MIDDLE_AGED: 'Middle-aged',
  ELDERLY: 'Elderly',
};

export interface PresetOption {
  id: string;
  label: string;
  description: string;
}

/** The appearance presets for the character picker, in content order. */
export function presetOptions(): PresetOption[] {
  return appearancePresets(gameContent()).map((p) => ({
    id: p.id,
    label: `${resolveText(p.name)} (${AGE_BAND_LABELS[p.appearance.ageBand]})`,
    description: resolveText(p.description),
  }));
}

/** The look for a preset ID; the default look if the ID is unknown (e.g. removed content). */
export function presetAppearance(id: string): Appearance {
  const preset = appearancePresets(gameContent()).find((p) => p.id === id);
  return preset?.appearance ?? DEFAULT_APPEARANCE;
}

/** Scene params describing the local player, from their settings. */
export function profileParams(settings: Settings): { displayName: string; appearance: Appearance } {
  return {
    displayName: settings.displayName,
    appearance: presetAppearance(settings.appearancePreset),
  };
}
