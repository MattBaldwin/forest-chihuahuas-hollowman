import StartScenarioType from '../../types/start-scenario';

/**
 * Endgame (#306): near the end of a playthrough. The top level on day 28, on the trail by the
 * Hollowman's lair in Hollowheart (ring 5), in the best gear there is so far, well supplied, with
 * a full stash at camp. Later issues give it a full crew, relic gear and the last camp tier by
 * editing this file (docs/process/start-scenarios.md).
 */
export default StartScenarioType.define({
  id: 'start-scenario.endgame',
  name: 'Endgame',
  description: 'Day 28, top level, the best gear, at the Hollowman\u2019s lair.',
  order: 2,
  day: 28,
  phase: 'DAY',
  start: { type: 'LANDMARK', landmark: 'landmark.hollowmans-lair' },
  player: { level: 20 },
  equipped: [
    // The stick until a hand can hold the maul (a two-handed hold, the combat lane's): undo with
    // the maul's line in loot-table.gear (#421).
    'item.stick',
    'item.camp-jacket',
    'item.work-gloves',
    'item.hiking-boots',
    'item.lucky-acorn',
    'item.lucky-acorn',
  ],
  inventory: [
    { item: 'item.marshmallow', count: 20 },
    { item: 'item.flashlight-battery', count: 10 },
    { item: 'item.torch', count: 5 },
    { item: 'item.rock', count: 10 },
  ],
  stash: [
    { item: 'item.wood', count: 80 },
    { item: 'item.stone', count: 40 },
    { item: 'item.cloth', count: 20 },
    { item: 'item.scrap-metal', count: 20 },
    { item: 'item.bone', count: 20 },
    { item: 'item.fiber', count: 40 },
    { item: 'item.marshmallow', count: 40 },
    { item: 'item.flashlight-battery', count: 10 },
  ],
  flashlightCharge: 1,
  // A full crew (#465), every role but the keeper's, rarer ones (with `?crew=on` only, for now).
  crew: [
    { chihuahua: 'chihuahua.gravewatch', name: 'Cairn' },
    { chihuahua: 'chihuahua.thunder', name: 'Boom' },
    { chihuahua: 'chihuahua.hush', name: 'Whisper' },
    { chihuahua: 'chihuahua.lantern', name: 'Glim' },
  ],
});
