import { COLOR_TEMPERATURES } from '../palette';
import type { GradeParams } from './grade';

/**
 * The tunable look of a night scene: fog, lights and post-processing. The
 * look-dev scene (#108) tunes these; DEFAULT_LOOK holds the signed-off values
 * that the atmosphere (#27) and lighting (#28) issues build on.
 */
export interface LookSettings {
  fog: {
    /** Exponential density at ground level (per metre). */
    density: number;
    /** How fast fog thins with height (per metre above `baseHeight`). */
    heightFalloff: number;
    baseHeight: number;
    /** Brightness of the moonlit fog colour (multiplies the palette fog token). */
    brightness: number;
    /** How strongly fog turns amber inside the fire's light radius (0..1). */
    fireTint: number;
  };
  moon: {
    kelvin: number;
    intensity: number;
    skyIntensity: number;
    /** How much a cloud over the moon dims the moonlight (0 none .. 1 fully). */
    cloudShade: number;
  };
  sky: {
    /** Fraction of the sky under cloud (0 clear .. 1 overcast). */
    cloudCover: number;
    /** Cloud drift speed (sky-plane units per second). */
    cloudSpeed: number;
    stars: number;
    /** Moon disc brightness (kept under the bloom threshold). */
    moonBrightness: number;
    /** Brightness of the band above the treeline, relative to the fog colour. */
    horizon: number;
  };
  fire: { kelvin: number; intensity: number; radius: number; flicker: number; emberGlow: number };
  flashlight: { intensity: number; angleDeg: number; range: number; dust: number };
  post: {
    bloomIntensity: number;
    bloomThreshold: number;
    grain: number;
    vignette: number;
    /** Chromatic aberration offset during the jump-scare preview burst. */
    scareAberration: number;
    exposure: number;
    grade: GradeParams;
  };
}

export const DEFAULT_LOOK: LookSettings = {
  fog: { density: 0.04, heightFalloff: 0.3, baseHeight: 0, brightness: 0.085, fireTint: 0.85 },
  moon: {
    kelvin: COLOR_TEMPERATURES.moonlight,
    intensity: 0.9,
    skyIntensity: 0.08,
    cloudShade: 0.65,
  },
  sky: { cloudCover: 0.55, cloudSpeed: 0.012, stars: 1, moonBrightness: 0.7, horizon: 1 },
  fire: { kelvin: COLOR_TEMPERATURES.fire, intensity: 22, radius: 9, flicker: 1, emberGlow: 6 },
  flashlight: { intensity: 2000, angleDeg: 16, range: 30, dust: 0.6 },
  post: {
    bloomIntensity: 0.9,
    bloomThreshold: 0.85,
    grain: 0.09,
    vignette: 0.55,
    scareAberration: 0.006,
    exposure: 1.1,
    grade: {
      shadowTint: { r: -0.005, g: 0.018, b: 0.03 },
      highlightTint: { r: 1.06, g: 1.0, b: 0.9 },
      saturation: 0.85,
      contrast: 1.08,
    },
  },
};

type Json = Record<string, unknown>;

/**
 * Merge a (possibly partial) JSON export onto `base`. Unknown keys and values
 * of the wrong type are ignored, so an old export never breaks the scene.
 */
export function mergeLook(base: LookSettings, patch: unknown): LookSettings {
  const merge = (b: Json, p: unknown): Json => {
    const out: Json = { ...b };
    if (typeof p !== 'object' || p === null) return out;
    for (const [k, v] of Object.entries(p as Json)) {
      if (!(k in b)) continue;
      const cur = b[k];
      if (typeof cur === 'number' && typeof v === 'number' && Number.isFinite(v)) out[k] = v;
      else if (typeof cur === 'object' && cur !== null) out[k] = merge(cur as Json, v);
    }
    return out;
  };
  return merge(base as unknown as Json, patch) as unknown as LookSettings;
}

export function cloneLook(look: LookSettings): LookSettings {
  return structuredClone(look);
}
