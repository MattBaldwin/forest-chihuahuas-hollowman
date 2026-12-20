import PoiPartType from '../../types/poi-part';

/** A ring of stones around cold ash. The last fire anyone lit here. */
export default PoiPartType.define({
  id: 'poi-part.cold-fire-pit',
  name: 'Cold Fire Pit',
  groups: ['hollowed-campsite', 'rotted-picnic-site', 'trail-shelter', 'abandoned-scout-camp'],
  slot: 'BELONGINGS',
  distance: [0.1, 0.4],
  placeholder: [
    {
      shape: 'CYLINDER',
      size: [1.0, 0.05, 1.0],
      at: [0, 0.02, 0],
      color: '#141210',
    },
    {
      shape: 'SPHERE',
      size: [0.24, 0.18, 0.24],
      at: [0.6, 0.08, 0.0],
      color: '#3a3a37',
    },
    {
      shape: 'SPHERE',
      size: [0.24, 0.18, 0.24],
      at: [0.185, 0.08, 0.571],
      color: '#3a3a37',
    },
    {
      shape: 'SPHERE',
      size: [0.24, 0.18, 0.24],
      at: [-0.485, 0.08, 0.353],
      color: '#3a3a37',
    },
    {
      shape: 'SPHERE',
      size: [0.24, 0.18, 0.24],
      at: [-0.485, 0.08, -0.353],
      color: '#3a3a37',
    },
    {
      shape: 'SPHERE',
      size: [0.24, 0.18, 0.24],
      at: [0.185, 0.08, -0.571],
      color: '#3a3a37',
    },
  ],
});
