import GuideStepType from '../../types/guide-step';

/** First minutes: the first night. Agent's choice: words. */
export default GuideStepType.define({
  id: 'guide-step.night',
  order: 70,
  text: "At night stay in the fire's light; feed it wood if you have some",
  done: { kind: 'PHASE', phase: 'DAWN', day: 1 },
  during: ['DAY', 'DUSK', 'NIGHT'],
  point: { kind: 'CAMPFIRE' },
});
