import { z } from 'zod';
import { defineContentType, type ContentOf } from '../registry';
import { Appearance } from '../schema/appearance';
import { LocalizableText } from '../schema/primitives';

/**
 * A ready-made player look (bible: about 8 presets plus a builder). The character builder
 * starts from a preset; players who skip it pick one.
 */
const AppearancePresetType = defineContentType(
  'appearance-preset',
  z.object({
    name: LocalizableText,
    /** One line for the picker. */
    description: LocalizableText,
    appearance: Appearance,
  }),
);
export default AppearancePresetType;
export type AppearancePresetDef = ContentOf<typeof AppearancePresetType>;
