import RecipeType from '../../types/recipe';

/** Layered cloth, quilted with fiber at the campfire: the first armour. */
export default RecipeType.define({
  id: 'recipe.camp-jacket',
  inputs: [
    { item: 'item.cloth', count: 4 },
    { item: 'item.fiber', count: 3 },
  ],
  outputs: [{ item: 'item.camp-jacket', count: 1 }],
  seconds: 10,
  station: 'CAMPFIRE',
  unlock: { kind: 'MATERIALS' },
});
