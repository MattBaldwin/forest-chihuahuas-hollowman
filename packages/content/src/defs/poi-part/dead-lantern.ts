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
    'dropped-camp',
  ],
  slot: 'BELONGINGS',
  placeholder: [
    {
      shape: 'CYLINDER',
      size: [0.17, 0.05, 0.17],
      at: [0, 0.09, -0.12],
      color: '#3a3a34',
      rotation: [1.571, 0, 0],
    },
    {
      shape: 'CYLINDER',
      size: [0.12, 0.15, 0.12],
      at: [0, 0.085, -0.02],
      color: '#191816',
      rotation: [1.571, 0, 0],
    },
    {
      shape: 'CYLINDER',
      size: [0.15, 0.05, 0.15],
      at: [0, 0.09, 0.08],
      color: '#3a3a34',
      rotation: [1.571, 0, 0],
    },
    {
      shape: 'CONE',
      size: [0.13, 0.06, 0.13],
      at: [0, 0.09, 0.13],
      color: '#3a3a34',
      rotation: [1.571, 0, 0],
    },
    {
      shape: 'ARC',
      size: [0.24, 0.2, 0.01],
      at: [0.12, 0.09, 0],
      color: '#7a7a76',
      rotation: [1.57, 0, -1.2],
    },
    {
      shape: 'CYLINDER',
      size: [0.01, 0.2, 0.01],
      at: [0.075, 0.09, -0.02],
      color: '#7a7a76',
      rotation: [1.571, 0, -0.0],
    },
    {
      shape: 'CYLINDER',
      size: [0.01, 0.2, 0.01],
      at: [-0.075, 0.09, -0.02],
      color: '#7a7a76',
      rotation: [1.571, 0, -0.0],
    },
  ],
  hooks: [
    {
      tag: 'lantern-relights',
      at: [0, 0.1, 0],
    },
  ],
});
