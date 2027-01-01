import BuildingTaskType from '../../types/building-task';

/**
 * A dead generator (#485): find two batteries in the cabin, set them, then crank it for a minute in
 * three stretches of twenty seconds. Each stretch ends in a clunk and a light coming on; the crank
 * grows louder through a stretch. Stopping keeps what is done, so pausing to hide costs nothing
 * but time.
 */
export default BuildingTaskType.define({
  id: 'building-task.generator',
  kind: 'FETCH_AND_PLACE',
  name: 'Generator',
  placeVerb: 'Set',
  placeSeconds: 1.2,
  place: ['item.flashlight-battery', 'item.flashlight-battery'],
  hold: {
    verb: 'Crank',
    seconds: 60,
    stages: 3,
    stretchSeconds: 4,
    noiseRadius: 16,
    noiseStartShare: 0.5,
    noiseEverySeconds: 1,
  },
});
