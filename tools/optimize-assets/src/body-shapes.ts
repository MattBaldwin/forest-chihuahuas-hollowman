/**
 * The player bodies' adult proportions (issue #257): the landmarks `proportion-bodies.ts` moves.
 * Sources and the reasoning for each target are in ADR 0059. Metres at the client's rig scale.
 */
import type { BodyShape } from './proportion-bodies';

export const BODY_SHAPES: Readonly<Record<'player-male' | 'player-female', BodyShape>> = {
  'player-male': {
    scale: 0.998,
    heights: [
      [0.0, 0.0],
      [0.12, 0.12],
      [0.534, 0.505],
      [0.964, 0.921],
      [1.161, 1.133],
      [1.431, 1.434],
      [1.51, 1.482],
      [1.586, 1.532],
    ],
    arm: [
      [0.055, 0.055],
      [0.152, 0.182],
      [0.334, 0.487],
      [0.57, 0.749],
    ],
    hand: 0.75,
    armGirth: [
      [0.2, 1],
      [0.54, 1],
    ],
    armHeight: 1.431,
    width: [
      [0.1, 0.85],
      [0.964, 0.93],
      [1.1, 1.12],
      [1.25, 1.14],
    ],
    depth: [
      [0.964, 1],
      [1.3, 1],
    ],
    depthAxis: 0.045,
    yoke: [1.2, 1.42],
    head: [1.53, 1.58],
    slope: 0,
  },
  'player-female': {
    scale: 0.995,
    heights: [
      [0.0, 0.0],
      [0.12, 0.12],
      [0.563, 0.508],
      [1.041, 0.918],
      [1.25, 1.14],
      [1.445, 1.443],
      [1.512, 1.498],
      [1.588, 1.558],
    ],
    arm: [
      [0.05, 0.05],
      [0.117, 0.156],
      [0.333, 0.46],
      [0.594, 0.722],
    ],
    hand: 0.8,
    armGirth: [
      [0.12, 0.92],
      [0.24, 0.96],
      [0.54, 1],
    ],
    armHeight: 1.443,
    width: [
      [0.1, 0.95],
      [0.75, 0.95],
      [0.9, 1.0],
      [1.0, 1.06],
      [1.2, 1.14],
      [1.3, 1.14],
    ],
    depth: [
      [1.041, 1],
      [1.3, 1],
    ],
    depthAxis: 0.045,
    yoke: [1.27, 1.43],
    head: [1.53, 1.58],
    slope: 0.014,
  },
};
