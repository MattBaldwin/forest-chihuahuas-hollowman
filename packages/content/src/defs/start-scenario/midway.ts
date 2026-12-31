import StartScenarioType from '../../types/start-scenario';

/**
 * Midway (#306): about a third of the way through a playthrough. Level 10 on day 8, out on a
 * trail in the Drowned Hollow (ring 3), in the best gear there is so far, with supplies for a
 * day out and a stocked stash to come back to before the night. Later issues give it a crew, a
 * camp tier and better weapons by editing this file (docs/process/start-scenarios.md).
 */
export default StartScenarioType.define({
  id: 'start-scenario.midway',
  name: 'Midway',
  description: 'Day 8, level 10, solid gear, out in the Drowned Hollow with a night ahead.',
  order: 1,
  day: 8,
  phase: 'DAY',
  start: { type: 'ZONE', zone: 'zone.drowned-hollow' },
  player: { level: 10 },
  equipped: [
    // The stick until a hand can hold the maul (a two-handed hold, the combat lane's): undo with
    // the maul's line in loot-table.gear (#421).
    'item.stick',
    'item.camp-jacket',
    'item.work-gloves',
    'item.hiking-boots',
    'item.lucky-acorn',
  ],
  inventory: [
    { item: 'item.marshmallow', count: 10 },
    { item: 'item.flashlight-battery', count: 4 },
    { item: 'item.torch', count: 2 },
    { item: 'item.rock', count: 5 },
  ],
  stash: [
    { item: 'item.wood', count: 40 },
    { item: 'item.stone', count: 20 },
    { item: 'item.cloth', count: 10 },
    { item: 'item.scrap-metal', count: 10 },
    { item: 'item.marshmallow', count: 20 },
  ],
  flashlightCharge: 0.8,
  // Two in the crew (#465): a guardian and a striker (with `?crew=on` only, for now).
  crew: [
    { chihuahua: 'chihuahua.standard', name: 'Pip' },
    { chihuahua: 'chihuahua.mohawk', name: 'Spike' },
  ],
});
