import PoiPartType from '../../types/poi-part';

/** A lantern on its side, the glass blackened from inside. */
export default PoiPartType.define({
  id: 'poi-part.dead-lantern',
  name: 'Dead Lantern',
  groups: [
    'hollowed-campsite',
    'rotted-picnic-site',
    'trail-shelter',
    'abandoned-scout-camp',
    'sunken-cabin',
    'collapsed-root-cellar',
  ],
  slot: 'BELONGINGS',
  placeholder: [
    {
      shape: 'CYLINDER',
      size: [0.18, 0.3, 0.18],
      at: [0, 0.09, 0],
      color: '#2a2a26',
      rotation: [1.5708, 0.6, 0],
    },
  ],
  hooks: [
    {
      tag: 'lantern-relights',
      at: [0, 0.1, 0],
    },
  ],
});
