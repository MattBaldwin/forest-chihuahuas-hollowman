/**
 * The sculpted scalp styles (issue #151, agent's choice): hairlines, clumps and shaped locks for
 * `hair-sculpt.ts`. Azimuths are in degrees around the skull (0 the front, positive the head's
 * left), heights in the unit head box (the brow is at about 0.02, the crown at 0.5).
 */
import { rng } from './hair-cards';
import type { ClumpOptions, Keys, LockSpec, SculptStyle } from './hair-sculpt';

/** A row of locks across the front: roots under the mass, tips down over the forehead. */
interface FringeOptions {
  count: number;
  /** Root azimuths, first to last. */
  from: number;
  to: number;
  rootY: number;
  /** Tip heights, drawn per lock between these: an uneven fringe. */
  tipY: [number, number];
  /** How far each lock sweeps sideways, root to tip (degrees). */
  sweep: number;
  width: number;
  thick: number;
  lift: number;
  seed: number;
}

export function fringe(o: FringeOptions): LockSpec[] {
  const random = rng(o.seed);
  return Array.from({ length: o.count }, (_, i) => {
    const t = o.count === 1 ? 0.5 : i / (o.count - 1);
    const az = o.from + (o.to - o.from) * t + (random() - 0.5) * 4;
    const tipY = o.tipY[0] + (o.tipY[1] - o.tipY[0]) * random();
    const size = 0.85 + 0.3 * random();
    return {
      root: [az, o.rootY + (random() - 0.5) * 0.03],
      tip: [az + o.sweep * (0.8 + 0.4 * random()), tipY],
      bow: (random() - 0.5) * 6,
      lift: o.lift * (0.9 + 0.2 * random()),
      width: o.width * size,
      thick: o.thick * size,
    } satisfies LockSpec;
  });
}

const CLUMPS: ClumpOptions = {
  count: 45,
  width: [0.07, 0.1],
  length: [0.22, 0.38],
  groove: 0.016,
  gravity: 0.35,
};

/** A short hairline: forehead, temples, sideburns, over the ears, the nape. */
const HAIRLINE: Keys = [
  [0, 0.22],
  [26, 0.21],
  [40, 0.18],
  [50, 0.16],
  [58, 0.12],
  [64, 0.06],
  [69, 0.0],
  [80, -0.02],
  [86, 0.02],
  [92, 0.07],
  [97, 0.1],
  [112, -0.06],
  [140, -0.26],
  [180, -0.32],
];

/** Where a short style's own volume comes off: the face and the ears; it hangs free behind. */
const FACELINE: Keys = [...HAIRLINE.slice(0, 11), [112, -0.06], [130, -3]];

export const SCULPT_STYLES = {
  SHORT: {
    hairline: HAIRLINE,
    faceline: FACELINE,
    clumps: CLUMPS,
    locks: fringe({
      count: 3,
      from: -20,
      to: 20,
      rootY: 0.36,
      tipY: [0.13, 0.19],
      sweep: 18,
      width: 0.09,
      thick: 0.035,
      lift: 0.035,
      seed: 11,
    }),
    seed: 1,
  },
  MESSY: {
    hairline: HAIRLINE,
    faceline: FACELINE,
    clumps: { ...CLUMPS, groove: 0.02, gravity: 0.2 },
    locks: [
      ...fringe({
        count: 5,
        from: -32,
        to: 30,
        rootY: 0.35,
        tipY: [0.17, 0.21],
        sweep: -10,
        width: 0.1,
        thick: 0.026,
        lift: 0.022,
        seed: 12,
      }),
    ],
    seed: 2,
  },
  PONYTAIL: {
    hairline: HAIRLINE,
    faceline: FACELINE,
    clumps: { ...CLUMPS, gravity: 0.6 },
    // The source's own tail is thin and breaks up: trimmed, and sculpted in its place.
    reach: 0.09,
    tail: {
      tie: [180, 0.12],
      path: [
        [0, -0.03, -0.07],
        [0, -0.13, -0.11],
        [0.025, -0.27, -0.09],
        [-0.02, -0.4, -0.05],
        [0.01, -0.5, -0.03],
      ],
      strands: 3,
      spread: 0.045,
      width: 0.09,
      thick: 0.075,
    },
    locks: [],
    seed: 3,
  },
  BUN: {
    hairline: HAIRLINE,
    faceline: FACELINE,
    clumps: { ...CLUMPS, gravity: 0.6 },
    locks: [],
    seed: 4,
  },
  LONG: {
    hairline: [
      [0, 0.23],
      [28, 0.22],
      [44, 0.18],
      [56, 0.12],
      [62, 0.05],
      [70, -0.12],
      [78, -0.3],
      [110, -0.32],
      [130, -0.3],
      [180, -0.34],
    ],
    // Long hair falls over the ears and down the back: only the face is kept clear.
    faceline: [
      [0, 0.23],
      [28, 0.22],
      [44, 0.18],
      [56, 0.12],
      [63, 0.02],
      [70, -0.22],
      [80, -3],
    ],
    clumps: { ...CLUMPS, length: [0.3, 0.55], gravity: 0.75 },
    locks: [
      ...fringe({
        count: 4,
        from: -24,
        to: 22,
        rootY: 0.35,
        tipY: [0.14, 0.19],
        sweep: 14,
        width: 0.08,
        thick: 0.024,
        lift: 0.025,
        seed: 15,
      }),
    ],
    seed: 5,
  },
} satisfies Record<string, SculptStyle>;
