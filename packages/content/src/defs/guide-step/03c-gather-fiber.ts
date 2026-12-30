import GuideStepType from '../../types/guide-step';

/**
 * Fiber for the torch (#397, the owner: "I couldn't find fiber"): its own line and its own
 * marker on the nearest reeds, with the distance. Done while the pack holds the fiber the torch
 * takes; a player who already has it never sees it.
 */
export default GuideStepType.define({
  id: 'guide-step.gather-fiber',
  order: 36,
  text: 'Strip the tall reeds with brown heads for fiber',
  done: { kind: 'HAS', item: 'item.fiber', recipe: 'recipe.torch' },
  during: ['DAY', 'DAWN'],
  point: { kind: 'NODE', item: 'item.fiber' },
  asks: 'USE',
});
