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
    lights: [],
    mist: { top: 0.5, height: 0.12 },
  },
  landscape: {
    aspect: 2532 / 1170,
    lights: [],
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
