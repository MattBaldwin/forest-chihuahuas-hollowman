import GuideStepType from '../../types/guide-step';

/**
 * While the player's own pack lies where they fell (#397, the supervisor's play of 9: after "You
 * woke at camp" went, the line said to search the supply crate while the one marker in view was
 * YOUR PACK). The pack's own marker points the way, so the step points at nothing. Agent's
 * choice: words, and its place: after the fire's warnings (a dying fire matters more), before
 * the light's (said once at dusk).
 */
export default GuideStepType.define({
  id: 'guide-step.own-pack',
  order: 85,
  text: 'Your gear is where you fell: follow the marker, press Take',
  while: 'OWN_PACK_OUT',
});
