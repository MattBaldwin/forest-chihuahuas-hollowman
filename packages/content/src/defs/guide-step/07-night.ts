import GuideStepType from '../../types/guide-step';

/** First minutes: the first night. Agent's choice: words. */
export default GuideStepType.define({
  id: 'guide-step.night',
  order: 70,
  text: 'They come at night. Stay by the fire, live till dawn',
  done: { kind: 'PHASE', phase: 'DAWN', day: 1 },
});
