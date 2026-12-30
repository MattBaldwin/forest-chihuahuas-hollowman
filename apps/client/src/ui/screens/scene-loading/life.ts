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
  /**
   * How strong the glow is at its brightest (0 to 1). Set so the light itself swings by about 8 %
   * as it flickers (#388 review: 6 to 10 %), measured on the held loading screen (`life/`).
   */
  glow: number;
  /**
   * The light it throws on the ground (#388 review: "their pool on the ground with them"): an
   * ellipse, centre as fractions of the picture, radii as fractions of its width. It flickers in
   * step with its light.
   */
  pool?: { x: number; y: number; rx: number; ry: number; glow: number };
  /**
   * A light already near white in the picture (the upright window): its glow is whiter, or its
   * flicker has nothing to add over it (at full strength it moved the window by 4 %).
   */
  hot?: boolean;
  /**
   * A candle (#388 round 2: "candles 20 %+ with a moving flame"): a small flame stands on it and
   * dances (transform and opacity alone), over its glow.
   */
  candle?: boolean;
}

/** A star that twinkles, on one the picture already has: as fractions of the picture. */
export interface LoadingStar {
  x: number;
  y: number;
}

/**
 * The tower's lit window (#388 round 3), as fractions of the picture: `glass` (left, top, width,
 * height) is where its figure stands, for the one rare event (it steps aside and back);
 * `unlit` (the same, a little larger) is the patch that puts it out as the game comes.
 */
export interface LoadingWindow {
  glass: readonly [number, number, number, number];
  unlit: readonly [number, number, number, number];
}

export interface LoadingLife {
  /** The picture's width over its height. */
  aspect: number;
  window: LoadingWindow;
  /**
   * The band the clouds drift through, one way, slowly (#388 round 3): top and height, fractions
   * of the height. They show only where the sky is (a mask of it), never over a crown or the tower.
   */
  clouds: { top: number; height: number };
  /**
   * A second, denser bank that crosses the path (#388 round 3, upright: the mist there changed by
   * under one level): its top and height, fractions of the height.
   */
  pathMist?: { top: number; height: number };
  lights: readonly LoadingLight[];
  /** The band of low ground the mist drifts over: its top and its height, fractions of the height. */
  mist: { top: number; height: number };
  /** How thick the mist is (its opacity: 1 is as drawn). */
  mistStrength: number;
  /**
   * Ten stars that twinkle (#388 round 2: four read as an empty sky) (#388 review: the sky was flat), on bright ones the grade
   * placed, inside what `cover` keeps of the picture on any phone (it crops up to about 9 % off
   * the ends: upright top and bottom, sideways the sides).
   */
  stars: readonly LoadingStar[];
}

export const LOADING_LIFE: Record<Orientation, LoadingLife> = {
  portrait: {
    aspect: 1170 / 2532,
    // `round-3/tools/patches.py` finds the glass and cuts the patches.
    window: {
      glass: [0.44701, 0.27844, 0.03419, 0.01935],
      unlit: [0.43846, 0.27449, 0.05128, 0.02725],
    },
    // Round the tower's roof, where the picture's own clouds are.
    clouds: { top: 0.16, height: 0.16 },
    // Across the path below the candles, where it comes toward the camera.
    pathMist: { top: 0.55, height: 0.1 },
    // Measured on the graded still (warm, bright places), each glow about as wide as its light's
    // own halo there.
    lights: [
      // The tower's window.
      { x: 0.4615, y: 0.2855, r: 0.047, glow: 1, hot: true },
      // The lamp post by the trail, and its light on the grass round its foot.
      {
        x: 0.6701,
        y: 0.5024,
        r: 0.0513,
        glow: 0.5,
        pool: { x: 0.688, y: 0.551, rx: 0.075, ry: 0.02, glow: 1 },
      },
      // The lamp at the left, and the grass under it.
      {
        x: 0.0726,
        y: 0.4799,
        r: 0.047,
        glow: 0.5,
        pool: { x: 0.077, y: 0.567, rx: 0.07, ry: 0.02, glow: 0.55 },
      },
      // The lantern on the stump.
      { x: 0.6342, y: 0.5103, r: 0.0256, glow: 0.6 },
      // The candles on the trail, near to far.
      { x: 0.3744, y: 0.5498, r: 0.0171, glow: 0.55, candle: true },
      { x: 0.3906, y: 0.5438, r: 0.0171, glow: 0.55, candle: true },
      { x: 0.4068, y: 0.5411, r: 0.0171, glow: 0.55, candle: true },
      { x: 0.4274, y: 0.5383, r: 0.0171, glow: 0.55, candle: true },
      { x: 0.4504, y: 0.5328, r: 0.0171, glow: 0.55, candle: true },
      { x: 0.4735, y: 0.5344, r: 0.0171, glow: 0.55, candle: true },
      { x: 0.4863, y: 0.534, r: 0.0171, glow: 0.55, candle: true },
    ],
    mist: { top: 0.5, height: 0.12 },
    mistStrength: 1.2,
    stars: [
      { x: 0.6214, y: 0.1663 },
      { x: 0.3897, y: 0.1991 },
      { x: 0.4556, y: 0.1339 },
      { x: 0.5308, y: 0.2626 },
      // Six more (#388 round 2: "more stars"), on stars the grade drew, in open sky.
      { x: 0.5, y: 0.2227 },
      { x: 0.453, y: 0.1856 },
      { x: 0.3248, y: 0.1915 },
      { x: 0.5983, y: 0.1611 },
      { x: 0.453, y: 0.1592 },
      { x: 0.7077, y: 0.126 },
    ],
  },
  landscape: {
    aspect: 2532 / 1170,
    window: {
      glass: [0.39297, 0.11709, 0.01777, 0.04188],
      unlit: [0.38902, 0.10855, 0.02567, 0.05897],
    },
    // Behind the tower, where the picture's own clouds lie between the crowns.
    clouds: { top: 0.2, height: 0.3 },
    lights: [
      // The tower's window.
      { x: 0.4009, y: 0.1368, r: 0.0178, glow: 0.95 },
      // The lantern by the hollow trunk, and the lit grass round its post.
      {
        x: 0.6576,
        y: 0.5684,
        r: 0.0276,
        glow: 0.85,
        pool: { x: 0.659, y: 0.822, rx: 0.08, ry: 0.022, glow: 0.5 },
      },
      // The far lamp.
      { x: 0.4874, y: 0.6556, r: 0.0103, glow: 0.5 },
      // The lamp at the left.
      { x: 0.0237, y: 0.6051, r: 0.0103, glow: 0.35 },
      // The candles on the trail, near to far.
      { x: 0.3116, y: 0.8077, r: 0.0103, glow: 0.4, candle: true },
      { x: 0.3337, y: 0.7675, r: 0.0103, glow: 0.4, candle: true },
      { x: 0.3495, y: 0.7521, r: 0.0103, glow: 0.4, candle: true },
      { x: 0.3661, y: 0.7419, r: 0.0103, glow: 0.4, candle: true },
      { x: 0.3799, y: 0.7197, r: 0.0103, glow: 0.4, candle: true },
    ],
    // In the middle distance, at the tower's feet and the far trees, clear of the words (#388
    // review: low down it lay under them, and too thin to see).
    mist: { top: 0.4, height: 0.34 },
    mistStrength: 1.1,
    stars: [
      { x: 0.4862, y: 0.0949 },
      { x: 0.31, y: 0.2214 },
      { x: 0.3807, y: 0.059 },
      { x: 0.2429, y: 0.2299 },
      { x: 0.1994, y: 0.1077 },
      { x: 0.5107, y: 0.1573 },
      { x: 0.3341, y: 0.0368 },
      { x: 0.4451, y: 0.0521 },
      { x: 0.1596, y: 0.1547 },
      { x: 0.2725, y: 0.1368 },
    ],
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

/** Each star's twinkle: its period and where in it it starts, none in step with another. */
export function starBeat(index: number): { period: number; delay: number } {
  const P = [3.7, 5.3, 4.4, 6.1, 4.9, 3.3, 5.7];
  return { period: P[index % P.length]!, delay: -((index * 2.3) % 6) };
}

/**
 * A candle flame's life: calm, each its own (#388 round 3: "candles calmer and less alike"). A slow
 * sway of 1.6 to 3.1 s, unrelated from candle to candle, and its own size (0.8 to 1.15 of the
 * flame), so the row is never in step and never all the same.
 */
export function flameBeat(index: number): { period: number; delay: number; size: number } {
  const P = [2.3, 1.7, 2.9, 1.9, 2.6, 3.1, 2.1];
  const S = [1, 0.84, 1.12, 0.9, 1.05, 0.8, 1.15];
  return {
    period: P[index % P.length]!,
    delay: -((index * 0.83) % 3),
    size: S[(index * 3) % S.length]!,
  };
}
