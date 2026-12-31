import GuideStepType from '../../types/guide-step';

/** First minutes (#296, owner's playable build): move. Agent's choice: words and distance. */
export default GuideStepType.define({
  id: 'guide-step.walk',
  order: 10,
  text: 'Walk with the left thumb, drag on the right to look',
  done: { kind: 'WALKED', meters: 3 },
  during: ['DAY', 'DAWN'],
  asks: 'STICK',
});
