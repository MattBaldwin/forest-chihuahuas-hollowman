import GuideStepType from '../../types/guide-step';

/**
 * Whenever the camp fire is out (#393, the owner's play: an out fire neither keeps them off nor
 * heals, and nothing said so or how to light it again). Agent's choice: words. Lighting it needs
 * fuel in it and a starter (a torch).
 */
export default GuideStepType.define({
  id: 'guide-step.fire-out',
  order: 80,
  text: 'Fire out: no safety or healing. Add wood, light it with a torch',
  while: 'FIRE_OUT',
  point: { kind: 'CAMPFIRE' },
});
