import { hasGameLoadMark } from '../engine/perf/load-marks';

/**
 * Whether the game is shown, so single player's world may start (#353): its first frame is drawn.
 * Nothing stands in front of the game here once it draws; a loading screen over the game would add
 * its own condition (gone, or letting taps through) when it comes.
 */
export function gameShown(marked: (phase: 'first-frame') => boolean = hasGameLoadMark): boolean {
  return marked('first-frame');
}
