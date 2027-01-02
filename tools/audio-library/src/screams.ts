/**
 * What a Hollowed screams as it starts to run at someone (#492): a breath drawn in by campers'
 * voices gone wrong. Most of it runs backwards; it rises all the way, in pitch and in strength, and
 * is cut off. (The owner chose it of three.) All of it is recorded people; what is done to them is
 * direction, pitch, tremor and a little of the forest's echo (`dsp.ts`). Six takes of different
 * lengths, each from other screams: a long run needs a long one, and a short run comes into it later
 * (`rush-screams.ts` in the client). `pnpm audio:build` makes them.
 */
import { dense, RATE, shaped, type Samples } from './dsp';
import type { SourceKey } from './library';

/** Part of a recording, and what becomes of it. */
export interface Throat {
  source: SourceKey;
  /** Where it begins and ends, s. */
  from: number;
  to: number;
  /** Its pitch at the start and at the end of what is heard. */
  pitch: readonly [from: number, to: number];
  /** It runs backwards. */
  back?: boolean;
  /** It is over this long before the cut, s. */
  before?: number;
  db?: number;
  /** It trembles about so many times a second. */
  trembles?: number;
  /** Its pitch is torn about by so much (a share), never evenly: a clean voice is a whistle. */
  torn?: number;
  low?: number;
}

export interface Scream {
  /** File name and asset ref: `creature/<name>`. */
  name: string;
  category: 'creature';
  description: string;
  throats: readonly Throat[];
  /** From its start to the cut, s. */
  seconds: number;
  /** Seeds the wavering of its tremor. */
  seed: number;
  channels: 1;
  /** Bitrate of the Opus file, kbit/s: one voice needs no more. */
  opus: number;
}

const scream = (
  take: string,
  seed: number,
  seconds: number,
  throats: readonly Throat[],
): Scream => ({
  name: `rush-scream-${take}`,
  category: 'creature',
  description: 'A Hollowed runs at someone: a breath drawn in, rising until it is cut off',
  throats,
  seconds,
  seed,
  channels: 1,
  opus: 16,
});

const back = true;
/** The first is the one the owner chose. */
export const SCREAMS: readonly Scream[] = [
  scream('a', 1, 1.78, [
    { source: 'horrorShrieks', from: 0.3, to: 2.1, pitch: [0.8, 1.22], back },
    { source: 'chokedBreath', from: 0.1, to: 2, pitch: [0.95, 1.2], db: -2, trembles: 52 },
    { source: 'womanScreaming', from: 4.49, to: 5.8, pitch: [0.6, 1], back, db: -6, low: 200 },
  ]),
  scream('b', 2, 2.4, [
    { source: 'horrorShrieks', from: 0.95, to: 3.1, pitch: [0.72, 1.06], back, torn: 0.03 },
    {
      source: 'chokedBreath',
      from: 0.5,
      to: 3.3,
      pitch: [0.86, 1.22],
      db: -2,
      trembles: 46,
      torn: 0.03,
    },
    {
      source: 'womanScreaming',
      from: 1.2,
      to: 2.05,
      pitch: [0.52, 0.9],
      back,
      db: -4,
      low: 200,
      torn: 0.03,
    },
  ]),
  scream('c', 3, 2.9, [
    { source: 'loudScream', from: 1.03, to: 2, pitch: [0.44, 0.92], back, torn: 0.07 },
    {
      source: 'hystericalScream',
      from: 7.33,
      to: 8.16,
      pitch: [0.38, 0.56],
      back,
      before: 1,
      db: -1,
      torn: 0.07,
    },
    { source: 'chokedBreath', from: 0.1, to: 3.3, pitch: [0.88, 1.24], trembles: 57, torn: 0.07 },
  ]),
  scream('d', 4, 3.4, [
    { source: 'horrorShrieks', from: 1.1, to: 3.2, pitch: [0.62, 1.12], back, torn: 0.02 },
    {
      source: 'womanScreaming',
      from: 4.49,
      to: 5.7,
      pitch: [0.44, 0.66],
      back,
      before: 1.9,
      db: -2,
      torn: 0.04,
    },
    {
      source: 'chokedBreath',
      from: 0.1,
      to: 3.3,
      pitch: [0.74, 1.08],
      db: -3,
      trembles: 41,
      torn: 0.03,
    },
  ]),
  scream('e', 5, 4, [
    { source: 'hystericalScream', from: 10.36, to: 11.35, pitch: [0.46, 0.84], back, torn: 0.05 },
    {
      source: 'horrorShrieks',
      from: 4.4,
      to: 5.9,
      pitch: [0.46, 0.72],
      back,
      before: 1.3,
      db: -2,
      torn: 0.05,
    },
    {
      source: 'chokedBreath',
      from: 0.1,
      to: 3.3,
      pitch: [0.6, 0.96],
      db: -1,
      trembles: 49,
      torn: 0.05,
    },
  ]),
  scream('f', 6, 4.2, [
    { source: 'womanScreaming', from: 1.17, to: 2.1, pitch: [0.42, 0.88], back, torn: 0.02 },
    {
      source: 'horrorShrieks',
      from: 0.6,
      to: 2.9,
      pitch: [0.56, 0.74],
      back,
      before: 1.1,
      db: -2,
      torn: 0.02,
    },
    {
      source: 'chokedBreath',
      from: 0.1,
      to: 3.3,
      pitch: [0.56, 0.9],
      db: -2,
      trembles: 55,
      torn: 0.02,
    },
  ]),
];

/** As loud as this at its loudest: 150 ms of it above 200 Hz, about what a phone gives of it (dB). */
export const SCREAM_DB = -8.5;
/** What is left of it after the cut: the trees' answer (s, `ECHO` in the client's `rush-screams.ts`). */
export const ECHO = 0.35;

function seeded(seed: number): () => number {
  let s = seed * 7919;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

const ramp = (at: number, points: readonly (readonly [number, number])[]) => {
  const i = points.findIndex(([t]) => t > at);
  if (i <= 0) return points.at(i === 0 ? 0 : -1)![1];
  const [[a, from], [b, to]] = [points[i - 1]!, points[i]!];
  return from + ((to - from) * (at - a)) / (b - a);
};

/** The loudness of `x` over `ms` round each sample. */
function loudness(x: Samples, ms: number): Samples {
  const half = Math.trunc((ms * RATE) / 2000);
  const sums = new Float64Array(x.length + 1);
  for (let i = 0; i < x.length; i++) sums[i + 1] = sums[i]! + x[i]! ** 2;
  return x.map((_, i) => {
    const [a, b] = [Math.max(0, i - half), Math.min(x.length, i + half)];
    return Math.sqrt((sums[b]! - sums[a]!) / (2 * half));
  });
}

/** How loud its loudest 150 ms are above 200 Hz (dB). */
export function loudest(x: Samples): number {
  const long = new Float64Array(x.length + 4096);
  long.set(x);
  return 20 * Math.log10(loudness(shaped(long, 200), 150).reduce((m, v) => Math.max(m, v), 1e-9));
}

/** How fast a torn voice changes its mind, a sample; and what smoothing takes from it. */
const TEARS = (2 * Math.PI * 45) / RATE;
const LOSES = Math.sqrt(3) * Math.sqrt(4 / TEARS);

/** One throat, its pitch sliding from end to end, brought to one level. */
function piece(recording: Samples, t: Throat, random: () => number): Samples {
  const x = recording.slice(Math.trunc(t.from * RATE), Math.trunc(t.to * RATE));
  if (t.back) x.reverse();
  const [a, b] = t.pitch;
  const n = Math.trunc((2 * x.length) / (a + b));
  const out: number[] = [];
  // (Two steps of smoothing leave what wavers about 30 times a second.)
  let [jolt, tear] = [0, 0];
  for (
    let i = 0, at = 0;
    i <= n && at < x.length - 1;
    i++, at += (a + ((b - a) * i) / n) * (1 + tear)
  ) {
    if (t.torn) {
      jolt += (random() * 2 - 1 - jolt) * TEARS;
      tear += (jolt * t.torn * LOSES - tear) * TEARS;
    }
    const j = Math.trunc(at);
    out.push(x[j]! + (x[j + 1]! - x[j]!) * (at - j));
  }
  const y = shaped(Float64Array.from(out), t.low ?? 250, 9000);
  const level = loudness(y, 40).sort();
  const gain = 10 ** ((t.db ?? 0) / 20) / (level[Math.trunc(level.length * 0.9)]! + 1e-9);
  // (It comes in over a while where another is at it already, and is cut off.)
  const comes = (t.before === undefined ? 0.004 : 0.25) * RATE;
  const goes = (t.before ? 0.5 : 0.08) * RATE;
  return y.map((v, i) => {
    const left = Math.min(1, (y.length - 1 - i) / goes);
    return v * gain * Math.min(1, i / comes) * Math.sin((left * Math.PI) / 2) ** 2;
  });
}

/** A throat that gives way: its level trembles `hz` times a second, never evenly. */
function trembling(x: Samples, hz: number, depth: number, random: () => number): Samples {
  const waver = Array.from({ length: 14 }, (_, i): [number, number] => [
    (i * x.length) / 13,
    hz * (1 + 0.5 * (random() - 0.5)),
  ]);
  let turn = 0;
  return x.map((v, i) => {
    turn += (2 * Math.PI * ramp(i, waver)) / RATE;
    return v * (1 - depth * (0.5 + 0.5 * Math.sin(turn)) ** 2);
  });
}

/** What the trees give back of it: late, dull and soon over. */
function echoed(x: Samples, random: () => number): Samples {
  const n = 0.5 * RATE;
  const late = Float64Array.from({ length: n }, (_, i) =>
    i < 0.02 * RATE ? 0 : (random() + random() - 1) * Math.exp(-i / RATE / 0.11),
  );
  const answer = shaped(late, 300, 3500);
  const power = Math.sqrt(answer.reduce((s, v) => s + v * v, 0));
  const out = new Float64Array(x.length + n);
  out.set(x);
  for (let i = 0; i < x.length; i++) {
    const v = (0.16 * x[i]!) / power;
    if (v !== 0) for (let j = 960; j < n; j++) out[i + j]! += v * answer[j]!;
  }
  return out;
}

/**
 * How strong it is so long before the cut (s). It is level until the last second and a half; on a
 * longer run its creature comes closer all that while, which is what makes it grow.
 */
const RISES = [
  [-4.2, 0.46],
  [-1.55, 0.48],
  [-0.12, 1],
  [0, 1],
] as const;

const GIVEN_BACK = 0.3;

export function makeScream(s: Scream, recording: (source: SourceKey) => Samples): Samples {
  const random = seeded(s.seed);
  const n = Math.round(s.seconds * RATE);
  const mixed = new Float64Array(n);
  for (const t of s.throats) {
    const one = piece(recording(t.source), t, random);
    const x = t.trembles ? trembling(one, t.trembles, 0.5, random) : one;
    // All of them end at the cut, or so long before it.
    const at = n - x.length - Math.round((t.before ?? 0) * RATE);
    for (let i = Math.max(0, -at); i < x.length; i++) mixed[at + i]! += x[i]!;
  }
  const comes = 0.004 * RATE;
  // Where one throat gives way to another it would sink: what it is made of is level, and then rises.
  const level = loudness(mixed, 260);
  const even = s.throats.some((t) => t.torn) ? mixed.map((v, i) => v / (level[i]! + 0.05)) : mixed;
  const risen = even.map((v, i) => v * Math.min(1, i / comes) * ramp((i - n) / RATE, RISES));
  // (Making it dense takes half of that away again; a little of it is given back.)
  const pressed = dense(risen, 1.6).map((v, i) => v * ramp((i - n) / RATE, RISES) ** GIVEN_BACK);
  const whole = echoed(pressed, random).slice(0, n + Math.round(ECHO * RATE));
  const out = whole.map((v, i) => v * Math.min(1, (whole.length - 1 - i) / (0.2 * RATE)));
  const gain = 10 ** ((SCREAM_DB - loudest(out)) / 20);
  return out.map((v) => v * gain);
}
