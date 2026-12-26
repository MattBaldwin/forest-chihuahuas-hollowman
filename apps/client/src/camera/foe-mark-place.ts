import type { ScreenRect } from './prompt-place';

/**
 * Where the target look's diamond may go (#296 round 12 review). It is drawn just over the
 * chosen foe's head; when the local player stands between the camera and that point (the foe is
 * straight behind them, so the diamond would sit on the player's own head and seem to mark
 * them), no diamond is drawn and the foe's visible edge is tinted ember instead.
 *
 * The player's column is their drawn silhouette (`projectBounds` of their standing bounds) grown
 * by the diamond's half size, from their feet up to the top of the screen: the diamond is never
 * within the silhouette nor directly above their head.
 */

/** The diamond's half size on screen, CSS px (its 18 px square turned 45° and scaled 1.3). */
export const FOE_MARK_HALF = 17;

/** Whether `spot` (the diamond's centre) is clear of the player's silhouette and the column above it. */
export function foeMarkClear(spot: { x: number; y: number }, player: ScreenRect | null): boolean {
  if (!player) return true;
  const left = player.left - FOE_MARK_HALF;
  const right = player.right + FOE_MARK_HALF;
  const bottom = player.bottom + FOE_MARK_HALF;
  return spot.x < left || spot.x > right || spot.y > bottom;
}
