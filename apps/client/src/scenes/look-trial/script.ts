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
    sunPower: 3.1,
    sky: '#5486b8',
    bounce: '#2b4c52',
    skyPower: 1.25,
    hazeNear: '#071722',
    hazeFar: '#38728a',
    hazeDistance: 72,
    hazeMax: 0.68,
    glow: '#9fd0ff',
    glowPower: 0.12,
    dark: '#020a10',
    zenith: '#071a33',
    horizon: '#4d8a9c',
    cloudLit: '#3d6f8e',
    cloudShade: '#123048',
    mist: '#86b4bf',
    mistPower: 0.6,
  },
};

/** Where the light comes from: a low, late sun by day, the game's own moon at night. */
export const SUN_DIRECTION = new Vector3(-0.5, 0.43, -0.72).normalize();

/** Daylight at which what burns begins to show, and at which it is at its full strength. */
export const EVE = { none: 0.9, all: 0.34 } as const;
/** A torch in the hand adds nothing to a sky that is still bright: it comes after the lamps. */
const TORCH = { none: 0.2, all: 0 } as const;
const comes = (daylight: number, o: { none: number; all: number }) => {
  const t = Math.min(1, Math.max(0, (daylight - o.all) / (o.none - o.all)));
  return 1 - t * t * (3 - 2 * t);
};
/** How strong fires and lamps are (0 by day .. 1). The shaders have the same (`ltEve`). */
export const evening = (daylight: number): number => comes(daylight, EVE);
/** How strong the players' torches are (0 by day .. 1). */
export const torchlight = (daylight: number): number => comes(daylight, TORCH) ** 2;
