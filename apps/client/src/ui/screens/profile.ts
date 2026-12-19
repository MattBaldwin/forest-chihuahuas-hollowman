import { appearancePresets, resolveText } from '@fch/content';
import type { AgeBand, Appearance } from '@fch/protocol';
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
  /** The preset's name alone. */
  name: string;
  /** Name and age band, for lists. */
  label: string;
  description: string;
}

/** The appearance presets for the character picker, in content order. */
export function presetOptions(): PresetOption[] {
  return appearancePresets(gameContent()).map((p) => ({
    id: p.id,
    name: resolveText(p.name),
    label: `${resolveText(p.name)} (${AGE_BAND_LABELS[p.appearance.ageBand]})`,
    description: resolveText(p.description),
  }));
}

/** Scene params describing the local player, from their settings. */
export function profileParams(settings: Settings): { displayName: string; appearance: Appearance } {
  return {
    displayName: settings.displayName,
    appearance: settings.appearance,
  };
}
