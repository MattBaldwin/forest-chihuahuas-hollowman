import GuideStepType from '../../types/guide-step';

/** First minutes: a container near camp. Agent's choice: words. */
export default GuideStepType.define({
  id: 'guide-step.search',
  order: 20,
  text: 'Search the {target|container}, pick up what falls out',
  done: { kind: 'DEED', deed: 'CONTAINER_SEARCHED' },
  during: ['DAY', 'DAWN'],
  skip: 'NO_CONTAINERS',
  point: { kind: 'CONTAINER' },
  linger: 10,
});
