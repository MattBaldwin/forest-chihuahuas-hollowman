import GuideStepType from '../../types/guide-step';

/**
 * It gets dark with the player's light off (#397: the flashlight starts off by day, so the guide
 * says so once when dusk comes). Agent's choice: the words, and that it does not hold the line in a
 * fight (the fire's warnings do).
 */
export default GuideStepType.define({
  id: 'guide-step.light-dark',
  order: 90,
  text: "It's getting dark: press Light to switch on your flashlight",
  while: 'LIGHT_OFF_IN_DARK',
  asks: 'LIGHT',
});
