/**
 * Player appearance: plain data carried in join options and snapshots, so every client renders
 * every player the same way. `@fch/content` validates presets against the same shape (zod), and
 * `sanitizeAppearance` cleans untrusted input from clients.
 *
 * Style lists are agent's choice; renderers map each style to modular meshes where the rig has
 * them. Never branch game rules on these values; gore treatment comes from the content-defined
 * gore policy for the age band (bible Non-Negotiable #8).
 */

/** Bible → Players. `TEEN` is 13–17. */
export const AGE_BANDS = ['TEEN', 'YOUNG_ADULT', 'ADULT', 'MIDDLE_AGED', 'ELDERLY'] as const;
export type AgeBand = (typeof AGE_BANDS)[number];

/**
 * Male or female base body (owner decision, issue #136). Labelled "Male" / "Female" in the
 * builder. Every other option (hair, facial hair, clothing, colours, height, build, age band) is
 * available on either frame: nothing is filtered or locked by it.
 */
export const BODY_FRAMES = ['MASCULINE', 'FEMININE'] as const;
export type BodyFrame = (typeof BODY_FRAMES)[number];

export const BODY_TYPES = ['SLIGHT', 'AVERAGE', 'STURDY', 'HEAVY'] as const;
export type BodyType = (typeof BODY_TYPES)[number];

export const HAIR_STYLES = ['NONE', 'BUZZ', 'SHORT', 'MESSY', 'PONYTAIL', 'BUN', 'LONG'] as const;
export type HairStyle = (typeof HAIR_STYLES)[number];

export const FACIAL_HAIR_STYLES = ['NONE', 'STUBBLE', 'MUSTACHE', 'BEARD', 'FULL_BEARD'] as const;
export type FacialHairStyle = (typeof FACIAL_HAIR_STYLES)[number];

export const TOP_STYLES = [
  'TSHIRT',
  'FLANNEL',
  'HOODIE',
  'RAIN_JACKET',
  'VEST',
  'SWEATER',
] as const;
export type TopStyle = (typeof TOP_STYLES)[number];

export const BOTTOM_STYLES = [
  'JEANS',
  'CARGO_PANTS',
  'SHORTS',
  'HIKING_PANTS',
  'OVERALLS',
] as const;
export type BottomStyle = (typeof BOTTOM_STYLES)[number];

export const FOOTWEAR_STYLES = ['SNEAKERS', 'HIKING_BOOTS', 'RUBBER_BOOTS', 'WORK_BOOTS'] as const;
export type FootwearStyle = (typeof FOOTWEAR_STYLES)[number];

/** Face variants are numbered 0..FACE_VARIANTS-1; rigs map them to morph targets. */
export const FACE_VARIANTS = 6;

/** Standing height in metres. */
export const MIN_HEIGHT_M = 1.45;
export const MAX_HEIGHT_M = 2.0;

/** `#rrggbb`, lowercase. */
export type HexColor = string;
export const HEX_COLOR_PATTERN = /^#[0-9a-f]{6}$/;

export interface Appearance {
  bodyFrame: BodyFrame;
  ageBand: AgeBand;
  bodyType: BodyType;
  height: number;
  skinTone: HexColor;
  face: number;
  hair: { style: HairStyle; color: HexColor };
  facialHair: { style: FacialHairStyle; color: HexColor };
  clothing: { top: TopStyle; bottom: BottomStyle; footwear: FootwearStyle };
  /** Clothing colours: main garment, second garment, small details. */
  colors: { primary: HexColor; secondary: HexColor; accent: HexColor };
}

/** Used when a client sends no (or unusable) appearance. */
export const DEFAULT_APPEARANCE: Readonly<Appearance> = {
  // Looks saved before body frames existed all rendered on the male base mesh, so a missing
  // frame keeps them looking the same.
  bodyFrame: 'MASCULINE',
  ageBand: 'ADULT',
  bodyType: 'AVERAGE',
  height: 1.75,
  skinTone: '#c68c63',
  face: 0,
  hair: { style: 'SHORT', color: '#3b2a1e' },
  facialHair: { style: 'NONE', color: '#3b2a1e' },
  clothing: { top: 'FLANNEL', bottom: 'JEANS', footwear: 'HIKING_BOOTS' },
  colors: { primary: '#7a3b2e', secondary: '#2f3b4a', accent: '#c9a25a' },
};

function pick<T extends string>(list: readonly T[], value: unknown, fallback: T): T {
  return (list as readonly unknown[]).includes(value) ? (value as T) : fallback;
}

function color(value: unknown, fallback: HexColor): HexColor {
  if (typeof value !== 'string') return fallback;
  const lower = value.toLowerCase();
  return HEX_COLOR_PATTERN.test(lower) ? lower : fallback;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

/**
 * Clean an untrusted appearance (join options): every field that is missing or invalid takes
 * the default's value, so the result is always a valid `Appearance`.
 */
export function sanitizeAppearance(
  raw: unknown,
  base: Appearance = DEFAULT_APPEARANCE,
): Appearance {
  const r = record(raw);
  const hair = record(r.hair);
  const facialHair = record(r.facialHair);
  const clothing = record(r.clothing);
  const colors = record(r.colors);
  const height =
    typeof r.height === 'number' && Number.isFinite(r.height)
      ? Math.min(MAX_HEIGHT_M, Math.max(MIN_HEIGHT_M, r.height))
      : base.height;
  const face =
    Number.isInteger(r.face) && (r.face as number) >= 0 && (r.face as number) < FACE_VARIANTS
      ? (r.face as number)
      : base.face;
  return {
    bodyFrame: pick(BODY_FRAMES, r.bodyFrame, base.bodyFrame),
    ageBand: pick(AGE_BANDS, r.ageBand, base.ageBand),
    bodyType: pick(BODY_TYPES, r.bodyType, base.bodyType),
    height,
    skinTone: color(r.skinTone, base.skinTone),
    face,
    hair: {
      style: pick(HAIR_STYLES, hair.style, base.hair.style),
      color: color(hair.color, base.hair.color),
    },
    facialHair: {
      style: pick(FACIAL_HAIR_STYLES, facialHair.style, base.facialHair.style),
      color: color(facialHair.color, base.facialHair.color),
    },
    clothing: {
      top: pick(TOP_STYLES, clothing.top, base.clothing.top),
      bottom: pick(BOTTOM_STYLES, clothing.bottom, base.clothing.bottom),
      footwear: pick(FOOTWEAR_STYLES, clothing.footwear, base.clothing.footwear),
    },
    colors: {
      primary: color(colors.primary, base.colors.primary),
      secondary: color(colors.secondary, base.colors.secondary),
      accent: color(colors.accent, base.colors.accent),
    },
  };
}
