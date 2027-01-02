import GuideStepType from '../../types/guide-step';

/** First minutes: a container near camp. Agent's choice: words. */
export default GuideStepType.define({
  id: 'guide-step.search',
  order: 20,
  // Done when searched, so it says no more than that (#397, the supervisor's play of 7: "pick up
  // what falls out" was ticked while the finds still lay in the grass). Each find names itself
  // on the Use button and its tag.
  text: 'Search the {target|container}: press Search',
  // Until the button says Search (#397 rule 6).
  far: 'Go to the {target|container} to search it',
  done: { kind: 'DEED', deed: 'CONTAINER_SEARCHED' },
  during: ['DAY', 'DAWN'],
  skip: 'NO_CONTAINERS',
  point: { kind: 'CONTAINER' },
  linger: 10,
  asks: 'USE',
});
