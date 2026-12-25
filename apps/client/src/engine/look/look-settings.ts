import { COLOR_TEMPERATURES, PALETTE } from '../palette';
import type { GradeParams } from './grade';

/** A colour as sRGB channels in 0..1 (numbers, so look JSON exports merge like any value). */
export interface Rgb {
  r: number;
  g: number;
  b: number;
}

/** sRGB 0..1 channels of a `#rrggbb` colour. */
export function hexToRgb(hex: string): Rgb {
  const n = Number.parseInt(hex.slice(1), 16);
  return { r: ((n >> 16) & 255) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255 };
}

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
    /** Hue of the moonlit fog, sRGB 0..1 (the palette fog token by default; zones override it). */
    color: Rgb;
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
    /** Dusk or dawn glow low on the horizon (0 = full night). Stays under the bloom threshold. */
    twilight: number;
    /** Hue of the twilight glow, sRGB 0..1. */
    twilightColor: Rgb;
    /** Compass direction of the glow, radians from +X towards +Z (dusk west, dawn east). */
    twilightAzimuth: number;
    /** Daylight in the sky (0 = night .. 1 = day; set by the day/night phase, #29). */
    daylight: number;
  };
  /** Clear daytime air and the forest's own light and shade (all of it fades out with `daylight`). */
  day: {
    /** What distance fades into, sRGB 0..1, and how bright it is. */
    haze: Rgb;
    hazeBrightness: number;
    /** Metres of air at which about two thirds of a thing's colour is lost. */
    hazeDistance: number;
    sunColor: Rgb;
    /** Sunlight scattered into the haze when looking towards the sun. */
    sunGlow: number;
    /** How dark closed canopy makes the ground under it (0..1). */
    shade: number;
    /** Strength of the sun shafts. */
    shafts: number;
  };
  fire: { kelvin: number; intensity: number; radius: number; flicker: number; emberGlow: number };
  /**
   * The flashlight. `beam` scales the static volumetric-looking cone (0 hides it). There are no
   * dust motes: owner feedback on #132 asks for a clean beam with nothing moving inside it.
   */
  flashlight: {
    intensity: number;
    angleDeg: number;
    range: number;
    beam: number;
    /**
     * The viewer's own beam on a phone held upright (#273), blended in by how far the camera rig
     * is towards portrait. Aimed only about 4° down at the crosshair's point some 18 m ahead, the
     * beam grazes the ground. A gentler fall-off (`decay`, 1.6 otherwise) lights a figure at
     * 10–12 m better. Less source intensity keeps the near pool as bright as it was, and a
     * slightly wider cone spills light back towards the feet. Landscape keeps the values above.
     */
    upright: { intensity: number; angleDeg: number; decay: number };
  };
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
  fog: {
    density: 0.04,
    heightFalloff: 0.3,
    baseHeight: 0,
    brightness: 0.085,
    fireTint: 0.85,
    color: hexToRgb(PALETTE.fog),
  },
  moon: {
    kelvin: COLOR_TEMPERATURES.moonlight,
    intensity: 0.9,
    skyIntensity: 0.12,
    cloudShade: 0.65,
  },
  sky: {
    cloudCover: 0.55,
    cloudSpeed: 0.012,
    stars: 1,
    moonBrightness: 0.7,
    horizon: 1,
    twilight: 0,
    twilightColor: hexToRgb(PALETTE.ember),
    twilightAzimuth: Math.PI,
    daylight: 0,
  },
  day: {
    haze: hexToRgb('#8fa88c'),
    hazeBrightness: 0.75,
    hazeDistance: 230,
    sunColor: hexToRgb('#ffe3ae'),
    sunGlow: 0.35,
    shade: 0.9,
    shafts: 0,
  },
  fire: { kelvin: COLOR_TEMPERATURES.fire, intensity: 22, radius: 9, flicker: 1, emberGlow: 6 },
  flashlight: {
    intensity: 2000,
    angleDeg: 16,
    range: 30,
    beam: 1,
    upright: { intensity: 1100, angleDeg: 19, decay: 1.2 },
  },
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
