import GuideStepType from '../../types/guide-step';

/**
 * The fire out and cold in a game where its light heals (an option, #393): the line says healing
 * stopped too. Agent's choice: words.
 */
export default GuideStepType.define({
  id: 'guide-step.fire-out-heals',
  order: 78,
  text: 'Fire out: no safety or healing. Add wood, light a crafted torch',
  while: ['FIRE_OUT', 'FIRE_HEALS'],
  point: { kind: 'CAMPFIRE' },
  urgent: true,
  asks: 'USE',
});
