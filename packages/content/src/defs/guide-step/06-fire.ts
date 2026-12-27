import GuideStepType from '../../types/guide-step';

/** First minutes: the fire keeps the dark off. Agent's choice: words. */
export default GuideStepType.define({
  id: 'guide-step.fire',
  order: 60,
  text: 'Feed the fire before dark: stand by it, press Use',
  done: { kind: 'DEED', deed: 'FIRE_FED' },
});
