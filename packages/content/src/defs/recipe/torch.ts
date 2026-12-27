import RecipeType from '../../types/recipe';

/** Fiber bound round the end of a stick. The first light anyone makes, anywhere, by hand. */
export default RecipeType.define({
  id: 'recipe.torch',
  inputs: [
    { item: 'item.stick', count: 1 },
    { item: 'item.fiber', count: 2 },
  ],
  outputs: [{ item: 'item.torch', count: 1 }],
  seconds: 3,
  unlock: { kind: 'START' },
});
