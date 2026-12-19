/**
 * The demo video's sounds, synthesized from seeded noise and oscillators (no recordings, so
 * there is nothing third-party to license; they are dedicated CC0 in ASSETS.md). Each sound
 * is a pure function of its seed.
 */
import { createRng } from '@fch/shared';
import type { SoundId } from '../../../apps/client/src/lookdev/demo/timeline';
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
  type Stereo,
  stereoSilence,
  white,
} from './dsp';

/** Low, slowly beating drone under the cards: detuned saws through a low-pass, plus wind. */
function drone(seconds: number): Stereo {
  const rng = createRng('demo-sound:drone');
  const out = stereoSilence(seconds);
  const notes = [41.2, 41.5, 61.7, 82.1, 87.3];
  notes.forEach((f, k) => {
    const wob = 0.05 + k * 0.013;
    const tone = osc(
      seconds,
      (t) => f * (1 + 0.003 * Math.sin(2 * Math.PI * wob * t)),
      'saw',
      k / 7,
    );
    biquad(tone, 'lowpass', 220 + k * 40, 0.9);
    addStereo(out, pan(tone, k % 2 ? 0.35 : -0.35), 0, k > 2 ? 0.12 : 0.22);
  });
  const air = biquad(
    pink(rng, seconds),
    'bandpass',
    (i) => 500 + 250 * Math.sin(i / SAMPLE_RATE / 3),
    0.8,
  );
  addStereo(out, pan(air, 0), 0, 0.25);
  normalize(out.left, 0.8);
  normalize(out.right, 0.8);
  return out;
}

/** Night forest: wind in the pines, leaf rustles, two crickets and one owl. */
function ambience(seconds: number): Stereo {
  const rng = createRng('demo-sound:ambience');
  const out = stereoSilence(seconds);
  // Wind: two independent channels of pink noise with slow swells.
  for (const [side, seed] of [
    [-0.6, 'l'],
    [0.6, 'r'],
  ] as const) {
    const r = rng.fork(seed);
    const phase = r.float(0, 6);
    const wind = biquad(
      pink(r, seconds),
      'lowpass',
      (i) => 380 + 220 * Math.sin(i / SAMPLE_RATE / 5 + phase),
    );
    shape(wind, (t) => 0.55 + 0.45 * Math.sin(t * 0.21 + phase) * Math.sin(t * 0.077 + 1));
    addStereo(out, pan(wind, side), 0, 0.9);
  }
  // Leaves: band-passed noise bursts.
  for (let t = rng.float(0.5, 2); t < seconds - 2; t += rng.float(1.5, 4)) {
    const len = rng.float(0.6, 1.6);
    const leaf = biquad(white(rng, len), 'bandpass', rng.float(2500, 5000), 0.7);
    shape(leaf, (u) => Math.sin((Math.PI * u) / len) ** 2);
    addStereo(out, pan(leaf, rng.float(-0.8, 0.8)), t, rng.float(0.05, 0.12));
  }
  // Crickets: trains of three short 4–5 kHz pulses.
  for (const [pitch, side, gap] of [
    [4600, -0.5, 0.85],
    [4150, 0.7, 1.15],
  ] as const) {
    const chirp = silence(0.12);
    const tone = osc(0.12, () => pitch);
    for (let p = 0; p < 3; p++) {
      const pulse = shape(tone.slice(0, Math.round(0.018 * SAMPLE_RATE)), (u) =>
        Math.sin((Math.PI * u) / 0.018),
      );
      mixInto(chirp, pulse, p * 0.035);
    }
    for (let t = rng.float(0, 1); t < seconds - 0.2; t += gap + rng.float(-0.1, 0.12)) {
      // Crickets pause now and then.
      if (rng.float(0, 1) < 0.15) continue;
      addStereo(out, pan(chirp, side), t, 0.05);
    }
  }
  // One distant owl: "hoo ... hoo-hoo", low and reverberant.
  const owl = silence(2.2);
  for (const [at, len] of [
    [0, 0.45],
    [0.8, 0.22],
    [1.1, 0.5],
  ] as const) {
    const hoot = osc(len, (t) => 360 - 25 * (t / len) + 4 * Math.sin(2 * Math.PI * 6 * t));
    shape(hoot, (t) => Math.sin((Math.PI * t) / len) ** 1.5);
    mixInto(owl, hoot, at);
  }
  addStereo(out, pan(biquad(reverb(owl, 0.55, 1.5, 1.2), 'lowpass', 1500), 0.55), 21, 0.07);
  normalize(out.left, 0.8);
  normalize(out.right, 0.8);
  return out;
}

/** A small campfire: low roar, hiss, and random crackles and pops. */
function fire(seconds: number): Stereo {
  const rng = createRng('demo-sound:fire');
  const out = stereoSilence(seconds);
  const roar = biquad(brown(rng, seconds), 'lowpass', 260);
  shape(roar, (t) => 0.7 + 0.3 * Math.sin(t * 1.3) * Math.sin(t * 3.7));
  addStereo(out, pan(roar, 0), 0, 0.7);
  const hiss = biquad(white(rng, seconds), 'highpass', 3500);
  addStereo(out, pan(hiss, 0), 0, 0.025);
  for (let t = 0; t < seconds - 0.1; t += -Math.log(1 - rng.float(0, 0.999)) / 9) {
    const big = rng.float(0, 1) < 0.08;
    const len = big ? rng.float(0.02, 0.05) : rng.float(0.002, 0.012);
    const crack = biquad(white(rng, len + 0.03), 'highpass', big ? 900 : rng.float(1500, 4000));
    shape(crack, ad(0.0005, len / 3));
    addStereo(
      out,
      pan(crack, rng.float(-0.4, 0.4)),
      t,
      big ? rng.float(0.5, 0.9) : rng.float(0.1, 0.45),
    );
  }
  normalize(out.left, 0.8);
  normalize(out.right, 0.8);
  return out;
}

/** A deep, rough growl in the distance: jittery low saw and noise, rumbling and reverberant. */
function growl(): Stereo {
  const rng = createRng('demo-sound:growl');
  const len = 2.6;
  const jitter = white(rng, len);
  biquad(jitter, 'lowpass', 12);
  normalize(jitter, 1);
  const voice = osc(
    len,
    (t) => 58 + 9 * jitter[Math.floor(t * SAMPLE_RATE)]! - 6 * (t / len),
    'saw',
  );
  const sub = osc(len, (t) => 29 + 4 * jitter[Math.floor(t * SAMPLE_RATE)]!, 'sine');
  const rasp = biquad(white(rng, len), 'bandpass', 380, 1.4);
  const sum = silence(len);
  mixInto(sum, voice, 0, 0.6);
  mixInto(sum, sub, 0, 0.5);
  mixInto(sum, rasp, 0, 0.9);
  // Roughness: 26 Hz amplitude flutter, swelling in and dying away.
  shape(
    sum,
    (t) =>
      (0.65 + 0.35 * Math.sin(2 * Math.PI * 26 * t)) *
      Math.min(1, t / 0.5) *
      Math.min(1, (len - t) / 0.9),
  );
  biquad(sum, 'lowpass', 700, 0.9);
  const wet = normalize(reverb(sum, 0.45, 1.5, 1.3), 0.85);
  const out = pan(wet, -0.35);
  return out;
}

/** A small dog's double bark: pitch-dropping harmonic yips with a nasal formant. */
function bark(): Stereo {
  const rng = createRng('demo-sound:bark');
  const out = silence(1.2);
  for (const [at, f0, len] of [
    [0, 1050, 0.11],
    [0.19, 920, 0.14],
  ] as const) {
    const yip = silence(len);
    for (let h = 1; h <= 7; h++) {
      const partial = osc(
        len,
        (t) => h * f0 * (1 - 0.35 * (t / len)) * (1 + 0.04 * Math.exp(-t * 60)),
      );
      mixInto(yip, partial, 0, 1 / h);
    }
    mixInto(yip, biquad(white(rng, len), 'bandpass', 2500, 1), 0, 0.25);
    const formant = biquad(Float32Array.from(yip), 'bandpass', 1500, 2);
    for (let i = 0; i < yip.length; i++) yip[i] = yip[i]! * 0.4 + formant[i]! * 1.2;
    shape(yip, (t) => Math.min(1, t / 0.006) * Math.exp(-t / (len * 0.45)));
    mixInto(out, yip, at);
  }
  const wet = normalize(reverb(out, 0.18, 0.6, 0.6).slice(0, out.length), 0.9);
  return pan(wet, 0.25);
}

/** The flashlight switch: two tiny clicks. */
function click(): Stereo {
  const rng = createRng('demo-sound:click');
  const out = silence(0.4);
  for (const [at, f] of [
    [0, 3200],
    [0.045, 1800],
  ] as const) {
    const c = biquad(white(rng, 0.03), 'bandpass', f, 3);
    shape(c, ad(0.0003, 0.004));
    mixInto(out, c, at);
  }
  return pan(normalize(out, 0.9), 0.3);
}

/**
 * Jump-scare stinger: a half-second noise riser, then at 0.5 s a dissonant cluster hit with
 * a sub drop and a bending metallic screech, ringing out.
 */
function stinger(): Stereo {
  const rng = createRng('demo-sound:stinger');
  const len = 4;
  const hitAt = 0.5;
  const out = stereoSilence(len);
  const riser = biquad(
    white(rng, hitAt),
    'bandpass',
    (i) => 400 + 5000 * (i / (hitAt * SAMPLE_RATE)) ** 2,
    1.5,
  );
  shape(riser, (t) => (t / hitAt) ** 3);
  addStereo(out, pan(riser, 0), 0, 0.5);

  const body = len - hitAt;
  const cluster = silence(body);
  for (const f of [55, 58.3, 110, 155.6, 233.1, 246.9, 349.2, 370]) {
    for (const d of [-0.006, 0.006])
      mixInto(
        cluster,
        osc(body, () => f * (1 + d), 'saw', rng.float(0, 1)),
        0,
        0.14,
      );
  }
  biquad(cluster, 'lowpass', (i) => 7000 * Math.exp(-i / SAMPLE_RATE / 0.5) + 500);
  shape(cluster, ad(0.004, 0.9));
  const screech = osc(
    body,
    (t) => 1900 * (1 - 0.45 * Math.min(1, t / 1.2)) * (1 + 0.02 * Math.sin(2 * Math.PI * 9 * t)),
    'saw',
  );
  biquad(screech, 'bandpass', 2200, 2);
  shape(screech, ad(0.01, 0.6));
  const boom = osc(body, (t) => 38 + 60 * Math.exp(-t * 18));
  shape(boom, ad(0.002, 0.45));
  const crash = biquad(white(rng, body), 'highpass', 1200);
  shape(crash, ad(0.001, 0.15));
  const hit = silence(body);
  mixInto(hit, cluster, 0, 1);
  mixInto(hit, screech, 0, 0.35);
  mixInto(hit, boom, 0, 1.1);
  mixInto(hit, crash, 0, 0.5);
  const wet = reverb(hit, 0.3, 0.5, 1.1);
  addStereo(out, { left: wet, right: Float32Array.from(wet) }, hitAt, 1);
  normalize(out.left, 0.95);
  normalize(out.right, 0.95);
  return out;
}

/** Longest each sound is ever used for (the mix trims it to the cue). */
export const SOUND_LENGTHS: Record<SoundId, number> = {
  drone: 30,
  ambience: 46,
  fire: 29,
  growl: 4.1,
  bark: 1.2,
  click: 0.4,
  stinger: 4,
};

export function renderSound(id: SoundId): Stereo {
  switch (id) {
    case 'drone':
      return drone(SOUND_LENGTHS.drone);
    case 'ambience':
      return ambience(SOUND_LENGTHS.ambience);
    case 'fire':
      return fire(SOUND_LENGTHS.fire);
    case 'growl':
      return growl();
    case 'bark':
      return bark();
    case 'click':
      return click();
    case 'stinger':
      return stinger();
  }
}
