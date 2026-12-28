import GuideStepType from '../../types/guide-step';

/**
 * First minutes: the fire keeps the dark off. Agent's choice: words. Its cost (#393, the
 * supervisor): a full fire lasts to about a minute after dark; one wood about 92 s; three last the
 * night.
 */
export default GuideStepType.define({
  id: 'guide-step.fire',
  order: 60,
  text: 'The fire dies soon after dark: feed it 3 wood, press Feed by it',
  done: { kind: 'DEED', deed: 'FIRE_FED' },
  during: ['DAY', 'DAWN'],
  point: { kind: 'CAMPFIRE' },
});
