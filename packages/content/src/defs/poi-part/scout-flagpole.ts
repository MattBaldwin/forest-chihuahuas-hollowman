import PoiPartType from '../../types/poi-part';

/** A flagpole with a rag of a flag, halyard tapping in the wind. */
export default PoiPartType.define({
  id: 'poi-part.scout-flagpole',
  name: 'Flagpole',
  groups: ['abandoned-scout-camp'],
  slot: 'BELONGINGS',
  distance: [0.1, 0.3],
  placeholder: [
    {
      shape: 'CYLINDER',
      size: [0.08, 7.0, 0.08],
      at: [0, 3.5, 0],
      color: '#55504a',
    },
    {
      shape: 'BOX',
      size: [0.9, 0.55, 0.02],
      at: [0.48, 6.4, 0],
      color: '#3b3a40',
    },
  ],
  hooks: [
    {
      tag: 'halyard-taps',
      at: [0, 6, 0],
    },
  ],
});
