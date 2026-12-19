/**
 * Colour tokens from the art direction (docs/design/art-direction.html, "Palette").
 * Defined once here for the renderer; `src/ui/tokens.css` mirrors them for the UI.
 * Nothing in the world is saturated unless it is fire, an eye, blood or rarity.
 */
export const PALETTE = {
  night: '#090c10',
  pine: '#121a20',
  farPine: '#1b2633',
  fog: '#8a99a6',
  moonlight: '#c9d8e6',
  ember: '#ff7a2f',
  flameCore: '#ffc45c',
  blood: '#9b1616',
  /** The Hollowman's eyes (and hollowed eyes): his only point of light. */
  hollowEyes: '#c4d48a',
  george: '#7ecce8',
  chihuahuaTan: '#c8956c',
  chihuahuaBrown: '#7d5738',
} as const;

export type PaletteToken = keyof typeof PALETTE;

/** Rarity colours: item frames, collar glow and loot beams only. */
export const RARITY_COLORS = {
  NORMAL: '#b8b2a7',
  UNCOMMON: '#6fbf73',
  RARE: '#4aa3df',
  EPIC: '#a46be0',
  LEGENDARY: '#f2b33d',
} as const;

/** Light colour temperatures (Kelvin) from the two-light rule. */
export const COLOR_TEMPERATURES = {
  moonlight: 8000,
  fire: 1900,
} as const;

/**
 * Approximate sRGB colour (0..1 per channel) of a black body at `kelvin`
 * (Tanner Helland's fit; good from 1000 K to 40000 K).
 */
export function kelvinToRgb(kelvin: number): { r: number; g: number; b: number } {
  const t = Math.min(40000, Math.max(1000, kelvin)) / 100;
  const clamp = (v: number) => Math.min(255, Math.max(0, v)) / 255;
  const r = t <= 66 ? 255 : 329.698727446 * Math.pow(t - 60, -0.1332047592);
  const g =
    t <= 66
      ? 99.4708025861 * Math.log(t) - 161.1195681661
      : 288.1221695283 * Math.pow(t - 60, -0.0755148492);
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  return { r: clamp(r), g: clamp(g), b: clamp(b) };
}
