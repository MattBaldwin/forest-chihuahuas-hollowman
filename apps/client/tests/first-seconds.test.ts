import { describe, expect, it } from 'vitest';
import {
  FIRST_SECONDS_MS,
  firstSecondsText,
  recordFirstSeconds,
} from '../src/engine/perf/first-seconds';

describe('the first seconds after the loading screen (#353, test 5)', () => {
  it('gives the longest frame and how many were over 100 ms, within 5 s of input-open', () => {
    // Before input-open: a 900 ms frame that does not count. After: 16s, one 140, one 101.
    const frames = [0, 900, 1000, 1016, 1156, 1172, 1273, 1289, 6100, 7000];
    expect(firstSecondsText(frames, 1000, true)).toBe(
      'longest 140 ms, 2 of 5 over 100 ms, warm queue on',
    );
    expect(firstSecondsText(frames, 1000, false)).toContain('warm queue off');
    expect(firstSecondsText(frames, undefined, true)).toBe('no input-open mark, warm queue on');
    expect(firstSecondsText([0], 0, true)).toBe('no frames, warm queue on');
  });

  it('records frames until 5 s after input-open, then stops asking for more', () => {
    let next: ((now: number) => void) | null = null;
    const raf = (cb: (now: number) => void) => ((next = cb), 1);
    const open: { at?: number } = {};
    const rec = recordFirstSeconds(raf, () => open.at);
    let t = 0;
    const step = (ms: number) => {
      t += ms;
      const cb = next;
      next = null;
      cb?.(t);
    };
    for (let i = 0; i < 10; i++) step(50);
    const opened = (open.at = t);
    while (next) step(250);
    expect(rec.done()).toBe(true);
    expect(rec.frames.at(-1)! - opened).toBeGreaterThan(FIRST_SECONDS_MS);
    expect(rec.frames.at(-1)! - opened).toBeLessThanOrEqual(FIRST_SECONDS_MS + 250);
  });
});
