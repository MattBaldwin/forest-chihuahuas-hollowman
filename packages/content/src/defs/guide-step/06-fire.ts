import GuideStepType from '../../types/guide-step';

/**
 * First minutes: the fire keeps the dark off. Agent's choice: words. Its cost (#393, the
 * supervisor): a full fire lasts to about a minute after dark; one wood about 92 s; three last the
 * night.
 */
export default GuideStepType.define({
  id: 'guide-step.fire',
  order: 60,
  text: 'Before dark give the fire 3 wood: stand by it and press Feed',
  // Until the button says Feed (#397 rule 6).
  far: 'Before dark give the fire 3 wood: go to the fire',
  done: { kind: 'DEED', deed: 'FIRE_FED' },
  during: ['DAY', 'DAWN'],
  point: { kind: 'CAMPFIRE' },
  asks: 'USE',
});
