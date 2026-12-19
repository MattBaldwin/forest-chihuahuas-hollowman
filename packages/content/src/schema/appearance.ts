import {
  AGE_BANDS,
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

/**
 * A player's look. The same shape as `Appearance` in `@fch/protocol` (which carries it over the
 * network); this schema validates authored content such as presets.
 */
export const Appearance = z.object({
  ageBand: AgeBand,
  bodyType: z.enum(BODY_TYPES),
  /** Standing height in metres. */
  height: z.number().min(MIN_HEIGHT_M).max(MAX_HEIGHT_M),
  skinTone: HexColor,
  face: z
    .number()
    .int()
    .min(0)
    .max(FACE_VARIANTS - 1),
  hair: z.object({ style: z.enum(HAIR_STYLES), color: HexColor }),
  facialHair: z.object({ style: z.enum(FACIAL_HAIR_STYLES), color: HexColor }),
  clothing: z.object({
    top: z.enum(TOP_STYLES),
    bottom: z.enum(BOTTOM_STYLES),
    footwear: z.enum(FOOTWEAR_STYLES),
  }),
  colors: z.object({ primary: HexColor, secondary: HexColor, accent: HexColor }),
});
export type Appearance = z.infer<typeof Appearance>;

// Compile-time guard: the schema and the protocol type must describe the same data.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const sameShape: Same<Appearance, ProtocolAppearance> = true;
void sameShape;
