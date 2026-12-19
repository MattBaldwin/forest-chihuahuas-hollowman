import { appearancePresets } from '@fch/content';
import { DEFAULT_APPEARANCE, type Appearance } from '@fch/protocol';
import { gameContent } from '../content';

/** The look for a preset ID; the default look if the ID is unknown (e.g. removed content). */
export function presetAppearance(id: string | null): Appearance {
  const preset = id ? appearancePresets(gameContent()).find((p) => p.id === id) : undefined;
  return preset?.appearance ?? DEFAULT_APPEARANCE;
}
