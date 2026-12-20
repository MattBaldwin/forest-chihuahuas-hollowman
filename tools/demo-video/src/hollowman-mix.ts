/**
 * The Hollowman look-dev clip's sound (#137), mixed from the recorded library (#138,
 * `apps/client/public/assets/audio/`). Every layer follows the clip's frames (`simulateClip()`):
 *
 * - the forest night ambience ducks with his presence (`ambientVolume`): the insects go quiet;
 * - the campfire dips as it gutters and fades with the player's distance from it;
 * - his presence loop (`presence.loopSound`, breathing) swells as he nears;
 * - every travel jerk plays the stop-motion's `snapSounds` (a branch snap and a wood creak),
 *   louder up close;
 * - a distant growl as he first appears.
 *
 * The creature sounds come from the content definitions, so another creature's clip would use
 * its own. Mixing is plain sample arithmetic on decoded PCM; `load` decodes a library file.
 */
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import type { ClipFrame } from '../../../apps/client/src/lookdev/hollowman-clip/script';
import { SAMPLE_RATE, type Stereo, stereoSilence } from './dsp';

/** Scene sounds that are not a creature's: the ambience the presence ducks, and the fire. */
export const CLIP_SCENE_SOUNDS = {
  ambience: 'audio/ambience/forest-night',
  fire: 'audio/foley/campfire-near',
  appear: 'audio/creature/hollowman-growl-distant',
} as const;

/** The ambience never drops below this share: the wind stays, the insects go. */
const AMBIENCE_FLOOR = 0.12;

/** A content asset ref (`audio/<category>/<name>`) to its library file. */
export function libraryFile(repoRoot: string, ref: string): string {
  return join(repoRoot, 'apps/client/public', ref.replace(/^audio\//, 'assets/audio/') + '.ogg');
}

/** Decode a file to 48 kHz stereo float PCM with ffmpeg. */
export function decodeWithFfmpeg(file: string, ffmpeg = process.env.FFMPEG ?? 'ffmpeg'): Stereo {
  const r = spawnSync(
    ffmpeg,
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-i',
      file,
      '-f',
      'f32le',
      '-ac',
      '2',
      '-ar',
      String(SAMPLE_RATE),
      '-',
    ],
    { maxBuffer: 1 << 30 },
  );
  if (r.status !== 0) throw new Error(`could not decode ${file}: ${r.stderr.toString()}`);
  const pcm = new Float32Array(r.stdout.buffer, r.stdout.byteOffset, r.stdout.byteLength / 4);
  const n = pcm.length / 2;
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    left[i] = pcm[2 * i]!;
    right[i] = pcm[2 * i + 1]!;
  }
  return { left, right };
}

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

/** Add `src` (looped to fill the output when `loop`) into `out` at `at` seconds. */
function addLayer(
  out: Stereo,
  src: Stereo,
  opts: { at?: number; gain?: number | Float32Array; loop?: boolean; maxSeconds?: number },
): void {
  const start = Math.round((opts.at ?? 0) * SAMPLE_RATE);
  const len = src.left.length;
  const fade = Math.round(0.08 * SAMPLE_RATE);
  const limit =
    opts.maxSeconds === undefined ? Infinity : Math.round(opts.maxSeconds * SAMPLE_RATE);
  for (let i = 0; start + i < out.left.length; i++) {
    if (!opts.loop && i >= len) break;
    if (i >= limit) break;
    const j = i % len;
    const o = start + i;
    const g =
      (typeof opts.gain === 'number' ? opts.gain : (opts.gain?.[o] ?? 1)) *
      (limit - i < fade ? (limit - i) / fade : 1);
    out.left[o]! += src.left[j]! * g;
    out.right[o]! += src.right[j]! * g;
  }
}

export interface ClipSounds {
  /** The stop-motion's per-jerk sounds (content refs). */
  readonly snapSounds: readonly string[];
  /** The presence loop (content ref). */
  readonly loopSound?: string;
}

/** Mix the clip's sound for its frames. `load` returns a library sound for a content ref. */
export function mixClipSound(
  frames: readonly ClipFrame[],
  fps: number,
  sounds: ClipSounds,
  load: (ref: string) => Stereo,
): Stereo {
  const seconds = frames.length / fps;
  const out = stereoSilence(seconds);

  const ambience = controlCurve(
    frames,
    fps,
    (f) => AMBIENCE_FLOOR + (1 - AMBIENCE_FLOOR) * f.insects,
    0.35,
  );
  addLayer(out, load(CLIP_SCENE_SOUNDS.ambience), {
    gain: ambience.map((g) => g * 0.9),
    loop: true,
  });

  const fire = controlCurve(frames, fps, (f) => f.fireGutter / (1 + f.fireDistance / 3), 0.08);
  addLayer(out, load(CLIP_SCENE_SOUNDS.fire), { gain: fire.map((g) => g * 1.1), loop: true });

  if (sounds.loopSound) {
    const presence = controlCurve(frames, fps, (f) => f.presence, 0.4);
    addLayer(out, load(sounds.loopSound), { gain: presence.map((g) => g * 0.9), loop: true });
  }

  const appear = frames.find((f) => f.visible);
  if (appear)
    addLayer(out, load(CLIP_SCENE_SOUNDS.appear), { at: appear.t, gain: 0.35, maxSeconds: 4 });

  const snaps = sounds.snapSounds.map(load);
  frames.forEach((f) => {
    if (!f.snapped) return;
    const g = Math.min(1, 2.4 / Math.max(1.5, f.distance));
    // The snap first, then the creak of the limbs settling, quieter and trimmed.
    snaps.forEach((s, k) =>
      addLayer(out, s, {
        at: f.t + k * 0.04,
        gain: g * (k === 0 ? 1 : 0.55),
        maxSeconds: k === 0 ? 1.6 : 1.1,
      }),
    );
  });

  // A soft limiter at about -1 dBFS keeps the close-up snaps from clipping.
  for (const ch of [out.left, out.right]) {
    for (let i = 0; i < ch.length; i++) ch[i] = 0.89 * Math.tanh(ch[i]! / 0.89);
  }
  return out;
}
