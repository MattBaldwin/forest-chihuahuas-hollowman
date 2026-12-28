import { hasGameLoadMark } from './load-marks';

/**
 * The first seconds of play on a phone (#353): every frame from the page's start until 5 s after
 * the loading screen lets taps through (`input-open`), for test 5's card. This is when the warm-up
 * queue draws what the warm-up frame left out, one kind a frame, so its hitches would show here.
 */
export const FIRST_SECONDS_MS = 5000;
export const SLOW_FRAME_MS = 100;

/** A frame's length from each of `frames` (times, ms) to the next, within `windowMs` from `from`. */
export function firstSecondsText(
  frames: readonly number[],
  from: number | undefined,
  queueOn: boolean,
  windowMs = FIRST_SECONDS_MS,
): string {
  const queue = `warm queue ${queueOn ? 'on' : 'off'}`;
  if (from === undefined) return `no input-open mark, ${queue}`;
  const gaps: number[] = [];
  for (let i = 1; i < frames.length; i++)
    if (frames[i]! > from && frames[i]! <= from + windowMs) gaps.push(frames[i]! - frames[i - 1]!);
  if (!gaps.length) return `no frames, ${queue}`;
  const longest = Math.round(Math.max(...gaps));
  const slow = gaps.filter((g) => g > SLOW_FRAME_MS).length;
  return `longest ${longest} ms, ${slow} of ${gaps.length} over ${SLOW_FRAME_MS} ms, ${queue}`;
}

/** Records frame times from now until 5 s after `input-open`. */
export function recordFirstSeconds(
  // No frames where nothing draws (unit tests in Node).
  raf: (cb: (now: number) => void) => number = (cb) =>
    typeof requestAnimationFrame === 'function' ? requestAnimationFrame(cb) : 0,
  opened: () => number | undefined = inputOpenAt,
): { frames: readonly number[]; done(): boolean } {
  const frames: number[] = [];
  let finished = false;
  const tick = (now: number) => {
    frames.push(now);
    const at = opened();
    if (at !== undefined && now > at + FIRST_SECONDS_MS) finished = true;
    else raf(tick);
  };
  raf(tick);
  return { frames, done: () => finished };
}

/** When the loading screen let taps through, by the game's mark. */
export function inputOpenAt(): number | undefined {
  if (!hasGameLoadMark('input-open')) return undefined;
  return performance.getEntriesByName('fch:game:input-open', 'mark').at(-1)?.startTime;
}
