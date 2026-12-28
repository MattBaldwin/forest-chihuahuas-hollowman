import GuideStepType from '../../types/guide-step';

/** First minutes: a stick and fiber, for a torch (and the stick is a club). Agent's choice: words and count. */
export default GuideStepType.define({
  id: 'guide-step.gather',
  order: 30,
  text: 'Gather sticks at the {target|deadfall}, fiber at reeds: press Use',
  done: { kind: 'DEED', deed: 'RESOURCES_GATHERED', times: 3 },
  during: ['DAY', 'DAWN'],
  point: { kind: 'NODE', item: 'item.stick' },
});
