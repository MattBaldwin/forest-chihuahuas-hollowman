import PoiPartType from '../../types/poi-part';

/** A mess tarp over a long table, still set for breakfast. */
export default PoiPartType.define({
  id: 'poi-part.scout-mess-tarp',
  name: 'Scout Mess Tarp',
  groups: ['abandoned-scout-camp'],
  slot: 'SHELTER',
  placement: 'CENTRE',
  placeholder: [
    {
      shape: 'BOX',
      size: [5, 0.05, 4],
      at: [0, 2.2, 0],
      color: '#2f3a33',
      rotation: [0.06, 0, 0],
    },
    {
      shape: 'CYLINDER',
      size: [0.08, 2.2, 0.08],
      at: [-2.4, 1.1, -1.9],
      color: '#3a2c20',
    },
    {
      shape: 'CYLINDER',
      size: [0.08, 2.2, 0.08],
      at: [-2.4, 1.1, 1.9],
      color: '#3a2c20',
    },
    {
      shape: 'CYLINDER',
      size: [0.08, 2.2, 0.08],
      at: [2.4, 1.1, -1.9],
      color: '#3a2c20',
    },
    {
      shape: 'CYLINDER',
      size: [0.08, 2.2, 0.08],
      at: [2.4, 1.1, 1.9],
      color: '#3a2c20',
    },
    {
      shape: 'BOX',
      size: [3, 0.08, 0.9],
      at: [0, 0.8, 0],
      color: '#3b3024',
    },
  ],
  hooks: [
    {
      tag: 'plates-rattle',
      at: [0, 0.85, 0],
    },
  ],
});
