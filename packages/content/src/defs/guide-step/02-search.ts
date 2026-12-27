import GuideStepType from '../../types/guide-step';

/** First minutes: a container near camp. Agent's choice: words. */
export default GuideStepType.define({
  id: 'guide-step.search',
  order: 20,
  text: 'Search the crate by camp, pick up what falls out',
  done: { kind: 'DEED', deed: 'CONTAINER_SEARCHED' },
  skip: 'NO_CONTAINERS',
});
