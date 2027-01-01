/**
 * The sounds of blows (#487): what strikes on what is struck, by how hard. The owner chose the
 * stick's from three mixes (dry wood, hardly any flesh, over at once); the others are of the same
 * kind. Each is two or three recordings laid on one onset (`dsp.ts`), one shot and dry, in
 * `TAKES` takes from other strikes of the same recordings. `pnpm audio:build` makes them.
 */
import {
  dense,
  falling,
  levelled,
  RATE,
  strike,
  sum,
  type Peak,
  type Samples,
  type Strike,
} from './dsp';
import type { SourceKey } from './library';

/** How hard, in rising order: a light blow, the last of a chain, a heavy one, the one that kills. */
export const STRENGTHS = ['light', 'chain', 'heavy', 'kill'] as const;
export type Strength = (typeof STRENGTHS)[number];
export const TAKES = 4;
/**
 * The files lie this far under their level (dB), so that what the codecs add to a hard attack stays
 * below full scale; the content's gain gives it back.
 */
export const HEADROOM_DB = 3;

export interface BlowLayer extends Strike {
  source: SourceKey;
}

export interface Blow {
  /** File name and asset ref: `foley/<name>`. */
  name: string;
  category: 'foley';
  description: string;
  layers: readonly BlowLayer[];
  /** How far its peaks are rounded off (0: left as they are). */
  drive: number;
  /** Level above 200 Hz over its first 150 ms (dB), or its plain peak (0..1). */
  level: { onPhone: number } | { peak: number };
  channels: 1;
}

/** A strike starts a little before the time noted for it; `strike` finds the onset itself. */
const EARLY = 0.02;

interface Take {
  /** Which strike of each layer's recording (s). */
  from: readonly number[];
  pitch: number;
}
interface Family {
  name: string;
  what: string;
  /** Four takes for each strength. */
  takes: Readonly<Record<Strength, readonly Take[]>>;
  layers(strength: Strength, take: Take): BlowLayer[];
  drive: number;
  levels: Readonly<Record<Strength, number>>;
}

const pick = (of: Readonly<Record<Strength, number>>, s: Strength) => of[s];
const by = (light: number, chain: number, heavy: number, kill: number) => ({
  light,
  chain,
  heavy,
  kill,
});
const takes = (pitch: number, ...from: readonly (readonly number[])[]): Take[] =>
  from.map((f) => ({ from: f, pitch }));

/**
 * The owner's choice, as they heard it: takes a to c of the light blow and take a of the others are
 * that mix, number for number.
 */
const STICK: Family = {
  name: 'stick-body',
  what: 'A stick on a body: dry wood, hardly any flesh, over at once',
  takes: {
    light: [
      { from: [9.76, 6.23, 0.92], pitch: 1 },
      { from: [14.47, 0.74, 7.75], pitch: 0.96 },
      { from: [13.28, 9.36, 1.71], pitch: 1.05 },
      { from: [6.13, 3.14, 52.23], pitch: 1 },
    ],
    chain: takes(
      0.9,
      [11.62, 6.23, 0.17],
      [14.47, 9.36, 86.17],
      [3.09, 6.23, 33.87],
      [9.76, 13.4, 20.77],
    ),
    heavy: takes(
      0.84,
      [18.41, 0.74, 6.49],
      [1.82, 0.74, 1.71],
      [0.72, 3.14, 48.26],
      [16.28, 3.14, 20.77],
    ),
    kill: takes(
      0.76,
      [18.41, 0.74, 8.12],
      [0.72, 3.14, 48.26],
      [11.62, 3.14, 52.23],
      [9.76, 6.23, 36.36],
    ),
  },
  layers: (s, { from, pitch }) => {
    const fades = pick(by(0.07, 0.09, 0.12, 0.16), s);
    return [
      {
        source: 'stickOnBall',
        start: from[0]!,
        pitch,
        low: 110,
        high: 3200,
        peaks: [
          [260, 5, 0.6],
          [1800, -4, 0.8],
        ],
        fades,
      },
      {
        source: 'trunkOnGround',
        start: from[1]!,
        pitch: pitch * 1.25,
        low: 120,
        high: 1500,
        peaks: [[240, 5, 0.6]],
        fades,
        db: -2,
      },
      {
        source: 'punchingBag',
        start: from[2]!,
        length: 0.35,
        pitch,
        low: 140,
        high: 1200,
        peaks: [[230, 4, 0.5]],
        fades: fades * 0.8,
        db: pick(by(-8, -6, -4, -3), s),
      },
    ];
  },
  drive: 1.6,
  levels: by(-13.5, -11.5, -10, -8.5),
};

const FIST: Family = {
  name: 'fist-body',
  what: 'A bare fist on a body: blunt and dry, no wood in it',
  takes: {
    light: takes(1.04, [52.23, 7.63], [28.93, 3.93], [57.37, 3.93], [33.87, 7.63]),
    chain: takes(0.94, [52.23, 7.63], [33.87, 4.79], [57.37, 0.96], [20.77, 7.63]),
    heavy: takes(0.86, [52.23, 3.93], [0.18, 3.93], [1.71, 8.45], [33.87, 4.79]),
    kill: takes(0.78, [18.92, 5.8], [1.71, 8.45], [22.52, 3.93], [23.17, 3.93]),
  },
  layers: (s, { from, pitch }) => {
    const fades = pick(by(0.055, 0.07, 0.095, 0.13), s);
    return [
      {
        source: 'punchingBag',
        start: from[0]!,
        pitch: pitch * 0.95,
        low: 110,
        high: 2200,
        peaks: [[230, 5, 0.6]],
        fades,
      },
      {
        source: 'punches',
        start: from[1]!,
        length: 0.3,
        pitch,
        low: 150,
        high: 2800,
        fades: fades * 0.7,
        db: pick(by(-5, -4, -3, -3), s),
      },
    ];
  },
  drive: 1.5,
  levels: by(-15, -13, -11.5, -9.5),
};

const ROCK: Family = {
  name: 'rock-body',
  what: 'A rock in the fist on a body: a short hard knock on a dull one',
  takes: {
    light: takes(1.05, [48.26, 6.23, 0], [52.23, 13.4, 0], [33.87, 6.23, 0], [28.93, 13.4, 0]),
    chain: takes(0.96, [52.23, 6.23, 0], [0.18, 5.99, 0], [57.37, 13.4, 0], [33.87, 6.23, 0]),
    heavy: takes(0.88, [1.71, 3.14, 0], [33.87, 6.23, 0], [18.92, 0.74, 0], [52.23, 5.99, 0]),
    kill: takes(0.8, [2.1, 13.4, 0], [22.52, 6.23, 0], [23.17, 6.23, 0], [45.53, 0.74, 0]),
  },
  layers: (s, { from, pitch }) => {
    const fades = pick(by(0.055, 0.07, 0.1, 0.14), s);
    return [
      {
        source: 'punchingBag',
        start: from[0]!,
        pitch: pitch * 0.9,
        low: 110,
        high: 1800,
        peaks: [[220, 5, 0.6]],
        fades,
      },
      {
        source: 'trunkOnGround',
        start: from[1]!,
        length: 0.2,
        pitch: pitch * 1.9,
        low: 350,
        high: 4200,
        fades: 0.03,
        db: -4,
      },
      {
        source: 'kickedTrunk',
        start: from[2]!,
        length: 0.2,
        pitch: pitch * 1.5,
        low: 500,
        high: 4500,
        fades: 0.025,
        db: -8,
      },
    ];
  },
  drive: 1.6,
  levels: by(-13.5, -11.8, -10.2, -8.7),
};

const MAUL: Family = {
  name: 'maul-body',
  what: 'A splitting maul on a body: the same dry blow with far more weight behind it',
  takes: {
    light: takes(
      0.84,
      [9.36, 11.62, 48.26],
      [6.23, 13.28, 1.71],
      [13.4, 11.62, 20.77],
      [5.99, 13.28, 0.18],
    ),
    chain: takes(
      0.79,
      [9.36, 9.76, 48.26],
      [6.23, 0.72, 33.87],
      [3.14, 0.72, 1.71],
      [13.4, 9.76, 20.77],
    ),
    heavy: takes(
      0.74,
      [13.4, 13.28, 1.71],
      [3.14, 13.28, 45.53],
      [0.74, 0.72, 2.1],
      [9.36, 3.09, 48.26],
    ),
    kill: takes(
      0.68,
      [13.4, 13.28, 1.71],
      [3.14, 13.28, 45.53],
      [0.74, 0.72, 2.1],
      [9.36, 3.09, 48.26],
    ),
  },
  layers: (s, { from, pitch }) => {
    const fades = pick(by(0.1, 0.12, 0.15, 0.19), s);
    return [
      {
        source: 'trunkOnGround',
        start: from[0]!,
        pitch: pitch * 1.15,
        low: 100,
        high: 1800,
        peaks: [[220, 5, 0.6]],
        fades,
      },
      {
        source: 'stickOnBall',
        start: from[1]!,
        pitch,
        low: 110,
        high: 2600,
        peaks: [[240, 4, 0.6]],
        fades: fades * 0.8,
        db: -3,
      },
      {
        source: 'punchingBag',
        start: from[2]!,
        pitch: pitch * 0.95,
        low: 100,
        high: 1400,
        peaks: [[210, 5, 0.5]],
        fades,
        db: -2,
      },
    ];
  },
  drive: 1.9,
  levels: by(-12, -10.8, -9.4, -8.3),
};

const WOOD: Family = {
  name: 'stick-wood',
  what: 'A stick on bark or a wooden creature: a hard, bare knock with nothing soft in it',
  takes: {
    light: takes(1.08, [0.74, 0, 16.28], [6.23, 0, 0.72], [13.4, 0, 6.13], [3.14, 0, 13.28]),
    chain: takes(0.98, [0.74, 0, 16.28], [6.23, 0, 0.72], [3.14, 0, 1.82], [13.4, 0, 6.13]),
    heavy: takes(0.9, [6.23, 0, 16.28], [13.4, 0, 6.13], [9.36, 0, 1.82], [3.14, 0, 13.28]),
    kill: takes(0.8, [6.23, 0, 6.13], [13.4, 0, 16.28], [9.36, 0, 1.82], [3.14, 0, 13.28]),
  },
  layers: (s, { from, pitch }) => {
    const fades = pick(by(0.05, 0.065, 0.085, 0.12), s);
    return [
      {
        source: 'trunkOnGround',
        start: from[0]!,
        pitch: pitch * 1.5,
        low: 180,
        high: 4200,
        peaks: [[420, 4, 0.7]],
        fades,
      },
      {
        source: 'kickedTrunk',
        start: from[1]!,
        pitch: pitch * 1.1,
        low: 200,
        high: 4500,
        fades,
        db: -3,
      },
      {
        source: 'stickOnBall',
        start: from[2]!,
        length: 0.3,
        pitch: pitch * 1.3,
        low: 400,
        high: 4500,
        fades: fades * 0.7,
        db: -5,
      },
    ];
  },
  drive: 1.5,
  levels: by(-13.5, -11.8, -10.2, -8.7),
};

const GUARD: Family = {
  name: 'guard-wood',
  what: 'A blow caught on a held stick: a short high clack, no body behind it',
  takes: {
    light: takes(1.12, [6.23, 14.47, 0], [13.4, 0.72, 0], [9.36, 1.82, 0], [0.74, 0.72, 0]),
    chain: takes(1.04, [6.23, 6.13, 0], [9.36, 8.38, 0], [0.74, 0.72, 0], [13.4, 0.72, 0]),
    heavy: takes(0.96, [6.23, 9.76, 0], [0.74, 16.28, 0], [13.4, 0.72, 0], [3.14, 16.28, 0]),
    kill: takes(0.9, [6.23, 1.82, 0], [0.74, 16.28, 0], [3.14, 16.28, 0], [5.99, 9.76, 0]),
  },
  layers: (s, { from, pitch }) => {
    const fades = pick(by(0.03, 0.035, 0.045, 0.055), s);
    return [
      {
        source: 'trunkOnGround',
        start: from[0]!,
        length: 0.25,
        pitch: pitch * 1.9,
        low: 320,
        high: 5200,
        peaks: [[700, 4, 0.7]],
        fades,
      },
      {
        source: 'stickOnBall',
        start: from[1]!,
        length: 0.25,
        pitch: pitch * 1.6,
        low: 400,
        high: 5000,
        fades,
        db: -3,
      },
      {
        source: 'kickedTrunk',
        start: from[2]!,
        length: 0.2,
        pitch: pitch * 1.6,
        low: 500,
        high: 5200,
        fades,
        db: -4,
      },
    ];
  },
  drive: 1.4,
  levels: by(-15, -13.5, -12, -10.8),
};

const HURT: Family = {
  name: 'claw-player',
  what: 'A Hollowed’s blow on the player: low, close and dull, felt more than heard',
  takes: {
    light: takes(0.84, [2.1, 8.45], [45.53, 4.79], [38.96, 8.45], [8.12, 0.5]),
    chain: takes(0.8, [45.53, 5.8], [2.1, 8.45], [8.12, 7.63], [38.96, 3.93]),
    heavy: takes(0.74, [86.17, 8.45], [23.17, 8.45], [33.09, 2.89], [45.53, 5.8]),
    kill: takes(0.67, [18.92, 0.5], [35.52, 3.93], [45.53, 5.8], [21.41, 2.89]),
  },
  layers: (s, { from, pitch }) => {
    const fades = pick(by(0.09, 0.1, 0.13, 0.17), s);
    return [
      {
        source: 'punchingBag',
        start: from[0]!,
        pitch: pitch * 0.92,
        low: 90,
        high: 1000,
        peaks: [[200, 6, 0.6]],
        fades,
      },
      {
        source: 'punches',
        start: from[1]!,
        length: 0.3,
        pitch: pitch * 0.8,
        low: 120,
        high: 1300,
        fades: fades * 0.8,
        db: -4,
      },
    ];
  },
  drive: 1.9,
  levels: by(-15, -13.8, -12.3, -10.8),
};

const BITE: Family = {
  name: 'bite-body',
  what: 'A chihuahua’s bite: small, short and dry',
  takes: {
    light: takes(1.5, [28.93, 9.12], [55.31, 6.97], [52.23, 11.69], [48.26, 5.96]),
    chain: takes(1.42, [28.93, 9.12], [52.23, 11.69], [55.31, 6.97], [48.26, 5.96]),
    heavy: takes(1.34, [28.93, 9.12], [48.26, 11.69], [33.87, 5.96], [45.53, 11.69]),
    kill: takes(1.24, [28.93, 11.17], [48.26, 5.96], [79.11, 5.96], [52.23, 11.69]),
  },
  layers: (s, { from, pitch }) => {
    const fades = pick(by(0.03, 0.033, 0.04, 0.05), s);
    return [
      {
        source: 'punchingBag',
        start: from[0]!,
        length: 0.3,
        pitch,
        low: 180,
        high: 2600,
        peaks: [[380, 4, 0.6]],
        fades,
      },
      {
        source: 'meatPounded',
        start: from[1]!,
        length: 0.24,
        pitch: pitch * 1.1,
        low: 300,
        high: 3000,
        fades: fades * 0.8,
        db: -6,
      },
    ];
  },
  drive: 1.4,
  levels: by(-17, -16, -15, -13.5),
};

export const FAMILIES: readonly Family[] = [STICK, FIST, ROCK, MAUL, WOOD, GUARD, HURT, BITE];

const FALL: Blow = {
  name: 'body-falls',
  category: 'foley',
  description: 'A body struck down comes to lie on the forest floor',
  channels: 1,
  drive: 0,
  level: { peak: 0.5 },
  layers: [
    {
      source: 'bodyOnDirt',
      start: 0.4,
      length: 0.6,
      pitch: 0.9,
      low: 110,
      high: 2500,
      peaks: [[220, 4, 0.6]],
      fades: 0.16,
    },
    {
      source: 'bodyOnWood',
      start: 9.77,
      length: 0.4,
      pitch: 0.85,
      low: 100,
      high: 1500,
      fades: 0.12,
      db: -5,
    },
  ],
};

export const BLOWS: readonly Blow[] = [
  ...FAMILIES.flatMap((f) =>
    STRENGTHS.flatMap((s) =>
      f.takes[s].map((take, i): Blow => ({
        name: `${f.name}-${s}-${'abcd'[i]}`,
        category: 'foley',
        description: `${f.what} (${s})`,
        channels: 1,
        drive: f.drive,
        level: { onPhone: f.levels[s] },
        layers: f.layers(s, take).map((l) => ({ ...l, start: Math.max(0, l.start - EARLY) })),
      })),
    ),
  ),
  FALL,
];

/** Makes `blow` out of its recordings. */
export function makeBlow(blow: Blow, recording: (source: SourceKey) => Samples): Samples {
  const mixed = sum(blow.layers.map((l) => strike(recording(l.source), l)));
  const made = blow.drive > 0 ? falling(dense(mixed, blow.drive)) : mixed;
  const { level } = blow;
  if ('onPhone' in level) return levelled(made, level.onPhone);
  const top = made.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  return made.map((v) => (v * level.peak) / top);
}

export const secondsOf = (x: Samples) => x.length / RATE;
export type { Peak };
