import GuideStepType from '../../types/guide-step';

/**
 * Take up the stick (#393; #397, the owner met a Hollowed bare-handed and did not know what was
 * happening): straight after the first stick, before making anything, and shown in a fight too.
 * Done while something is in the main hand; a player who starts armed never sees it.
 */
export default GuideStepType.define({
  id: 'guide-step.equip',
  order: 34,
  text: 'Put the stick in your main hand: Pack, tap the stick, Equip',
  done: { kind: 'HOLDING' },
  during: ['DAY', 'DAWN'],
  inFight: true,
  asks: 'PACK',
});
