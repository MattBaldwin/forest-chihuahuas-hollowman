/**
 * Where a revive prompt's name card points (#397, the supervisor's must 1 on 15-fight-by-fire):
 * at the downed body as it is drawn, never at the spot the sim keeps for it. A fallen body lies
 * stretched along the ground, its chest up to a metre from that spot. Sideways by the fire, the
 * card's tail pointed at the hearth stones and the teen lay 250 px to the right, under a
 * Hollowed: it read as if the fire were the teen.
 *
 * The card aims at the drawn chest while the chest is in the picture and in plain view. When the
 * chest is cut off by the screen's edge, or covered by the player or by anyone standing, Use names
 * the teammate instead, with no tail (as upright, and with the fire behind).
 */
import type { ScreenRect } from './prompt-place';

/** How far inside the screen's edges the chest must be drawn for the card to aim at it, px. */
export const DOWNED_AIM_EDGE = 24;

export type DownedAim = 'AIM' | 'ON_USE';

export function downedTagAim(
  chest: { x: number; y: number } | null,
  width: number,
  height: number,
  covers: readonly (ScreenRect | null)[],
): DownedAim {
  if (!chest) return 'ON_USE';
  const m = DOWNED_AIM_EDGE;
  if (chest.x < m || chest.x > width - m || chest.y < m || chest.y > height - m) return 'ON_USE';
  for (const c of covers) {
    if (c && chest.x > c.left && chest.x < c.right && chest.y > c.top && chest.y < c.bottom)
      return 'ON_USE';
  }
  return 'AIM';
}
