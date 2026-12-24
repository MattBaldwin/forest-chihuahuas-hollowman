import PoiPartType from '../../types/poi-part';

/** Still zipped into a sleeping bag; the chest hollowed out like a gourd. */
export default PoiPartType.define({
  id: 'poi-part.hollowed-sleeper',
  name: 'Hollowed Sleeper',
  groups: ['hollowed-campsite'],
  slot: 'OCCUPANT',
  distance: [0.25, 0.55],
  placeholder: [
    {
      shape: 'CYLINDER',
      size: [0.6, 1.9, 0.6],
      at: [0, 0.3, 0],
      color: '#46658a',
      rotation: [1.5708, 0, 0],
    },
    {
      shape: 'SPHERE',
      size: [0.25, 0.26, 0.25],
      at: [0, 0.32, 1.05],
      color: '#a89a88',
    },
    {
      shape: 'SPHERE',
      size: [0.36, 0.14, 0.36],
      at: [0, 0.58, 0.25],
      color: '#050505',
    },
  ],
  hooks: [
    {
      tag: 'sleeper-sits-up',
      at: [0, 0.4, 0.6],
    },
  ],
});
