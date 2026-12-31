import GuideStepType from '../../types/guide-step';

/** First minutes: the first thing anyone can make (a torch). Agent's choice: words. */
export default GuideStepType.define({
  id: 'guide-step.craft',
  order: 40,
  text: 'Make a torch: Inventory, then Crafting, then Make',
  done: { kind: 'DEED', deed: 'CRAFTED' },
  during: ['DAY', 'DAWN'],
  asks: 'PACK',
});
