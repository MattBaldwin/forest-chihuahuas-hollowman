/**
 * The few things done to recordings of blows that ffmpeg has no filter for (#487): each layer starts
 * on its own onset and ends before whatever its recording strikes next, and their sum only fades
 * once it has begun to. All of it on mono samples at `RATE`; nothing here makes a sound of its own.
 */
export const RATE = 48_000;

export type Samples = Float64Array<ArrayBuffer>;

/** In-place radix-2 FFT (`inverse`: unscaled). */
export function fft(re: Samples, im: Samples, inverse = false): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j]!, re[i]!];
      [im[i], im[j]] = [im[j]!, im[i]!];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const step = ((inverse ? 2 : -2) * Math.PI) / len;
    for (let k = 0; k < len / 2; k++) {
      const [wr, wi] = [Math.cos(step * k), Math.sin(step * k)];
      for (let i = k; i < n; i += len) {
        const j = i + len / 2;
        const xr = re[j]! * wr - im[j]! * wi;
        const xi = re[j]! * wi + im[j]! * wr;
        re[j] = re[i]! - xr;
        im[j] = im[i]! - xi;
        re[i] = re[i]! + xr;
        im[i] = im[i]! + xi;
      }
    }
  }
}

/** A rise or dip around a frequency: Hz, dB and its width in octaves. */
export type Peak = readonly [hz: number, db: number, octaves: number];

/** Cuts below `low` and above `high` (12 dB an octave) and shapes the rest, without any delay. */
export function shaped(x: Samples, low = 0, high = 0, peaks: readonly Peak[] = []): Samples {
  let n = 1;
  while (n < x.length + 4096) n *= 2;
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  re.set(x);
  fft(re, im);
  for (let i = 0; i < n; i++) {
    const f = (Math.min(i, n - i) * RATE) / n + 1e-6;
    let g = 1 / n;
    if (low) g /= Math.sqrt(1 + (low / f) ** 4);
    if (high) g /= Math.sqrt(1 + (f / high) ** 4);
    for (const [hz, db, octaves] of peaks)
      g *= 10 ** ((db / 20) * Math.exp(-((Math.log2(f / hz) / octaves) ** 2)));
    re[i] = re[i]! * g;
    im[i] = im[i]! * g;
  }
  fft(re, im, true);
  return re.slice(0, x.length);
}

const most = (x: Samples) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

/** The mean of `x` over `w` samples round each. */
function around(x: Samples, w: number): Samples {
  const sum = new Float64Array(x.length + 1);
  for (let i = 0; i < x.length; i++) sum[i + 1] = sum[i]! + x[i]!;
  const at = (i: number) => sum[Math.min(x.length, Math.max(0, i))]!;
  return x.map((_, i) => (at(i + w / 2) - at(i - w / 2)) / w);
}

/** How loud it is at each moment, over `ms`: longer than one swing of the lowest note. */
const loudness = (x: Samples, ms = 24): Samples =>
  around(
    x.map((v) => v * v),
    (ms * RATE) / 1000,
  ).map((v) => Math.sqrt(Math.max(0, v)));

export interface Knock {
  /** Seconds in: where it was quietest before, and where the knock is loudest. */
  from: number;
  at: number;
  /** Against its first strike (dB). */
  db: number;
}

/** Where it grows louder again by more than `up` dB once it has begun to fade, after `after` seconds. */
export function knocks(x: Samples, after = 0.07, up = 2, floor = -36): Knock[] {
  const every = 0.002 * RATE;
  const loud = loudness(x);
  const e = Float64Array.from(
    { length: Math.ceil(x.length / every) },
    (_, i) => 20 * Math.log10(loud[i * every]! + 1e-9),
  );
  let k = 0;
  for (let i = 0; i < Math.min(30, e.length); i++) if (e[i]! > e[k]!) k = i;
  const first = e[k]!;
  const out: Knock[] = [];
  let low = k;
  for (let i = k + 1; i < e.length; i++) {
    if (e[i]! < e[low]!) low = i;
    if ((i - k) * 0.002 < after || e[i]! - first <= floor || e[i]! <= e[low]! + up) continue;
    let j = i;
    while (j < e.length - 1 && e[j + 1]! >= e[j]!) j++;
    out.push({ from: low * 0.002, at: j * 0.002, db: e[j]! - first });
    low = i = j;
  }
  return out;
}

/** Only the first strike of a recording: faded out before the next one. */
function firstStrike(x: Samples): Samples {
  let next = knocks(x, 0.05, 1.5, -50)[0]?.from ?? Infinity;
  // (Nor a click, which only the high notes show.)
  const high = loudness(shaped(x, 1000), 6);
  const e: number[] = [];
  for (let i = 0; i < x.length; i += 96) e.push(20 * Math.log10(high[i]! + 1e-9));
  const top = Math.max(...e);
  for (let i = 30; i < e.length; i++)
    if (e[i]! > top - 32 && e[i]! > Math.min(...e.slice(i - 12, i)) + 6) {
      next = Math.min(next, i * 0.002 - 0.012);
      break;
    }
  if (next === Infinity) return x;
  const n = Math.max(Math.trunc(0.07 * RATE), Math.trunc((next - 0.004) * RATE));
  const s = x.slice(0, n);
  const fade = Math.min(Math.trunc(0.05 * RATE), s.length >> 1);
  for (let i = 0; i < fade; i++)
    s[s.length - fade + i]! *= Math.cos((Math.PI / 2) * (i / (fade - 1))) ** 2;
  return s;
}

/** One strike out of a recording, and what becomes of it. */
export interface Strike {
  /** Where in the recording (s), and for how long at most. */
  start: number;
  length?: number;
  pitch?: number;
  low?: number;
  high?: number;
  peaks?: readonly Peak[];
  /** How soon it has died away after its first 30 ms (time constant, s). */
  fades: number;
  db?: number;
}

/** That strike, from its onset on, at full level less `db`. */
export function strike(recording: Samples, s: Strike): Samples {
  const from = Math.max(0, Math.trunc(s.start * RATE));
  let x = recording.slice(from, from + Math.trunc((s.length ?? 0.4) * RATE));
  const pitch = s.pitch ?? 1;
  if (pitch !== 1) {
    const was = x;
    x = Float64Array.from({ length: Math.ceil((was.length - 1) / pitch) }, (_, i) => {
      const at = i * pitch;
      const j = Math.trunc(at);
      return was[j]! + (was[j + 1]! - was[j]!) * (at - j);
    });
  }
  const loud = 0.18 * most(x);
  const onset = x.findIndex((v) => Math.abs(v) > loud);
  x = firstStrike(shaped(x.slice(Math.max(0, onset - 0.002 * RATE)), s.low, s.high, s.peaks));
  const [comes, goes] = [0.001 * RATE, Math.min(x.length, 0.03 * RATE)];
  x = x.map((v, i) => {
    const fade = Math.exp(-Math.max(0, i / RATE - 0.03) / s.fades);
    return v * fade * Math.min(1, i / (comes - 1)) * Math.min(1, (x.length - 1 - i) / (goes - 1));
  });
  const gain = 10 ** ((s.db ?? 0) / 20) / (most(x) + 1e-9);
  return x.map((v) => v * gain);
}

export function sum(layers: readonly Samples[]): Samples {
  const out = new Float64Array(Math.max(...layers.map((l) => l.length)));
  for (const l of layers) for (let i = 0; i < l.length; i++) out[i]! += l[i]!;
  return out;
}

/** Brings the body up under its own attack, and rounds its peaks off. */
export function dense(x: Samples, drive: number): Samples {
  const top = most(x);
  const keeps = Math.exp(-1 / (0.006 * RATE));
  let held = 0;
  const pressed = x.map((v) => {
    held = Math.max(Math.abs(v) / top, held * keeps);
    return v / Math.sqrt(Math.max(held, 0.02));
  });
  const peak = most(pressed);
  return pressed.map((v) => Math.tanh((drive * v) / peak) / Math.tanh(drive));
}

/** Once it has begun to fade it only fades: lumps in its tail are levelled. */
export function falling(x: Samples): Samples {
  let out = x;
  for (let pass = 0; pass < 3; pass++) {
    const e = loudness(out).map((v) => v + 1e-9);
    let k = 0;
    for (let i = 0; i < Math.min(0.06 * RATE, e.length); i++) if (e[i]! > e[k]!) k = i;
    let least = Infinity;
    const g = e.map((v, i) => (i < k ? 1 : (least = Math.min(least, v)) / v));
    // (Evened out over 20 ms; beyond its ends it is as it is there.)
    const w = 0.02 * RATE;
    const wide = new Float64Array(g.length + w);
    wide.fill(g[0]!, 0, w / 2);
    wide.set(g, w / 2);
    wide.fill(g.at(-1)!, w / 2 + g.length);
    const even = around(wide, w);
    const was = out;
    out = was.map((v, i) => v * even[i + w / 2]!);
  }
  return out;
}

const mean = (x: Samples, n: number) => {
  let s = 0;
  for (let i = 0; i < Math.min(n, x.length); i++) s += x[i]! ** 2;
  return s / Math.min(n, x.length);
};

/** Its level in the first 150 ms above 200 Hz (dB): about what a phone's speaker gives of it. */
export function onPhone(x: Samples): number {
  const long = new Float64Array(Math.min(x.length, 0.4 * RATE) + 4096);
  long.set(x.subarray(0, 0.4 * RATE));
  return 10 * Math.log10(mean(shaped(shaped(long, 200), 200), 0.15 * RATE) + 1e-12);
}

/** Set to that level, its peaks rounded off below full scale. */
export function levelled(x: Samples, db: number): Samples {
  const [knee, top] = [0.6, 0.85];
  let out = x;
  for (let pass = 0; pass < 6; pass++) {
    const gain = 10 ** ((db - onPhone(out)) / 20);
    out = out.map((v) => {
      const y = v * gain;
      const over = Math.abs(y) - knee;
      return over > 0 ? Math.sign(y) * (knee + (top - knee) * Math.tanh(over / (top - knee))) : y;
    });
  }
  return out;
}
