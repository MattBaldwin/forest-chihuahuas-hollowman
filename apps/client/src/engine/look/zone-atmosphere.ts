import type { ZoneAtmosphere } from '@fch/content';
import { Color, SRGBColorSpace } from 'three';
import { PALETTE } from '../palette';
import { hexToRgb, type LookSettings, type Rgb } from './look-settings';

/**
 * Pure helpers that turn zone atmosphere content and the time of night into look settings.
 * Presentation only: nothing here decides anything the game rules read.
 */

/** Zone air blends over this distance either side of a ring boundary, in metres. */
export const ZONE_AIR_BLEND = 40;

/** One ring's outer edge and its atmosphere (zones sorted from the camp outwards). */
export interface AirBand {
  outerRadius: number;
  atmosphere: ZoneAtmosphere;
}

/** Zone atmosphere at a point, blended across ring boundaries. */
export interface AirSample {
  /** sRGB 0..1, already normalised to the look-dev fog's luminance (see `fogHue`). */
  fogColor: Rgb;
  fogDensity: number;
  fogHeightFalloff: number;
  fogBrightness: number;
  cloudCover: number;
  moonlight: number;
}

const smooth = (t: number) => t * t * (3 - 2 * t);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Relative luminance of a linear colour. */
const luminance = (c: Color) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;

/**
 * The fog colour for a zone swatch: the swatch's hue and saturation at the luminance of the
 * palette fog token, so `fogBrightness` alone sets how bright the fog is (1 = the signed-off
 * camp fog from #108) and the hue alone tells the player which ring they are in.
 */
export function fogHue(hex: string): Rgb {
  const reference = luminance(new Color().setStyle(PALETTE.fog, SRGBColorSpace));
  const c = new Color().setStyle(hex, SRGBColorSpace);
  const l = luminance(c);
  if (l > 0) c.multiplyScalar(reference / l);
  const out = { r: 0, g: 0, b: 0 };
  c.getRGB(out, SRGBColorSpace);
  return { r: Math.min(1, out.r), g: Math.min(1, out.g), b: Math.min(1, out.b) };
}

function toSample(a: ZoneAtmosphere): AirSample {
  return {
    fogColor: fogHue(a.fogColor),
    fogDensity: a.fogDensity,
    fogHeightFalloff: a.fogHeightFalloff,
    fogBrightness: a.fogBrightness,
    cloudCover: a.cloudCover,
    moonlight: a.moonlight,
  };
}

/** A zeroed `AirSample`, to reuse as the `out` of `ZoneAir.at`. */
export function emptyAirSample(): AirSample {
  return {
    fogColor: { r: 0, g: 0, b: 0 },
    fogDensity: 0,
    fogHeightFalloff: 0,
    fogBrightness: 0,
    cloudCover: 0,
    moonlight: 0,
  };
}

/** Blend `a` towards `b` into `out` (which may be `a`). */
function mixSampleInto(a: AirSample, b: AirSample, t: number, out: AirSample): AirSample {
  out.fogColor.r = lerp(a.fogColor.r, b.fogColor.r, t);
  out.fogColor.g = lerp(a.fogColor.g, b.fogColor.g, t);
  out.fogColor.b = lerp(a.fogColor.b, b.fogColor.b, t);
  out.fogDensity = lerp(a.fogDensity, b.fogDensity, t);
  out.fogHeightFalloff = lerp(a.fogHeightFalloff, b.fogHeightFalloff, t);
  out.fogBrightness = lerp(a.fogBrightness, b.fogBrightness, t);
  out.cloudCover = lerp(a.cloudCover, b.cloudCover, t);
  out.moonlight = lerp(a.moonlight, b.moonlight, t);
  return out;
}

/**
 * Samples zone air by ring radius (distance from camp after the rings' boundary wobble). Each
 * ring's values hold in its interior and ease into the next ring's over `ZONE_AIR_BLEND` either
 * side of the boundary, so walking outwards the fog thickens and changes hue without a seam.
 */
export class ZoneAir {
  private readonly bands: { outerRadius: number; air: AirSample }[];

  constructor(bands: readonly AirBand[]) {
    if (bands.length === 0) throw new Error('ZoneAir needs at least one zone');
    this.bands = [...bands]
      .sort((a, b) => a.outerRadius - b.outerRadius)
      .map((b) => ({ outerRadius: b.outerRadius, air: toSample(b.atmosphere) }));
  }

  /** The air at a ring radius, written into `out` (pass one to reuse it every frame). */
  at(ringRadius: number, out: AirSample = emptyAirSample()): AirSample {
    mixSampleInto(this.bands[0]!.air, this.bands[0]!.air, 0, out);
    for (let i = 0; i < this.bands.length - 1; i++) {
      const edge = this.bands[i]!.outerRadius;
      if (ringRadius < edge - ZONE_AIR_BLEND) break;
      const t = Math.min(
        1,
        Math.max(0, (ringRadius - (edge - ZONE_AIR_BLEND)) / (2 * ZONE_AIR_BLEND)),
      );
      mixSampleInto(out, this.bands[i + 1]!.air, smooth(t), out);
    }
    return out;
  }
}

/** Times of night the sky draws (the day-night loop picks one; bible → Game structure). */
export const SKY_PHASES = ['DUSK', 'NIGHT', 'DAWN'] as const;
export type SkyPhase = (typeof SKY_PHASES)[number];

/** How a time of night changes the sky and light on top of the zone's air. */
export interface SkyPhaseLook {
  /** Strength of the horizon glow (0 = none). */
  twilight: number;
  twilightColor: Rgb;
  /** Radians from +X towards +Z: dusk glows in the west (-X), dawn in the east (+X). */
  twilightAzimuth: number;
  /** Multiplies the star field. */
  stars: number;
  /** Multiplies moonlight. */
  moon: number;
  /** Multiplies fog brightness (twilight fog catches a little more light). */
  fogBrightness: number;
}

/**
 * Agent's choice (#27): dusk is a muted ember band low in the west, dawn a cold pale band in
 * the east; both stay dark, desaturated and far under the fire (art direction: the sky is always
 * darker than anything the fire lights, and only fire is saturated).
 */
export const SKY_PHASE_LOOKS: Readonly<Record<SkyPhase, SkyPhaseLook>> = {
  DUSK: {
    twilight: 1,
    twilightColor: hexToRgb('#a8583a'),
    twilightAzimuth: Math.PI,
    stars: 0.35,
    moon: 0.7,
    fogBrightness: 1.25,
  },
  NIGHT: {
    twilight: 0,
    twilightColor: hexToRgb('#a8583a'),
    twilightAzimuth: Math.PI,
    stars: 1,
    moon: 1,
    fogBrightness: 1,
  },
  DAWN: {
    twilight: 0.85,
    twilightColor: hexToRgb('#7d93a8'),
    twilightAzimuth: 0,
    stars: 0.25,
    moon: 0.6,
    fogBrightness: 1.35,
  },
};

/**
 * Blend two sky phases (`t` 0 = `a`, 1 = `b`); the glow's hue and side switch at the midpoint.
 * Written into `out` (pass one to reuse it every frame; it must not be `a` or `b`).
 */
export function mixSkyPhase(
  a: SkyPhaseLook,
  b: SkyPhaseLook,
  t: number,
  out: SkyPhaseLook = { ...SKY_PHASE_LOOKS.NIGHT, twilightColor: { r: 0, g: 0, b: 0 } },
): SkyPhaseLook {
  const k = Math.min(1, Math.max(0, t));
  // Night has no glow, so take the hue and side from whichever end has one.
  const glow = a.twilight > 0 && (b.twilight === 0 || k < 0.5) ? a : b;
  out.twilight = lerp(a.twilight, b.twilight, k);
  out.twilightColor.r = glow.twilightColor.r;
  out.twilightColor.g = glow.twilightColor.g;
  out.twilightColor.b = glow.twilightColor.b;
  out.twilightAzimuth = glow.twilightAzimuth;
  out.stars = lerp(a.stars, b.stars, k);
  out.moon = lerp(a.moon, b.moon, k);
  out.fogBrightness = lerp(a.fogBrightness, b.fogBrightness, k);
  return out;
}

/**
 * Moonlight shadow strength at a distance from the fire: faint inside the light (warm light
 * dominates the camp), firming up through the treeline and fully defined out in the dark.
 */
export function moonShadowStrength(distanceFromFire: number, fireRadius: number): number {
  const near = fireRadius * 0.6;
  const far = fireRadius * 2.5;
  const t = Math.min(1, Math.max(0, (distanceFromFire - near) / Math.max(far - near, 1e-6)));
  return lerp(0.3, 1, smooth(t));
}

/**
 * Write the look for this frame into `out`: `base` (the signed-off look-dev values), with fog,
 * cloud and moonlight from the zone air, and sky glow and light from the time of night.
 * `out` must be a separate clone of `base`; only the fields below are overwritten.
 */
export function resolveLook(
  base: LookSettings,
  air: AirSample,
  phase: SkyPhaseLook,
  out: LookSettings,
): LookSettings {
  out.fog.density = air.fogDensity;
  out.fog.heightFalloff = air.fogHeightFalloff;
  out.fog.brightness = base.fog.brightness * air.fogBrightness * phase.fogBrightness;
  out.fog.color.r = air.fogColor.r;
  out.fog.color.g = air.fogColor.g;
  out.fog.color.b = air.fogColor.b;
  out.sky.cloudCover = air.cloudCover;
  out.sky.stars = base.sky.stars * phase.stars;
  out.sky.twilight = phase.twilight;
  out.sky.twilightColor.r = phase.twilightColor.r;
  out.sky.twilightColor.g = phase.twilightColor.g;
  out.sky.twilightColor.b = phase.twilightColor.b;
  out.sky.twilightAzimuth = phase.twilightAzimuth;
  out.moon.intensity = base.moon.intensity * air.moonlight * phase.moon;
  return out;
}
