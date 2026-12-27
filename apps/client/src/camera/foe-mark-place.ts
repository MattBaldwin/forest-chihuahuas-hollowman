import type { ScreenRect } from './prompt-place';

/**
 * When the target look's diamond is drawn (#296 round 12 final review). It sits just over the
 * chosen foe's head whenever that head shows on screen beside or above the local player's
 * silhouette. When the player stands in front of the head (the foe straight behind them), no
 * world mark is drawn at all: the lit crosshair and the Attack button already say a blow lands.
 *
 * The silhouette is `projectBounds` of the player's standing bounds.
 */
export function foeHeadCovered(head: { x: number; y: number }, player: ScreenRect | null): boolean {
  if (!player) return false;
  return (
    head.x >= player.left &&
    head.x <= player.right &&
    head.y >= player.top &&
    head.y <= player.bottom
  );
}
