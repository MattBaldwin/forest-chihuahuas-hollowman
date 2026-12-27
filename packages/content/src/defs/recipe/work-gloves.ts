import RecipeType from '../../types/recipe';

/** Cloth palms stitched with fiber by the fire. Learnt once a player has held cloth and fiber. */
export default RecipeType.define({
  id: 'recipe.work-gloves',
  inputs: [
    { item: 'item.cloth', count: 2 },
    { item: 'item.fiber', count: 2 },
  ],
  outputs: [{ item: 'item.work-gloves', count: 1 }],
  seconds: 6,
  station: 'CAMPFIRE',
  unlock: { kind: 'MATERIALS' },
});
