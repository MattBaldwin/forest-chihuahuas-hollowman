/** When the loading screen melts, and on what time (#353). */
import { describe, expect, it } from 'vitest';
import {
  MELT_FRAME_CAP_MS,
  MELT_WAIT_CAP_MS,
  MeltTiming,
  type MeltFrame,
} from '../src/ui/screens/scene-loading/melt-timing';

const TOTAL = 710; // the game's: hold 120, picture 140, night 450

/** Frames every `frameMs` from 0; `caughtAt`: the time the GPU mark comes, between frames. */
function frames(
  timing: MeltTiming,
  frameMs: number,
  caughtAt: number | null,
  gaps = new Map<number, number>(),
) {
  const out: (MeltFrame & { at: number })[] = [];
  let t = 0;
  for (let i = 0; i < 2000; i++) {
    t += gaps.get(i) ?? frameMs;
    if (caughtAt !== null && t >= caughtAt && !out.some((f) => f.at >= caughtAt))
      timing.gpuCaughtUp();
    const f = timing.frame(t);
    out.push({ ...f, at: t });
    if (f.phase === 'gone') break;
  }
  return out;
}

describe('MeltTiming (#353)', () => {
  it('melts from the frame after the GPU has done the first frame', () => {
    const run = frames(new MeltTiming({ waitForGpu: true, totalMs: TOTAL }), 16, 400);
    const start = run.find((f) => f.started)!;
    // The mark comes before the frame at 400; the melt starts the frame after that one.
    expect(start.at).toBe(416);
    expect(run.filter((f) => f.at < 416).every((f) => f.phase === 'waiting')).toBe(true);
  });

  it('at 52 ms a frame, starts as soon after the fence as a quick phone, and melts in time shown', () => {
    const run = frames(new MeltTiming({ waitForGpu: true, totalMs: TOTAL }), 52, 300);
    const start = run.find((f) => f.started)!;
    expect(start.at).toBe(364); // the frame after the one at 312: no wait on the frame rate
    const gone = run.at(-1)!;
    expect(gone.phase).toBe('gone');
    // 710 ms of time shown: 14 frames of 52 ms.
    expect(gone.at - start.at).toBe(14 * 52);
  });

  it('counts a frame spent blocked as one frame shown, so the melt is never run out unseen', () => {
    // A 2 s frame (the GPU busy) right after the melt starts.
    const run = frames(
      new MeltTiming({ waitForGpu: true, totalMs: TOTAL }),
      16,
      100,
      new Map([[8, 2000]]),
    );
    const blocked = run.find((f) => f.at - (run[run.indexOf(f) - 1]?.at ?? 0) === 2000)!;
    const before = run[run.indexOf(blocked) - 1]!;
    expect(blocked.shownMs - before.shownMs).toBe(MELT_FRAME_CAP_MS);
    expect(blocked.phase).toBe('melting');
  });

  it('melts all the same when the GPU never answers (the fence gives up first; this is the last resort)', () => {
    const run = frames(new MeltTiming({ waitForGpu: true, totalMs: TOTAL }), 52, null);
    const start = run.find((f) => f.started)!;
    expect(start.at).toBeGreaterThanOrEqual(MELT_WAIT_CAP_MS);
    expect(start.at).toBeLessThan(MELT_WAIT_CAP_MS + 52 + 52);
    expect(run.at(-1)!.phase).toBe('gone');
  });

  it('into another screen, melts from the next frame', () => {
    const run = frames(new MeltTiming({ waitForGpu: false, totalMs: 590 }), 16, null);
    expect(run[0]).toMatchObject({ started: true, at: 16 });
  });
});
