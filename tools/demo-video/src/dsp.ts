/**
 * Small DSP kit for the demo video's procedural sounds. Everything is sample-exact and seeded,
 * so the sounds are identical on every render.
 */
import type { Rng } from '@fch/shared';

export const SAMPLE_RATE = 48_000;

export type Mono = Float32Array;

/** A stereo buffer. */
export interface Stereo {
  left: Float32Array;
  right: Float32Array;
}

export function samples(seconds: number): number {
  return Math.round(seconds * SAMPLE_RATE);
}

export function silence(seconds: number): Mono {
  return new Float32Array(samples(seconds));
}

export function white(rng: Rng, seconds: number): Mono {
  const out = silence(seconds);
  for (let i = 0; i < out.length; i++) out[i] = rng.float(-1, 1);
  return out;
}

/** Pink noise (Paul Kellet's economy filter). */
export function pink(rng: Rng, seconds: number): Mono {
  const out = silence(seconds);
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  for (let i = 0; i < out.length; i++) {
    const w = rng.float(-1, 1);
    b0 = 0.99765 * b0 + w * 0.099046;
    b1 = 0.963 * b1 + w * 0.2965164;
    b2 = 0.57 * b2 + w * 1.0526913;
    out[i] = (b0 + b1 + b2 + w * 0.1848) * 0.2;
  }
  return out;
}

/** Brown (red) noise: leaky-integrated white noise. */
export function brown(rng: Rng, seconds: number): Mono {
  const out = silence(seconds);
  let y = 0;
  for (let i = 0; i < out.length; i++) {
    y = (y + rng.float(-1, 1) * 0.02) * 0.998;
    out[i] = y * 3.5;
  }
  return out;
}

export type BiquadType = 'lowpass' | 'highpass' | 'bandpass';

/**
 * RBJ cookbook biquad, applied in place. `freq` may be a function of the sample index for
 * sweeps (coefficients are then recomputed every 32 samples).
 */
export function biquad(
  x: Mono,
  type: BiquadType,
  freq: number | ((i: number) => number),
  q = Math.SQRT1_2,
): Mono {
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let a1 = 0;
  let a2 = 0;
  const coeffs = (f: number) => {
    const w = (2 * Math.PI * Math.min(f, SAMPLE_RATE * 0.45)) / SAMPLE_RATE;
    const cos = Math.cos(w);
    const alpha = Math.sin(w) / (2 * q);
    const a0 = 1 + alpha;
    if (type === 'lowpass') {
      b0 = (1 - cos) / 2 / a0;
      b1 = (1 - cos) / a0;
      b2 = b0;
    } else if (type === 'highpass') {
      b0 = (1 + cos) / 2 / a0;
      b1 = -(1 + cos) / a0;
      b2 = b0;
    } else {
      b0 = alpha / a0;
      b1 = 0;
      b2 = -alpha / a0;
    }
    a1 = (-2 * cos) / a0;
    a2 = (1 - alpha) / a0;
  };
  const f = typeof freq === 'number' ? () => freq : freq;
  coeffs(f(0));
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < x.length; i++) {
    if (typeof freq !== 'number' && i % 32 === 0) coeffs(f(i));
    const x0 = x[i]!;
    const y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
    x[i] = y0;
  }
  return x;
}

/** Multiply in place by `env(t)` (t in seconds). */
export function shape(x: Mono, env: (t: number) => number): Mono {
  for (let i = 0; i < x.length; i++) x[i]! *= env(i / SAMPLE_RATE);
  return x;
}

/** Attack/decay envelope: linear attack, exponential decay with time constant `tau`. */
export function ad(attack: number, tau: number): (t: number) => number {
  return (t) => (t < attack ? t / attack : Math.exp(-(t - attack) / tau));
}

/** Add `src` into `dst` at `at` seconds with gain `g`. */
export function mixInto(dst: Mono, src: Mono, at: number, g = 1): Mono {
  const o = samples(at);
  for (let i = 0; i < src.length && o + i < dst.length; i++) {
    if (o + i >= 0) dst[o + i]! += src[i]! * g;
  }
  return dst;
}

/** An oscillator with a time-varying frequency (Hz) and waveform. */
export function osc(
  seconds: number,
  freq: (t: number) => number,
  wave: 'sine' | 'saw' | 'square' = 'sine',
  phase = 0,
): Mono {
  const out = silence(seconds);
  let p = phase;
  for (let i = 0; i < out.length; i++) {
    const t = i / SAMPLE_RATE;
    p += freq(t) / SAMPLE_RATE;
    p -= Math.floor(p);
    out[i] =
      wave === 'sine' ? Math.sin(2 * Math.PI * p) : wave === 'saw' ? 2 * p - 1 : p < 0.5 ? 1 : -1;
  }
  return out;
}

/**
 * Schroeder reverb (four combs, two allpasses). Returns a new buffer `tail` seconds longer
 * than the input, with `wet` of the reverb mixed in.
 */
export function reverb(x: Mono, wet: number, tail = 2, size = 1): Mono {
  const n = x.length + samples(tail);
  const input = new Float32Array(n);
  input.set(x);
  const combs = [1557, 1617, 1491, 1422].map((d) => Math.round(d * size * (SAMPLE_RATE / 44100)));
  const out = new Float32Array(n);
  for (const d of combs) {
    const buf = new Float32Array(d);
    let idx = 0;
    let lp = 0;
    for (let i = 0; i < n; i++) {
      const y = buf[idx]!;
      lp = y * 0.6 + lp * 0.4;
      buf[idx] = input[i]! + lp * 0.84;
      idx = (idx + 1) % d;
      out[i]! += y * 0.25;
    }
  }
  for (const d of [225, 556].map((v) => Math.round(v * (SAMPLE_RATE / 44100)))) {
    const buf = new Float32Array(d);
    let idx = 0;
    for (let i = 0; i < n; i++) {
      const b = buf[idx]!;
      const y = -out[i]! + b;
      buf[idx] = out[i]! + b * 0.5;
      idx = (idx + 1) % d;
      out[i] = y;
    }
  }
  for (let i = 0; i < n; i++) out[i] = input[i]! * (1 - wet) + out[i]! * wet;
  return out;
}

/** Scale so the loudest sample is `peak`. */
export function normalize(x: Mono, peak = 0.9): Mono {
  let m = 0;
  for (const v of x) m = Math.max(m, Math.abs(v));
  if (m > 0) for (let i = 0; i < x.length; i++) x[i]! *= peak / m;
  return x;
}

/** Place a mono source in the stereo field: pan -1 (left) to 1 (right), equal power. */
export function pan(x: Mono, p: number): Stereo {
  const a = ((p + 1) * Math.PI) / 4;
  return { left: x.map((v) => v * Math.cos(a)), right: x.map((v) => v * Math.sin(a)) };
}

export function stereoSilence(seconds: number): Stereo {
  return { left: silence(seconds), right: silence(seconds) };
}

export function addStereo(dst: Stereo, src: Stereo, at: number, g = 1): Stereo {
  mixInto(dst.left, src.left, at, g);
  mixInto(dst.right, src.right, at, g);
  return dst;
}

/** 16-bit PCM WAV (stereo, `SAMPLE_RATE`). Samples are clipped to [-1, 1]. */
export function encodeWav(s: Stereo): Buffer {
  const n = Math.min(s.left.length, s.right.length);
  const buf = Buffer.alloc(44 + n * 4);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + n * 4, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(SAMPLE_RATE, 24);
  buf.writeUInt32LE(SAMPLE_RATE * 4, 28);
  buf.writeUInt16LE(4, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(n * 4, 40);
  const pcm = (v: number) => Math.round(Math.max(-1, Math.min(1, v)) * 32767);
  for (let i = 0; i < n; i++) {
    buf.writeInt16LE(pcm(s.left[i]!), 44 + i * 4);
    buf.writeInt16LE(pcm(s.right[i]!), 46 + i * 4);
  }
  return buf;
}
