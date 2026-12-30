import GuideStepType from '../../types/guide-step';

/**
 * The fire just burnt out and its embers still glow (#394): wood alone lights it again, no torch,
 * but only for a short while. Agent's choice: words.
 */
export default GuideStepType.define({
  id: 'guide-step.fire-embers',
  order: 76,
  text: 'Fire out, embers still warm: add wood now to relight it',
  while: ['FIRE_OUT', 'FIRE_EMBERS'],
  point: { kind: 'CAMPFIRE' },
  urgent: true,
  asks: 'USE',
});
