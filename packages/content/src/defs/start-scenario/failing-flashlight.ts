import StartScenarioType from '../../types/start-scenario';

/**
 * Failing flashlight (#380): a new game, but at night with the flashlight about to go. It starts
 * with 75 s of light (6.75 % of a full battery at 0.09/s). The sim runs while the game loads, so
 * it shines normally for a few seconds once play starts, falters for its last minute (its
 * `low.secondsLeft`) and dies. For seeing and hearing the warning without
 * playing a whole battery down. Otherwise exactly a new game.
 */
export default StartScenarioType.define({
  id: 'start-scenario.failing-flashlight',
  name: 'Failing flashlight',
  description: 'Night 1 at camp, the flashlight a minute from dead: see it falter, then go out.',
  order: 3,
  phase: 'NIGHT',
  flashlightCharge: 0.0675,
});
