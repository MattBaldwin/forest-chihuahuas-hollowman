import { Vector3 } from 'three';

/** The trial's colour script (#315): one value per knob for day and for night, sRGB colours. */
export interface Script {
  sun: string;
  sunPower: number;
  sky: string;
  bounce: string;
  skyPower: number;
  /** Air: nearby haze, far haze, metres for it to build, most it covers, glow towards the light. */
  hazeNear: string;
  hazeFar: string;
  hazeDistance: number;
  hazeMax: number;
  glow: string;
  glowPower: number;
  /** What the dark places sink into. */
  dark: string;
  zenith: string;
  horizon: string;
  cloudLit: string;
  cloudShade: string;
  mist: string;
  mistPower: number;
}

export const SCRIPT: Readonly<Record<'day' | 'night', Script>> = {
  day: {
    sun: '#ffd08a',
    sunPower: 5.2,
    sky: '#a9d0c6',
    bounce: '#8a9a5c',
    skyPower: 2.25,
    hazeNear: '#46767c',
    hazeFar: '#a9b8a6',
    hazeDistance: 125,
    hazeMax: 0.82,
    glow: '#ffdc9a',
    glowPower: 0.55,
    dark: '#08241f',
    zenith: '#3a7fb4',
    horizon: '#cfd8c4',
    cloudLit: '#e9ddc2',
    cloudShade: '#8a9ea2',
    mist: '#dfe7c8',
    mistPower: 0.1,
  },
  night: {
    sun: '#8fc0ff',
    sunPower: 2.8,
    sky: '#5486b8',
    bounce: '#2b4c52',
    skyPower: 1.15,
    hazeNear: '#071722',
    hazeFar: '#284e61',
    hazeDistance: 72,
    hazeMax: 0.68,
    glow: '#9fd0ff',
    glowPower: 0.12,
    dark: '#020a10',
    zenith: '#05121f',
    horizon: '#2c5868',
    cloudLit: '#274a60',
    cloudShade: '#0c2030',
    mist: '#86b4bf',
    mistPower: 0.6,
  },
};

/** Where the light comes from: a low, late sun by day, the game's own moon at night. */
export const SUN_DIRECTION = new Vector3(-0.5, 0.43, -0.72).normalize();

/** Daylight at which what burns begins to show, and at which it is at its full strength. */
const EVE = { none: 0.9, all: 0.1 } as const;
/** A torch in the hand adds nothing to a sky that is still bright: it comes after the lamps. */
const TORCH = { none: 0.2, all: 0 } as const;
const comes = (daylight: number, o: { none: number; all: number }) => {
  const t = Math.min(1, Math.max(0, (daylight - o.all) / (o.none - o.all)));
  return 1 - t * t * (3 - 2 * t);
};
/**
 * From this much daylight on they gain slower, and get there only with the night: while a sun is up
 * its shadows on the camp's earth must not drown in the fire's light, nor the earth grow brighter.
 */
const SLOWS = 0.574;
const LAG = { at: SLOWS, lit: comes(SLOWS, EVE), bend: 1.4 } as const;
/**
 * How strong fires and lamps are (0 by day .. 1; `ltEve` in the shaders). Everything that burns is
 * lit before the light goes: from then on only the sky gets darker.
 */
export const evening = (daylight: number): number =>
  daylight > LAG.at
    ? comes(daylight, EVE)
    : LAG.lit + (1 - LAG.lit) * (1 - daylight / LAG.at) ** LAG.bend;
/** How strong the players' torches are (0 by day .. 1). */
export const torchlight = (daylight: number): number => comes(daylight, TORCH) ** 2;
/** How far the night's own cool light has come (`ltCold`): none of it while the sun is still warm. */
export const cold = (daylight: number): number => comes(daylight, { none: 0.5, all: 0.06 });
