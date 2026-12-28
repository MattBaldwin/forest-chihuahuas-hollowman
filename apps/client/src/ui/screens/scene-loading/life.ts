/**
 * The slow life over the loading picture (#388): where its lights are, so their glows can flicker
 * a little, out of step, and where its low ground is, for a thin mist to drift over. Positions are
 * fractions of the picture (0 to 1 across, 0 to 1 down), measured on the stills
 * `scripts/loading-picture.ts` makes (the README's `life` captures show each glow on its light).
 */
import type { Orientation } from './picture';

export interface LoadingLight {
  /** Its centre, as a fraction of the picture's width and height. */
  x: number;
  y: number;
  /** The glow's radius, as a fraction of the picture's width. */
  r: number;
  /** How strong the glow is at its brightest (0 to 1). */
  glow: number;
}

export interface LoadingLife {
  /** The picture's width over its height. */
  aspect: number;
  lights: readonly LoadingLight[];
  /** The band of low ground the mist drifts over: its top and its height, fractions of the height. */
  mist: { top: number; height: number };
}

export const LOADING_LIFE: Record<Orientation, LoadingLife> = {
  portrait: {
    aspect: 1170 / 2532,
    // Measured on the graded still (warm, bright places), each glow about as wide as its light's
    // own halo there.
    lights: [
      // The tower's window.
      { x: 0.4615, y: 0.2855, r: 0.047, glow: 0.35 },
      // The lamp post by the trail.
      { x: 0.6701, y: 0.5024, r: 0.0513, glow: 0.5 },
      // The lamp at the left.
      { x: 0.0726, y: 0.4799, r: 0.047, glow: 0.45 },
      // The lantern on the stump.
      { x: 0.6342, y: 0.5103, r: 0.0256, glow: 0.4 },
      // The candles on the trail, near to far.
      { x: 0.3744, y: 0.5498, r: 0.0171, glow: 0.45 },
      { x: 0.3906, y: 0.5438, r: 0.0171, glow: 0.45 },
      { x: 0.4068, y: 0.5411, r: 0.0171, glow: 0.45 },
      { x: 0.4274, y: 0.5383, r: 0.0171, glow: 0.45 },
      { x: 0.4504, y: 0.5328, r: 0.0171, glow: 0.45 },
      { x: 0.4735, y: 0.5344, r: 0.0171, glow: 0.45 },
      { x: 0.4863, y: 0.534, r: 0.0171, glow: 0.45 },
    ],
    mist: { top: 0.5, height: 0.12 },
  },
  landscape: {
    aspect: 2532 / 1170,
    lights: [
      // The tower's window.
      { x: 0.4009, y: 0.1368, r: 0.0178, glow: 0.35 },
      // The lantern by the hollow trunk.
      { x: 0.6576, y: 0.5684, r: 0.0276, glow: 0.5 },
      // The far lamp.
      { x: 0.4874, y: 0.6556, r: 0.0103, glow: 0.4 },
      // The lamp at the left.
      { x: 0.0237, y: 0.6051, r: 0.0103, glow: 0.4 },
      // The candles on the trail, near to far.
      { x: 0.3116, y: 0.8077, r: 0.0103, glow: 0.45 },
      { x: 0.3337, y: 0.7675, r: 0.0103, glow: 0.45 },
      { x: 0.3495, y: 0.7521, r: 0.0103, glow: 0.45 },
      { x: 0.3661, y: 0.7419, r: 0.0103, glow: 0.45 },
      { x: 0.3799, y: 0.7197, r: 0.0103, glow: 0.45 },
    ],
    mist: { top: 0.74, height: 0.22 },
  },
};

/**
 * Each light's beat: two slow flickers at once (on the glow and inside it), of periods that share
 * no small multiple, so the light never repeats within a load; and each light starts at its own
 * point in them, so no two move together.
 */
export function lightBeat(index: number): { a: number; b: number; delay: number } {
  const A = [2.9, 3.7, 4.3, 3.3, 4.9, 3.1, 4.1];
  const B = [5.3, 6.1, 4.7, 5.9, 6.7, 5.1, 6.3];
  return {
    a: A[index % A.length]!,
    b: B[(index * 3) % B.length]!,
    delay: -((index * 1.37) % 5),
  };
}
