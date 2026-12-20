import { describe, expect, it } from 'vitest';
import { CLIP_FPS, simulateClip } from '../../../apps/client/src/lookdev/hollowman-clip/script';
import { SAMPLE_RATE } from '../src/dsp';
import { controlCurve, renderClipSound } from '../src/hollowman-sounds';

describe('Hollowman clip placeholder sound (#137)', () => {
  const frames = simulateClip();

  it('follows the clip: the insect level drops once he appears', () => {
    const insects = controlCurve(frames, CLIP_FPS, (f) => f.insects, 0.2);
    expect(insects[Math.round(0.5 * SAMPLE_RATE)]).toBeCloseTo(1, 3);
    expect(insects[Math.round(12 * SAMPLE_RATE)]).toBeLessThan(0.01);
  });

  it('is deterministic, audible and never clips', () => {
    // A short slice (cheap, so it never slows the other sound tests): he appears and snaps at 1.5 s.
    const slice = frames.slice(0, Math.round(2.5 * CLIP_FPS));
    expect(slice.some((f) => f.snapped)).toBe(true);
    const a = renderClipSound(slice, CLIP_FPS);
    const b = renderClipSound(slice, CLIP_FPS);
    expect(a.left).toEqual(b.left);
    expect(a.left.length).toBe(Math.ceil((slice.length / CLIP_FPS) * SAMPLE_RATE));
    let peak = 0;
    for (const x of a.left) peak = Math.max(peak, Math.abs(x));
    expect(peak).toBeGreaterThan(0.5);
    expect(peak).toBeLessThanOrEqual(0.85 + 1e-6);
  });
});
