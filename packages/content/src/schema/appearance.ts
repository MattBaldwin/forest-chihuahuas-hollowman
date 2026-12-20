import {
  AGE_BANDS,
  BODY_FRAMES,
  BODY_TYPES,
  BOTTOM_STYLES,
  FACE_VARIANTS,
  FACIAL_HAIR_STYLES,
  FOOTWEAR_STYLES,
  HAIR_STYLES,
  HEX_COLOR_PATTERN,
  MAX_HEIGHT_M,
  MIN_HEIGHT_M,
  TOP_STYLES,
  type Appearance as ProtocolAppearance,
} from '@fch/protocol';
import { z } from 'zod';

/** Bible → Players: `TEEN` (13–17), `YOUNG_ADULT`, `ADULT`, `MIDDLE_AGED`, `ELDERLY`. */
export const AgeBand = z.enum(AGE_BANDS);
export type AgeBand = z.infer<typeof AgeBand>;

export const HexColor = z
  .string()
  .regex(HEX_COLOR_PATTERN, 'Colours are lowercase "#rrggbb", e.g. "#7a3b2e"');

/** A colour field: rendered as a swatch picker by the character builder. */
const color = (title: string, swatches?: readonly string[]) =>
  HexColor.meta({ title, control: 'color', ...(swatches ? { swatches } : {}) });

/**
 * Skin tones offered in the builder, very light to very deep (agent's choice; issue #136 asks
 * for at least 12, checked under firelight and moonlight in look-dev). Any other colour can still
 * be picked with the custom colour control.
 */
export const SKIN_TONE_SWATCHES = [
  '#fbe6d6',
  '#f5d3b8',
  '#f1c27d',
  '#e8b796',
  '#e0ac8a',
  '#d9a066',
  '#c68c63',
  '#a86b4c',
  '#8d5524',
  '#6f4e37',
  '#7b4a2d',
  '#58392a',
  '#45291b',
  '#2e1c14',
] as const;

/**
 * A player's look. The same shape as `Appearance` in `@fch/protocol` (which carries it over the
 * network); this schema validates authored content such as presets.
 *
 * Each field's `meta` (title, option labels, control) drives the character builder, which
 * generates its controls from this schema (`appearanceFields`): adding an option here adds it
 * to the builder.
 */
export const Appearance = z.object({
  bodyFrame: z.enum(BODY_FRAMES).meta({
    title: 'Body',
    labels: { MASCULINE: 'Male', FEMININE: 'Female' },
    control: 'toggle',
  }),
  ageBand: AgeBand.meta({
    title: 'Age',
    labels: {
      TEEN: 'Teen (13–17)',
      YOUNG_ADULT: 'Young adult',
      ADULT: 'Adult',
      MIDDLE_AGED: 'Middle-aged',
      ELDERLY: 'Elderly',
    },
  }),
  bodyType: z.enum(BODY_TYPES).meta({ title: 'Build' }),
  /** Standing height in metres. */
  height: z.number().min(MIN_HEIGHT_M).max(MAX_HEIGHT_M).meta({ title: 'Height', unit: 'm' }),
  skinTone: color('Skin tone', SKIN_TONE_SWATCHES),
  face: z
    .number()
    .int()
    .min(0)
    .max(FACE_VARIANTS - 1)
    .meta({ title: 'Face' }),
  hair: z
    .object({ style: z.enum(HAIR_STYLES).meta({ title: 'Style' }), color: color('Colour') })
    .meta({ title: 'Hair' }),
  facialHair: z
    .object({
      style: z.enum(FACIAL_HAIR_STYLES).meta({ title: 'Style' }),
      color: color('Colour'),
    })
    .meta({ title: 'Facial hair' }),
  clothing: z
    .object({
      top: z.enum(TOP_STYLES).meta({ title: 'Top', labels: { TSHIRT: 'T-shirt' } }),
      bottom: z.enum(BOTTOM_STYLES).meta({ title: 'Bottom' }),
      footwear: z.enum(FOOTWEAR_STYLES).meta({ title: 'Footwear' }),
    })
    .meta({ title: 'Clothing' }),
  colors: z
    .object({
      primary: color('Main'),
      secondary: color('Second'),
      accent: color('Accent'),
    })
    .meta({ title: 'Clothing colours' }),
});
export type Appearance = z.infer<typeof Appearance>;

// Compile-time guard: the schema and the protocol type must describe the same data.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const sameShape: Same<Appearance, ProtocolAppearance> = true;
void sameShape;
