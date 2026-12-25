import type { ZoneAtmosphere, ZoneDaylight } from '@fch/content';
import { PHASES, type Phase } from '@fch/protocol';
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
  /** The same place by day. */
  day: DaySample;
}

/** `ZoneDaylight` with its colours as sRGB 0..1. */
export type DaySample = Omit<ZoneDaylight, 'hazeColor' | 'sunColor'> & { haze: Rgb; sunColor: Rgb };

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
    day: { ...a.day, haze: hexToRgb(a.day.hazeColor), sunColor: hexToRgb(a.day.sunColor) },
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
    day: {
      haze: { r: 0, g: 0, b: 0 },
      hazeDistance: 0,
      fog: 0,
      sunColor: { r: 0, g: 0, b: 0 },
      sun: 0,
      sky: 0,
      cloudCover: 0,
      shade: 0,
      saturation: 0,
      shafts: 0,
    },
  };
}

function mixRgbInto(a: Rgb, b: Rgb, t: number, out: Rgb): void {
  out.r = lerp(a.r, b.r, t);
  out.g = lerp(a.g, b.g, t);
  out.b = lerp(a.b, b.b, t);
}

function mixDayInto(a: DaySample, b: DaySample, t: number, out: DaySample): void {
  // Field by field: writing through computed keys makes V8 box every number, every frame.
  // On its own for the same reason: inside `mixSampleInto` it is too big for V8 to inline `lerp`.
  out.hazeDistance = lerp(a.hazeDistance, b.hazeDistance, t);
  out.fog = lerp(a.fog, b.fog, t);
  out.sun = lerp(a.sun, b.sun, t);
  out.sky = lerp(a.sky, b.sky, t);
  out.cloudCover = lerp(a.cloudCover, b.cloudCover, t);
  out.shade = lerp(a.shade, b.shade, t);
  out.saturation = lerp(a.saturation, b.saturation, t);
  out.shafts = lerp(a.shafts, b.shafts, t);
  mixRgbInto(a.haze, b.haze, t, out.haze);
  mixRgbInto(a.sunColor, b.sunColor, t, out.sunColor);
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
  mixDayInto(a.day, b.day, t, out.day);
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

/** The phases the sky draws: every phase of the day/night loop (bible → Game structure). */
export const SKY_PHASES = PHASES;
export type SkyPhase = Phase;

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
  /**
   * How much of the overcast daylight there is (0 = night .. 1 = day): the sky's colours, the
   * key light's colour temperature (moonlight to cloud-filtered daylight) and hiding the moon.
   */
  daylight: number;
  /** Multiplies the sky (hemisphere) light that keeps shadows from going black. */
  skyLight: number;
}

/** Sunlight, relative to the night's moonlight (`moon` multiplier). */
const DAY_KEY = 8;
/** Fog brightness at day, relative to the moonlit fog (pale, but still under the fire). */
const DAY_FOG = 5;
/** Sky (hemisphere) light at day, relative to the night's. */
const DAY_SKY_LIGHT = 22.7;
/** How far daylight pulls the fog towards a neutral grey (0 keeps the ring's hue). */
const DAY_FOG_GREY = 0.55;
/** How much of a flashlight sunlight drowns: a torch hardly shows by day. */
const DAY_FLASHLIGHT_DROP = 0.92;
/** How much of the fire's amber in the fog daylight washes out. */
const DAY_FIRE_TINT_DROP = 0.75;
/** How much a cloud crossing the sun dims it (the moon's is 0.65). */
const DAY_CLOUD_SHADE = 0.35;
/** Daylight's grade: true blacks (the dark places stay dark) and unforced highlights. */
const DAY_CONTRAST = 1.1;
/** Grade steps while the light eases (each new grade bakes a lookup table). */
const GRADE_STEPS = 16;

/**
 * Agent's choice (#27): dusk is a muted ember band low in the west, dawn a cold pale band in
 * the east; both stay dark, desaturated and far under the fire (art direction: the sky is always
 * darker than anything the fire lights, and only fire is saturated).
 */
export const SKY_PHASE_LOOKS: Readonly<Record<SkyPhase, SkyPhaseLook>> = {
  /**
   * Clear late-summer daylight (owner direction, #259): sun through the leaves, blue sky, air you
   * can see through. No fog wall: distance pales by depth (`look.day`), and the dread sits in the
   * shade under thick canopy instead.
   */
  DAY: {
    twilight: 0,
    twilightColor: hexToRgb('#7d93a8'),
    twilightAzimuth: 0,
    stars: 0,
    moon: DAY_KEY,
    fogBrightness: DAY_FOG,
    daylight: 1,
    skyLight: DAY_SKY_LIGHT,
  },
  DUSK: {
    twilight: 1,
    twilightColor: hexToRgb('#a8583a'),
    twilightAzimuth: Math.PI,
    stars: 0.35,
    moon: 0.7,
    fogBrightness: 1.25,
    daylight: 0,
    skyLight: 1,
  },
  NIGHT: {
    twilight: 0,
    twilightColor: hexToRgb('#a8583a'),
    twilightAzimuth: Math.PI,
    stars: 1,
    moon: 1,
    fogBrightness: 1,
    daylight: 0,
    skyLight: 1,
  },
  DAWN: {
    twilight: 0.85,
    twilightColor: hexToRgb('#7d93a8'),
    twilightAzimuth: 0,
    stars: 0.25,
    moon: 0.6,
    fogBrightness: 1.35,
    daylight: 0,
    skyLight: 1,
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
  out.daylight = lerp(a.daylight, b.daylight, k);
  out.skyLight = lerp(a.skyLight, b.skyLight, k);
  return out;
}

/** How much of each phase's ambience plays (0..1 each, summing to 1). */
export type PhaseAmbience = Record<Phase, number>;

/**
 * Each phase's share of the ambience while easing from `from` to `to` (`t` 0..1, the same
 * linear ease the sky uses), written into `out`. The audio system (#75) crossfades by it.
 */
export function phaseAmbience(
  from: Phase,
  to: Phase,
  t: number,
  out: PhaseAmbience = { DAY: 0, DUSK: 0, NIGHT: 0, DAWN: 0 },
): PhaseAmbience {
  const k = Math.min(1, Math.max(0, t));
  for (const p of PHASES) out[p] = 0;
  out[from] += 1 - k;
  out[to] += k;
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

/** The daytime half of `resolveLook`: haze, sun and canopy shade, and the zone's own colour. */
function resolveDay(base: LookSettings, day: DaySample, d: number, out: LookSettings): void {
  out.day.haze.r = day.haze.r;
  out.day.haze.g = day.haze.g;
  out.day.haze.b = day.haze.b;
  out.day.hazeDistance = day.hazeDistance;
  out.day.sunColor.r = day.sunColor.r;
  out.day.sunColor.g = day.sunColor.g;
  out.day.sunColor.b = day.sunColor.b;
  out.day.sunGlow = base.day.sunGlow * day.sun;
  out.day.shade = day.shade;
  out.day.shafts = day.shafts * d;
  // The night's cold, desaturated grade gives way to the zone's own colour.
  const g = Math.round(d * GRADE_STEPS) / GRADE_STEPS;
  const grade = out.post.grade;
  const from = base.post.grade;
  grade.saturation = Math.round(lerp(from.saturation, day.saturation, g) * 50) / 50;
  if (g === 0) grade.saturation = from.saturation;
  grade.contrast = lerp(from.contrast, DAY_CONTRAST, g);
  grade.shadowTint.r = from.shadowTint.r * (1 - g);
  grade.highlightTint.r = lerp(from.highlightTint.r, 1, g);
  grade.shadowTint.g = from.shadowTint.g * (1 - g);
  grade.highlightTint.g = lerp(from.highlightTint.g, 1, g);
  grade.shadowTint.b = from.shadowTint.b * (1 - g);
  grade.highlightTint.b = lerp(from.highlightTint.b, 1, g);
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
  const d = phase.daylight;
  const day = air.day;
  // By day fog is a local thing: only what the zone leaves lying in the hollows.
  out.fog.density = air.fogDensity * lerp(1, day.fog, d);
  out.fog.heightFalloff = air.fogHeightFalloff;
  out.fog.brightness = base.fog.brightness * air.fogBrightness * phase.fogBrightness;
  // Overcast daylight greys the fog (keeping a hint of the ring's hue), and swamps the fire's
  // amber in it; at night both are exactly the zone's.
  const grey = phase.daylight * DAY_FOG_GREY;
  const neutral = (air.fogColor.r + air.fogColor.g + air.fogColor.b) / 3;
  out.fog.color.r = lerp(air.fogColor.r, neutral, grey);
  out.fog.color.g = lerp(air.fogColor.g, neutral, grey);
  out.fog.color.b = lerp(air.fogColor.b, neutral, grey);
  out.fog.fireTint = base.fog.fireTint * (1 - phase.daylight * DAY_FIRE_TINT_DROP);
  out.sky.cloudCover = lerp(air.cloudCover, day.cloudCover, d);
  out.sky.stars = base.sky.stars * phase.stars;
  out.sky.twilight = phase.twilight;
  out.sky.twilightColor.r = phase.twilightColor.r;
  out.sky.twilightColor.g = phase.twilightColor.g;
  out.sky.twilightColor.b = phase.twilightColor.b;
  out.sky.twilightAzimuth = phase.twilightAzimuth;
  out.moon.intensity = base.moon.intensity * lerp(air.moonlight, day.sun, d) * phase.moon;
  out.moon.kelvin = base.moon.kelvin;
  out.moon.skyIntensity = base.moon.skyIntensity * phase.skyLight * lerp(1, day.sky, d);
  out.moon.cloudShade = lerp(base.moon.cloudShade, DAY_CLOUD_SHADE, phase.daylight);
  const torch = 1 - phase.daylight * DAY_FLASHLIGHT_DROP;
  out.flashlight.intensity = base.flashlight.intensity * torch;
  out.flashlight.upright.intensity = base.flashlight.upright.intensity * torch;
  out.flashlight.beam = base.flashlight.beam * torch;
  out.sky.moonBrightness = base.sky.moonBrightness * (1 - phase.daylight);
  out.sky.daylight = phase.daylight;
  resolveDay(base, day, d, out);
  return out;
}
