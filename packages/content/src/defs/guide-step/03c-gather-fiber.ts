import GuideStepType from '../../types/guide-step';

/**
 * Fiber for the torch (#397, the owner: "I couldn't find fiber"): its own line and its own
 * marker on the nearest reeds, with the distance. Done while the pack holds the fiber the torch
 * takes; a player who already has it never sees it.
 */
export default GuideStepType.define({
  id: 'guide-step.gather-fiber',
  order: 36,
  // #397 follow-up 4 (the supervisor): "Strip the tall reeds" showed before any were near. Go
  // first, then strip, naming the button as it reads (as the stick's line does).
  text: 'Strip the {target|tall reeds} for fiber: press Strip',
  // Until the button says Strip.
  far: 'Go to the {target|tall reeds} for fiber',
  done: { kind: 'HAS', item: 'item.fiber', recipe: 'recipe.torch' },
  during: ['DAY', 'DAWN'],
  point: { kind: 'NODE', item: 'item.fiber' },
  asks: 'USE',
});
