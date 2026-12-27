import GuideStepType from '../../types/guide-step';

/** First minutes: something in the hand to fight with. Agent's choice: words. */
export default GuideStepType.define({
  id: 'guide-step.equip',
  order: 50,
  text: 'Arm yourself: in Inventory, tap a stick, then Equip',
  done: { kind: 'DEED', deed: 'EQUIPPED' },
  during: ['DAY', 'DAWN'],
});
