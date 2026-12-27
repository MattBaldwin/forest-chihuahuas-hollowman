import StartScenarioType from '../../types/start-scenario';

/**
 * From scratch (#306): exactly a new game. Day 1 at camp, level 1, empty hands and pockets, an
 * empty stash, a full flashlight: discover, gather and craft from nothing. Every field is the
 * default, so a system that adds a field starts this scenario where a new game starts.
 */
export default StartScenarioType.define({
  id: 'start-scenario.scratch',
  name: 'From scratch',
  description: 'Day 1 at camp with nothing: explore, gather, craft a first weapon, fight.',
  order: 0,
});
