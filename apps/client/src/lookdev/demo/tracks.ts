/**
 * Keyframe tracks for the demo director (#132). Pure functions, no three.js: the capture tool
 * and the tests import them as well as the director.
 */

/** `inOut` is a smoothstep, `linear` is linear, `hold` keeps the previous value until the key. */
export type Ease = 'linear' | 'inOut' | 'hold';

/** A keyframe at video time `t` (seconds). `ease` shapes the approach to this key. */
export interface Key<V> {
  t: number;
  v: V;
  ease?: Ease;
}

export type Track<V> = readonly Key<V>[];

function shape(u: number, ease: Ease): number {
  if (ease === 'hold') return 0;
  if (ease === 'linear') return u;
  return u * u * (3 - 2 * u);
}

function lerpValue<V>(a: V, b: V, u: number): V {
  if (typeof a === 'number' && typeof b === 'number') return (a + (b - a) * u) as V;
  if (typeof a === 'boolean' || typeof a === 'string') return (u >= 1 ? b : a) as V;
  if (Array.isArray(a) && Array.isArray(b))
    return a.map((x: number, i) => x + ((b[i] as number) - x) * u) as V;
  throw new Error('demo track: unsupported value type');
}

/**
 * The value of `track` at time `t`. Before the first key it holds the first value, after the
 * last it holds the last. Keys must be sorted by time.
 */
export function sample<V>(track: Track<V>, t: number): V {
  if (track.length === 0) throw new Error('demo track: empty');
  const first = track[0]!;
  if (t <= first.t) return first.v;
  for (let i = 1; i < track.length; i++) {
    const b = track[i]!;
    if (t < b.t) {
      const a = track[i - 1]!;
      const ease = b.ease ?? 'inOut';
      // Booleans and strings switch exactly at the key.
      if (typeof a.v === 'boolean' || typeof a.v === 'string') return a.v;
      return lerpValue(a.v, b.v, shape((t - a.t) / (b.t - a.t), ease));
    }
  }
  return track[track.length - 1]!.v;
}

/** Whether `t` falls in [start, end). */
export function within(t: number, start: number, end: number): boolean {
  return t >= start && t < end;
}

/** 0 → 1 over [start, start + fadeIn], 1 → 0 over [end - fadeOut, end], 0 outside. */
export function envelope(t: number, start: number, end: number, fadeIn: number, fadeOut: number) {
  if (t < start || t >= end) return 0;
  const a = fadeIn > 0 ? Math.min(1, (t - start) / fadeIn) : 1;
  const b = fadeOut > 0 ? Math.min(1, (end - t) / fadeOut) : 1;
  return Math.max(0, Math.min(a, b));
}

/** Check a track is sorted by time (the timeline test runs this on every track). */
export function isSorted(track: Track<unknown>): boolean {
  return track.every((k, i) => i === 0 || k.t >= track[i - 1]!.t);
}
