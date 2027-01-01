import type { Vector3 } from 'three';
import { Color, SRGBColorSpace } from 'three';
import { MOON_DIRECTION } from '../../engine/look/night-sky';
import { SCRIPT, type Script, SUN_DIRECTION } from './script';

type ColorKey = { [K in keyof Script]: Script[K] extends string ? K : never }[keyof Script];
type ValueKey = Exclude<keyof Script, ColorKey>;
const COLORS = (Object.keys(SCRIPT.day) as (keyof Script)[]).filter(
  (k): k is ColorKey => typeof SCRIPT.day[k] === 'string',
);
const VALUES = (Object.keys(SCRIPT.day) as (keyof Script)[]).filter(
  (k): k is ValueKey => typeof SCRIPT.day[k] === 'number',
);

/** The light at one moment, ready to be drawn. */
export type Moment = Record<ColorKey, Color> &
  Record<ValueKey, number> & {
    /** How much of the day is left (1 day .. 0 night). */
    day: number;
    /** How much of the moon shows. */
    moon: number;
    /** Where the one light comes from. */
    from: Vector3;
  };

/** One stop on the way through dusk or dawn. */
export interface Stop extends Partial<Script> {
  /** Share of the phase that is over (0..1). */
  at: number;
  /** Between the night's script (0) and the day's (1): whatever the stop does not name itself. */
  day: number;
  /** The sun's height over the horizon, as a sine. Without it the light is where the moon is. */
  up?: number;
  moon?: number;
}

const SCRATCH = new Color();
const srgb = (hex: string, out = new Color()) => out.setStyle(hex, SRGBColorSpace);

export function moment(s: Stop): Moment {
  const { day, night } = SCRIPT;
  const out = { day: s.day, moon: s.moon ?? 0, from: MOON_DIRECTION.clone().normalize() } as Moment;
  for (const k of COLORS)
    out[k] = s[k] ? srgb(s[k]) : srgb(night[k]).lerp(srgb(day[k], SCRATCH), s.day);
  for (const k of VALUES) out[k] = s[k] ?? night[k] + (day[k] - night[k]) * s.day;
  if (s.up !== undefined) {
    // The sun sinks where it stands: the same bearing, lower.
    const flat = Math.sqrt(1 - s.up * s.up) / Math.hypot(SUN_DIRECTION.x, SUN_DIRECTION.z);
    out.from.set(SUN_DIRECTION.x * flat, s.up, SUN_DIRECTION.z * flat);
  }
  return out;
}

/** `a` turning into `b` (`k` 0..1), into `out`, which may be either. */
export function blend(a: Moment, b: Moment, k: number, out: Moment): Moment {
  for (const c of COLORS) out[c].lerpColors(a[c], b[c], k);
  for (const v of VALUES) out[v] = a[v] + (b[v] - a[v]) * k;
  out.day = a.day + (b.day - a.day) * k;
  out.moon = a.moon + (b.moon - a.moon) * k;
  out.from.lerpVectors(a.from, b.from, k).normalize();
  return out;
}

export const copyMoment = (from: Moment, to: Moment): Moment => blend(from, from, 0, to);
