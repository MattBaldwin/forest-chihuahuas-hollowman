import GuideStepType from '../../types/guide-step';

/**
 * While the camp fire is lit but low (#393, the supervisor: a dying fire is the most important
 * thing on the screen, in a fight too, since the fire is what ends the siege). Agent's choice:
 * words, in the button's own word (Feed).
 */
export default GuideStepType.define({
  id: 'guide-step.fire-low',
  order: 74,
  text: 'The fire is dying: stand by it and feed it wood',
  while: 'FIRE_LOW',
  point: { kind: 'CAMPFIRE' },
  urgent: true,
  asks: 'USE',
});
