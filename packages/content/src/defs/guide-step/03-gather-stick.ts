import GuideStepType from '../../types/guide-step';

/**
 * The first stick (#393; #397, the owner: "I couldn't find fiber"). One material, one marker: the
 * line used to name sticks and fiber but point only at the deadfall, and three goes there ticked
 * it off with no fiber, so the torch could not be made. Done while the pack holds the stick the
 * torch takes; a player who already has one never sees it.
 */
export default GuideStepType.define({
  id: 'guide-step.gather',
  order: 30,
  text: 'Gather a stick at the {target|deadfall}: press Use',
  done: { kind: 'HAS', item: 'item.stick', recipe: 'recipe.torch' },
  during: ['DAY', 'DAWN'],
  point: { kind: 'NODE', item: 'item.stick' },
});
