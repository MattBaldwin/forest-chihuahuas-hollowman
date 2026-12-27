import GuideStepType from '../../types/guide-step';

/** First minutes: hold it. Agent's choice: words. */
export default GuideStepType.define({
  id: 'guide-step.equip',
  order: 50,
  text: 'Hold it: in Inventory, tap the weapon, then Equip',
  done: { kind: 'DEED', deed: 'EQUIPPED' },
});
