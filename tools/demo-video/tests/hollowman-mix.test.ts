import { describe, expect, it } from 'vitest';
import {
  CLIP_FPS,
  clipContent,
  simulateClip,
} from '../../../apps/client/src/lookdev/hollowman-clip/script';
import { SAMPLE_RATE, type Stereo } from '../src/dsp';
import { CLIP_SCENE_SOUNDS, controlCurve, libraryFile, mixClipSound } from '../src/hollowman-mix';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const repoRoot = resolve(import.meta.dirname, '../../..');

/** A constant tone per sound, so each layer's level can be measured without decoding. */
function fakeLibrary(level: Record<string, number>) {
  return (ref: string): Stereo => {
    const n = SAMPLE_RATE; // 1 s, looped where the mix loops it
    const v = level[ref] ?? 0;
    return { left: new Float32Array(n).fill(v), right: new Float32Array(n).fill(v) };
  };
}

describe('Hollowman clip sound from the recorded library (#137)', () => {
  const content = clipContent();
  const frames = simulateClip(content);
  const sounds = { snapSounds: content.motion.snapSounds, loopSound: content.presence.loopSound };

  it('uses recorded library files that exist, named by the content', () => {
    const refs = [...sounds.snapSounds, sounds.loopSound!, ...Object.values(CLIP_SCENE_SOUNDS)];
    expect(sounds.snapSounds.length).toBeGreaterThan(0);
    for (const ref of refs) expect(existsSync(libraryFile(repoRoot, ref)), ref).toBe(true);
  });

  it('ducks the ambience as he appears: the insects go quiet', () => {
    const at = (t: number) => Math.round(t * SAMPLE_RATE);
    const mix = mixClipSound(
      frames,
      CLIP_FPS,
      { snapSounds: [] },
      fakeLibrary({ [CLIP_SCENE_SOUNDS.ambience]: 0.1 }),
    );
    expect(mix.left[at(0.8)]).toBeGreaterThan(0.08);
    expect(mix.left[at(12)]).toBeLessThan(0.02);
    const insects = controlCurve(frames, CLIP_FPS, (f) => f.insects, 0.2);
    expect(insects[at(0.5)]).toBeCloseTo(1, 3);
  });

  it('swells the presence loop as he nears and plays the snap sounds on each jerk', () => {
    const loop = sounds.loopSound!;
    const snap = sounds.snapSounds[0]!;
    const mix = mixClipSound(
      frames,
      CLIP_FPS,
      { snapSounds: [snap], loopSound: loop },
      fakeLibrary({ [loop]: 0.1, [snap]: 0.2 }),
    );
    expect(mix.left.length).toBe(Math.ceil((frames.length / CLIP_FPS) * SAMPLE_RATE));
    // Nothing before he appears; louder in the close-up than at the treeline.
    expect(Math.abs(mix.left[Math.round(0.5 * SAMPLE_RATE)]!)).toBeLessThan(1e-6);
    expect(mix.left[Math.round(13.9 * SAMPLE_RATE)]!).toBeGreaterThan(
      mix.left[Math.round(1.45 * SAMPLE_RATE)]!,
    );
    const snapAt = frames.find((f) => f.snapped)!.t;
    expect(mix.left[Math.round((snapAt + 0.01) * SAMPLE_RATE)]!).toBeGreaterThan(
      mix.left[Math.round((snapAt - 0.01) * SAMPLE_RATE)]!,
    );
    for (const x of mix.left) expect(Math.abs(x)).toBeLessThanOrEqual(0.89);
  });
});
