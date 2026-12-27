import GuideStepType from '../../types/guide-step';

/** First minutes: wood and stone for a weapon. Agent's choice: words and count. */
export default GuideStepType.define({
  id: 'guide-step.gather',
  order: 30,
  text: 'Gather wood and stone: go to deadfall or rocks, press Use',
  done: { kind: 'DEED', deed: 'RESOURCES_GATHERED', times: 3 },
});
