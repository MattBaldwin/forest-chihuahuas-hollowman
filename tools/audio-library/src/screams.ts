/**
 * What a Hollowed screams as it starts to run at someone (#492): campers' voices gone wrong. A
 * man's scream drawn down a little, a second throat tearing over it, and under both the same
 * scream an octave lower. All of it is recorded people; what is done to them is pitch, tremor and
 * a little of the forest's echo (`dsp.ts`). Six takes, each from other screams, each starting at
 * once and over within two seconds. `pnpm audio:build` makes them.
 */
import { dense, RATE, shaped, sum, type Peak, type Samples } from './dsp';
import type { SourceKey } from './library';

/** Part of a recording: where it begins and ends (s), and its pitch at either end of that. */
export interface Throat {
  source: SourceKey;
  from: number;
  to: number;
  pitch: readonly [from: number, to: number];
}

export interface Scream {
  /** File name and asset ref: `creature/<name>`. */
  name: string;
  category: 'creature';
  description: string;
  /** The scream itself, and what tears over it. */
  voice: Throat;
  over: Throat;
  /** Seeds the wavering of its tremor. */
  seed: number;
  channels: 1;
  /** Bitrate of the Opus file, kbit/s: one voice needs no more. */
  opus: number;
}

const scream = (
  take: string,
  seed: number,
  voice: readonly [from: number, to: number, pitch: number, falls: number],
  over: readonly [source: SourceKey, from: number, to: number, pitch: number, falls: number],
): Scream => ({
  name: `rush-scream-${take}`,
  category: 'creature',
  description: 'A Hollowed starts to run at someone: a human scream gone wrong',
  voice: {
    source: 'manScreaming',
    from: voice[0],
    to: voice[1],
    pitch: [voice[2], voice[3]],
  },
  over: { source: over[0], from: over[1], to: over[2], pitch: [over[3], over[4]] },
  seed,
  channels: 1,
  opus: 30,
});

/** The first is the one the owner heard on its page. */
export const SCREAMS: readonly Scream[] = [
  scream('a', 1, [14.93, 16.28, 0.9, 0.84], ['womanScreaming', 4.47, 5.8, 0.94, 0.86]),
  scream('b', 2, [10.34, 11.66, 0.88, 0.8], ['loudScream', 1.02, 1.97, 0.86, 0.78]),
  scream('c', 3, [5.17, 6.5, 0.95, 0.86], ['womanScreaming', 1.2, 1.97, 0.84, 0.72]),
  scream('d', 4, [24.5, 25.6, 0.82, 0.78], ['hystericalScream', 10.28, 11.3, 0.78, 0.7]),
  scream('e', 5, [19.2, 20.2, 0.86, 0.72], ['hystericalScream', 7.33, 8.16, 0.72, 0.64]),
  scream('f', 6, [1.1, 2.5, 0.93, 0.9], ['womanScreaming', 4.49, 5.8, 0.82, 0.94]),
];

/** As loud as this at its loudest: 150 ms of it above 200 Hz, about what a phone gives of it (dB). */
export const SCREAM_DB = -7.5;
/** It is over by then (s): the sim counts a scream as sounding for two (`rush-voice.ts`). */
export const LONGEST = 1.95;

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

interface Piece {
  low?: number;
  high?: number;
  peaks?: readonly Peak[];
  db?: number;
  /** Its pitch against the throat's own. */
  times?: number;
}

/** One throat, its pitch sliding from end to end, brought to one level. */
function piece(recording: Samples, throat: Throat, { low = 120, high = 9000, ...p }: Piece) {
  const x = recording.slice(Math.trunc(throat.from * RATE), Math.trunc(throat.to * RATE));
  const [a, b] = [throat.pitch[0] * (p.times ?? 1), throat.pitch[1] * (p.times ?? 1)];
  const n = Math.trunc((2 * x.length) / (a + b));
  const out: number[] = [];
  for (let i = 0, at = 0; i <= n && at < x.length - 1; i++, at += a + ((b - a) * i) / n) {
    const j = Math.trunc(at);
    out.push(x[j]! + (x[j + 1]! - x[j]!) * (at - j));
  }
  const y = shaped(Float64Array.from(out), low, high, p.peaks);
  const level = loudness(y, 40).sort();
  const gain = 10 ** ((p.db ?? 0) / 20) / (level[Math.trunc(level.length * 0.95)]! + 1e-9);
  const [comes, goes] = [0.004 * RATE, 0.08 * RATE];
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

export function makeScream(s: Scream, recording: (source: SourceKey) => Samples): Samples {
  const random = seeded(s.seed);
  const voice = recording(s.voice.source);
  const over = { low: 300, db: -4 };
  const under = piece(voice, s.voice, { times: 0.55, high: 1800, db: -9 });
  const lower = [
    [0, 1],
    [1.2, 1],
    [1.45, 0],
  ] as const;
  const mixed = sum([
    piece(voice, s.voice, { peaks: [[1400, 4, 0.8]] }),
    trembling(piece(recording(s.over.source), s.over, over), 64, 0.55, random),
    trembling(
      under.map((v, i) => v * ramp(i / RATE, lower)),
      38,
      0.6,
      random,
    ),
  ]);
  // (At full cry at once, and given out at the end.)
  const cry = [
    [0, 0.8],
    [0.12, 1],
    [1.1, 1],
    [1.6, 0.55],
  ] as const;
  const x = echoed(
    dense(
      mixed.map((v, i) => v * ramp(i / RATE, cry)),
      1.8,
    ),
    random,
  );
  const n = Math.min(x.length, Math.trunc(LONGEST * RATE));
  const out = x.slice(0, n).map((v, i) => v * Math.min(1, (n - 1 - i) / (0.3 * RATE)));
  const gain = 10 ** ((SCREAM_DB - loudest(out)) / 20);
  return out.map((v) => v * gain);
}
