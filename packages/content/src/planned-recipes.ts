import type { ContentRegistry } from './registry';

/**
 * Recipes the chihuahua roster already names in `craftingUnlocks` that a later issue builds, each
 * with that issue. The `recipe` type exists since #307, so `danglingPendingRefs` would otherwise
 * require them now; it skips these instead. The list only shrinks: `tests/chihuahuas.test.ts`
 * fails if one of them is ever defined (remove it here when its issue adds it) or is no longer
 * named by any chihuahua. #73's last step is deleting this file.
 */
export const PLANNED_RECIPES: Readonly<Record<string, '#73'>> = {
  'recipe.bone-collar': '#73',
  'recipe.bone-ward': '#73',
  'recipe.burr-harness': '#73',
  'recipe.cairn-shield': '#73',
  'recipe.dark-cloak': '#73',
  'recipe.ear-charm': '#73',
  'recipe.ember-torch': '#73',
  'recipe.first-light-charm': '#73',
  'recipe.grave-harness': '#73',
  'recipe.hearth-charm': '#73',
  'recipe.hooded-lantern': '#73',
  'recipe.lantern-oil': '#73',
  'recipe.lightning-maul': '#73',
  'recipe.moss-bandage': '#73',
  'recipe.purifying-salve': '#73',
  'recipe.relic-collar': '#73',
  'recipe.rime-knife': '#73',
  'recipe.silent-boots': '#73',
  'recipe.spiked-collar': '#73',
  'recipe.storm-collar': '#73',
  'recipe.tallow-candle': '#73',
  'recipe.wading-boots': '#73',
  'recipe.ward-charm': '#73',
};

/**
 * The recipes a chihuahua's `craftingUnlocks` may show or teach a player: defined ones only, never
 * a planned one, so nothing in the game promises an unlock that doesn't exist yet. Everything
 * that reads `craftingUnlocks` for players goes through this.
 */
export function teachableUnlocks(
  registry: Pick<ContentRegistry, 'has'>,
  craftingUnlocks: readonly string[],
): string[] {
  return craftingUnlocks.filter((id) => !(id in PLANNED_RECIPES) && registry.has(id));
}
