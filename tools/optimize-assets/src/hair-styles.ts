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

/** Mirror locks to the head's other side. */
const mirrored = (locks: LockSpec[]): LockSpec[] =>
  locks.flatMap((l) => [
    l,
    { ...l, root: [-l.root[0], l.root[1]], tip: [-l.tip[0], l.tip[1]], bow: -l.bow },
  ]);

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
  [52, 0.15],
  [60, 0.11],
  [66, 0.04],
  [72, -0.03],
  [80, -0.05],
  [86, 0.05],
  [95, 0.1],
  [112, -0.06],
  [140, -0.26],
  [180, -0.32],
];

/** Where a short style's own volume comes off: the face and the ears; it hangs free behind. */
const FACELINE: Keys = [...HAIRLINE.slice(0, 10), [112, -0.06], [130, -3]];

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
        count: 6,
        from: -36,
        to: 34,
        rootY: 0.34,
        tipY: [0.11, 0.19],
        sweep: -16,
        width: 0.062,
        thick: 0.028,
        lift: 0.045,
        seed: 12,
      }),
    ],
    seed: 2,
  },
  PONYTAIL: {
    hairline: HAIRLINE,
    faceline: FACELINE,
    clumps: { ...CLUMPS, gravity: 0.6 },
    locks: mirrored(
      fringe({
        count: 1,
        from: 44,
        to: 44,
        rootY: 0.3,
        tipY: [-0.1, -0.05],
        sweep: 10,
        width: 0.05,
        thick: 0.022,
        lift: 0.03,
        seed: 13,
      }),
    ),
    seed: 3,
  },
  BUN: {
    hairline: HAIRLINE,
    faceline: FACELINE,
    clumps: { ...CLUMPS, gravity: 0.6 },
    locks: mirrored(
      fringe({
        count: 1,
        from: 46,
        to: 46,
        rootY: 0.3,
        tipY: [-0.05, 0],
        sweep: 8,
        width: 0.05,
        thick: 0.022,
        lift: 0.03,
        seed: 14,
      }),
    ),
    seed: 4,
  },
  LONG: {
    hairline: [
      [0, 0.23],
      [28, 0.22],
      [44, 0.18],
      [56, 0.12],
      [62, 0.05],
      [70, -0.16],
      [100, -0.2],
      [130, -0.24],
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
        count: 5,
        from: -26,
        to: 24,
        rootY: 0.34,
        tipY: [0.12, 0.18],
        sweep: 14,
        width: 0.055,
        thick: 0.022,
        lift: 0.04,
        seed: 15,
      }),
      ...mirrored(
        fringe({
          count: 1,
          from: 52,
          to: 52,
          rootY: 0.3,
          tipY: [-0.36, -0.3],
          sweep: 12,
          width: 0.06,
          thick: 0.024,
          lift: 0.05,
          seed: 16,
        }),
      ),
    ],
    seed: 5,
  },
} satisfies Record<string, SculptStyle>;
