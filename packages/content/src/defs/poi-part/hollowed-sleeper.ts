import PoiPartType from '../../types/poi-part';

/** Still zipped into a sleeping bag; the chest hollowed out like a gourd. */
export default PoiPartType.define({
  id: 'poi-part.hollowed-sleeper',
  name: 'Hollowed Sleeper',
  groups: ['hollowed-campsite'],
  slot: 'OCCUPANT',
  distance: [0.25, 0.55],
  placeholder: [
    { shape: 'CRUMPLE', size: [1.05, 0.62, 1.75], at: [0, 0.2, -0.38], color: '#465a46' },
    { shape: 'CRUMPLE', size: [0.86, 0.16, 1.0], at: [0, 0.06, 0.5], color: '#3a4a3b' },
    { shape: 'CRUMPLE', size: [0.4, 0.16, 0.34], at: [-0.02, 0.07, 0.92], color: '#6e6a5a' },
  ],
  figure: { pose: 'LYING', at: [0, 0.06, 0] },
  hooks: [
    {
      tag: 'sleeper-sits-up',
      at: [0, 0.4, 0.6],
    },
  ],
});
