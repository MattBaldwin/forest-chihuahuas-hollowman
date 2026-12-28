import { hasGameLoadMark } from '../engine/perf/load-marks';

/**
 * Whether the game is shown and takes input (#353), so single player's world may start: its
 * first frame is drawn, and the loading screen is gone or melting (its taps reach the game,
 * `input-open`). A quick load never shows the loading screen at all, and then the first frame is
 * enough.
 */
export function gameShown(
  marked: (phase: 'first-frame' | 'input-open') => boolean = hasGameLoadMark,
  loadingUp: () => boolean = () =>
    typeof document !== 'undefined' &&
    document.querySelector('[data-testid="scene-loading"]') !== null,
): boolean {
  return marked('first-frame') && (marked('input-open') || !loadingUp());
}
