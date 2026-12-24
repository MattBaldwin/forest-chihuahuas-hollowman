import PoiPartType from '../../types/poi-part';

/** A dome tent crushed flat from above, poles snapped. */
export default PoiPartType.define({
  id: 'poi-part.collapsed-dome-tent',
  name: 'Collapsed Dome Tent',
  groups: ['hollowed-campsite'],
  slot: 'SHELTER',
  placement: 'CENTRE',
  blocker: {
    radius: 1.2,
    height: 0.8,
  },
  placeholder: [
    {
      shape: 'SPHERE',
      size: [2.4, 0.8, 2.2],
      at: [0, 0.3, 0],
      color: '#4b746c',
    },
    {
      shape: 'CYLINDER',
      size: [0.04, 2.2, 0.04],
      at: [0.3, 0.55, 0],
      color: '#3c403c',
      rotation: [0.3, 0, 1.2],
    },
  ],
  hooks: [
    {
      tag: 'tent-flap-moves',
      at: [0, 0.5, 1.1],
    },
  ],
});
