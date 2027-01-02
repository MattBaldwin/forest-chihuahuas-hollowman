import GuideStepType from '../../types/guide-step';

/**
 * Whenever the camp fire is out and cold (#393, the owner's play: an out fire no longer keeps them
 * off, and nothing said so or how to light it again). Agent's choice: words. Lighting it needs
 * fuel in it and a starter (a torch). Healing is said only where the fire heals
 * (`guide-step.fire-out-heals`), and warm embers have their own line (`guide-step.fire-embers`).
 */
export default GuideStepType.define({
  id: 'guide-step.fire-out',
  order: 80,
  text: 'Fire out: no safety. Add wood, light it with a crafted torch',
  while: 'FIRE_OUT',
  point: { kind: 'CAMPFIRE' },
  urgent: true,
  asks: 'USE',
});
