/**
 * PLACEHOLDER sound for the Hollowman look-dev clip (#137), synthesized from seeded noise so it
 * has nothing third-party to license. The owner's direction is recorded, realistic sound
 * (bible → Audio, `docs/design/audio-direction.md`); #138 brings that library, and these layers
 * are to be replaced by its Hollowman breathing, bark creaks and snaps, insects and fire. They
 * are marked as placeholders in ASSETS.md.
 *
 * Every layer follows the clip's frames (`simulateClip()`): the insects fade with his presence,
 * the fire dips as it gutters, his breathing and creaking swell as he nears, and every travel
 * jerk gets a bark snap.
 */
import { createRng } from '@fch/shared';
import type { ClipFrame } from '../../../apps/client/src/lookdev/hollowman-clip/script';
import {
  ad,
  addStereo,
  biquad,
  brown,
  mixInto,
  normalize,
  osc,
  pan,
  pink,
  reverb,
  SAMPLE_RATE,
  shape,
  silence,
  type Mono,
  type Stereo,
  stereoSilence,
  white,
} from './dsp';

/** A per-sample control curve from a per-frame value, smoothed (one-pole, `tau` seconds). */
export function controlCurve(
  frames: readonly ClipFrame[],
  fps: number,
  value: (f: ClipFrame) => number,
  tau = 0.15,
): Float32Array {
  const n = Math.ceil((frames.length / fps) * SAMPLE_RATE);
  const out = new Float32Array(n);
  const k = 1 - Math.exp(-1 / (tau * SAMPLE_RATE));
  let y = value(frames[0]!);
  for (let i = 0; i < n; i++) {
    const f = frames[Math.min(frames.length - 1, Math.floor((i / SAMPLE_RATE) * fps))]!;
    y += (value(f) - y) * k;
    out[i] = y;
  }
  return out;
}

function times(x: Mono, curve: Float32Array): Mono {
  for (let i = 0; i < x.length; i++) x[i]! *= curve[Math.min(i, curve.length - 1)]!;
  return x;
}

/** Wind through the pines: band-passed pink noise with slow swells. */
function wind(seconds: number): Stereo {
  const out = stereoSilence(seconds);
  for (const [side, seed] of [
    [-0.5, 'l'],
    [0.5, 'r'],
  ] as const) {
    const rng = createRng(`clip-sound:wind:${seed}`);
    const w = biquad(
      pink(rng, seconds),
      'bandpass',
      (i) => 380 + 160 * Math.sin(i / SAMPLE_RATE / 2.3),
      0.6,
    );
    shape(w, (t) => 0.55 + 0.45 * Math.sin(t * 0.37 + (side > 0 ? 1.7 : 0)) ** 2);
    addStereo(out, pan(w, side), 0, 0.5);
  }
  return out;
}

/** Crickets: short pulse trains on a high sine, each cricket at its own rate. */
function insects(seconds: number): Stereo {
  const out = stereoSilence(seconds);
  const rng = createRng('clip-sound:insects');
  for (let c = 0; c < 4; c++) {
    const f = rng.float(4200, 5200);
    const rate = rng.float(1.4, 2.3);
    const offset = rng.float(0, 1);
    const tone = osc(seconds, () => f);
    shape(tone, (t) => {
      const chirp = ((t * rate + offset) % 1) / rate;
      if (chirp > 0.14) return 0;
      return Math.sin(Math.PI * ((chirp * 30) % 1)) ** 2;
    });
    addStereo(out, pan(tone, rng.float(-0.8, 0.8)), 0, rng.float(0.05, 0.09));
  }
  return out;
}

/** Fire: a low roar plus random crackles. */
function fire(seconds: number): Mono {
  const rng = createRng('clip-sound:fire');
  const out = biquad(brown(rng, seconds), 'lowpass', 500);
  normalize(out, 0.3);
  for (let t = 0; t < seconds; t += rng.float(0.03, 0.25)) {
    const pop = biquad(
      shape(white(rng, 0.02), ad(0.0005, 0.004)),
      'highpass',
      rng.float(1500, 4000),
    );
    mixInto(out, pop, t, rng.float(0.1, 0.5));
  }
  return out;
}

/**
 * His breathing and creaking: slow, low, wet breaths (band-passed noise) over bark creaks (a
 * slowing train of clicks through a wooden resonance).
 */
function breathCreak(seconds: number): Mono {
  const rng = createRng('clip-sound:breath');
  const out = silence(seconds);
  const breath = biquad(
    pink(rng, seconds),
    'bandpass',
    (i) => 260 + 120 * Math.sin((i / SAMPLE_RATE) * 1.6),
    1.4,
  );
  biquad(breath, 'lowpass', 900);
  shape(breath, (t) => {
    const cycle = 4.1;
    const u = (t % cycle) / cycle;
    // Long drawn-in breath, a held pause, a ragged breath out.
    if (u < 0.42) return Math.sin((Math.PI * u) / 0.42) ** 2 * 0.7;
    if (u < 0.5) return 0;
    const v = (u - 0.5) / 0.5;
    return Math.sin(Math.PI * v) ** 1.5 * (0.8 + 0.2 * Math.sin(t * 37));
  });
  mixInto(out, normalize(breath, 0.6), 0);
  for (let t = 0.6; t < seconds; t += rng.float(1.8, 3.4)) {
    const len = rng.float(0.35, 0.8);
    const clicks = silence(len);
    let p = 0;
    while (p < len) {
      const click = shape(white(rng, 0.003), ad(0.0002, 0.0008));
      mixInto(clicks, click, p, rng.float(0.4, 1));
      p += 0.012 + (p / len) * 0.05;
    }
    biquad(clicks, 'bandpass', rng.float(220, 420), 6);
    mixInto(out, normalize(clicks, 0.5), t);
  }
  return reverb(out, 0.25, 1.5, 0.7).subarray(0, out.length) as Mono;
}

/** One bark snap: a sharp crack, a splinter tail and a dull knock in the wood. */
function barkSnap(seed: string): Mono {
  const rng = createRng(`clip-sound:snap:${seed}`);
  const out = silence(0.5);
  mixInto(out, biquad(shape(white(rng, 0.03), ad(0.0003, 0.006)), 'highpass', 1800), 0, 1);
  for (let k = 0; k < 5; k++) {
    const s = biquad(
      shape(white(rng, 0.02), ad(0.0002, 0.003)),
      'bandpass',
      rng.float(900, 3000),
      3,
    );
    mixInto(out, s, rng.float(0.008, 0.09), rng.float(0.3, 0.8));
  }
  const knock = shape(
    osc(0.3, (t) => 95 - 40 * t),
    ad(0.001, 0.05),
  );
  mixInto(out, knock, 0, 0.7);
  return normalize(out, 0.9);
}

/** Render the clip's sound for its frames. */
export function renderClipSound(frames: readonly ClipFrame[], fps: number): Stereo {
  const seconds = frames.length / fps;
  const out = stereoSilence(seconds);
  addStereo(out, wind(seconds), 0, 0.35);

  const bugs = insects(seconds);
  const bugCurve = controlCurve(frames, fps, (f) => f.insects, 0.2);
  times(bugs.left, bugCurve);
  times(bugs.right, bugCurve);
  addStereo(out, bugs, 0, 1);

  const flames = fire(seconds);
  times(
    flames,
    controlCurve(frames, fps, (f) => f.fireGutter / (1 + f.fireDistance / 3), 0.08),
  );
  addStereo(out, pan(flames, 0.2), 0, 0.9);

  const presence = breathCreak(seconds);
  times(
    presence,
    controlCurve(frames, fps, (f) => f.presence, 0.4),
  );
  addStereo(out, pan(presence, -0.1), 0, 0.85);

  frames.forEach((f, i) => {
    if (!f.snapped) return;
    const g = Math.min(1, 2.2 / Math.max(1.5, f.distance));
    addStereo(out, pan(barkSnap(String(i)), -0.15), i / fps, g);
  });
  normalize(out.left, 0.85);
  normalize(out.right, 0.85);
  return out;
}
