/**
 * The sculpted scalp styles (issue #151, agent's choice): hairlines, clumps and shaped locks for
 * `hair-sculpt.ts`. Azimuths are in degrees around the skull (0 the front, positive the head's
 * left), heights in the unit head box (the brow is at about 0.02, the crown at 0.5).
 */
import type { ClumpOptions, Keys, SculptStyle } from './hair-sculpt';

const CLUMPS: ClumpOptions = {
  count: 45,
  width: [0.07, 0.1],
  length: [0.22, 0.38],
  groove: 0.021,
  gravity: 0.35,
};

/**
 * A short hairline: forehead, temples, sideburns, over the ears, the nape. The forehead is of
 * normal height and the temples are full: from the forehead the line curves down through the
 * temple into the sideburn in front of the ear in one sweep, with no bare wedge above the ear.
 */
const FRONT: Keys = [
  [0, 0.185],
  [20, 0.18],
  [34, 0.165],
  [44, 0.142],
  [52, 0.112],
  [60, 0.075],
  [67, 0.038],
  [74, 0.0],
  [80, -0.025],
  // Over the ear the hair stays close above it, then comes down behind it to the nape.
  [86, -0.02],
  [92, 0.0],
  [98, 0.005],
  [105, -0.02],
];
const HAIRLINE: Keys = [...FRONT, [116, -0.11], [135, -0.24], [180, -0.32]];

/** Where a short style's own volume comes off: the face and the ears; it hangs free behind. */
const FACELINE: Keys = [...FRONT, [116, -0.11], [130, -3]];

export const SCULPT_STYLES = {
  // A soft fringe swept to one side: rounded lobes of the hairline over the forehead.
  SHORT: {
    hairline: HAIRLINE,
    faceline: FACELINE,
    clumps: CLUMPS,
    scallop: { from: -24, to: 18, count: 3, depth: 0.032, seed: 11 },
    locks: [],
    seed: 1,
  },
  // Tousled on top (deeper, looser clumps), with a softly scalloped fringe edge: rounded lobes
  // over the forehead rather than separate locks.
  MESSY: {
    hairline: HAIRLINE,
    faceline: FACELINE,
    clumps: { ...CLUMPS, count: 50, width: [0.06, 0.1], groove: 0.03, gravity: 0.15 },
    scallop: { from: -34, to: 34, count: 5, depth: 0.03, seed: 12 },
    locks: [],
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
      [0, 0.19],
      [24, 0.185],
      [40, 0.16],
      [52, 0.115],
      [62, 0.05],
      [70, -0.12],
      [78, -0.3],
      [110, -0.32],
      [130, -0.3],
      [180, -0.34],
    ],
    // Long hair falls over the ears and down the back: only the face is kept clear.
    faceline: [
      [0, 0.19],
      [24, 0.185],
      [40, 0.16],
      [52, 0.115],
      [63, 0.02],
      [70, -0.22],
      [80, -3],
    ],
    clumps: { ...CLUMPS, length: [0.3, 0.55], groove: 0.018, gravity: 0.75 },
    // A soft fringe: the hairline's own rounded lobes over the forehead, not separate locks.
    scallop: { from: -30, to: 30, count: 4, depth: 0.026, seed: 15 },
    locks: [],
    seed: 5,
  },
} satisfies Record<string, SculptStyle>;
