import GuideStepType from '../../types/guide-step';

/** First minutes: a weapon. Agent's choice: words. */
export default GuideStepType.define({
  id: 'guide-step.craft',
  order: 40,
  text: 'Make a weapon: Inventory, then Crafting, then Make',
  done: { kind: 'DEED', deed: 'CRAFTED' },
});
