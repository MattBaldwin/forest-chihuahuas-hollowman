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
    { shape: 'BOX', size: [3, 0.045, 0.17], at: [0, 0.8, -0.36], color: '#5f4c3a', bevel: 0.015 },
    { shape: 'BOX', size: [3, 0.045, 0.17], at: [0, 0.8, -0.18], color: '#6a5642', bevel: 0.015 },
    { shape: 'BOX', size: [3, 0.045, 0.17], at: [0, 0.8, 0.0], color: '#5b4837', bevel: 0.015 },
    { shape: 'BOX', size: [3, 0.045, 0.17], at: [0, 0.8, 0.18], color: '#6a5642', bevel: 0.015 },
    { shape: 'BOX', size: [3, 0.045, 0.17], at: [0, 0.8, 0.36], color: '#5f4c3a', bevel: 0.015 },
    {
      shape: 'CYLINDER',
      size: [0.07, 1.099, 0.07],
      at: [-1.2, 0.375, -0.06],
      color: '#54432f',
      rotation: [0.715, 0, -0.0],
    },
    {
      shape: 'CYLINDER',
      size: [0.07, 1.099, 0.07],
      at: [-1.2, 0.375, 0.06],
      color: '#54432f',
      rotation: [-0.715, 0, -0.0],
    },
    {
      shape: 'CYLINDER',
      size: [0.07, 1.099, 0.07],
      at: [1.2, 0.375, -0.06],
      color: '#54432f',
      rotation: [0.715, 0, -0.0],
    },
    {
      shape: 'CYLINDER',
      size: [0.07, 1.099, 0.07],
      at: [1.2, 0.375, 0.06],
      color: '#54432f',
      rotation: [-0.715, 0, -0.0],
    },
  ],
  hooks: [
    {
      tag: 'plates-rattle',
      at: [0, 0.85, 0],
    },
  ],
});
