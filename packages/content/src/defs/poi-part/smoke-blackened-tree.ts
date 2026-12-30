import PoiPartType from '../../types/poi-part';

/**
 * A dead young tree, burnt black up to the height of a tall fire, its wood bare and pale above.
 * What is left of a blanket hangs from a branch.
 */
export default PoiPartType.define({
  id: 'poi-part.smoke-blackened-tree',
  name: 'Smoke-Blackened Tree',
  groups: ['dropped-camp'],
  slot: 'SHELTER',
  placement: 'CENTRE',
  blocker: { radius: 0.2, height: 3.2 },
  placeholder: [
    { shape: 'STUMP', size: [0.95, 0.9, 0.95], at: [0, 0.3, 0], color: '#17130f' },
    {
      shape: 'CYLINDER',
      size: [0.31, 1.252, 0.31],
      at: [0.03, 1.125, 0.015],
      color: '#17130f',
      colorTop: '#1e1914',
      rotation: [0.024, 0, -0.048],
    },
    {
      shape: 'CYLINDER',
      size: [0.25, 1.053, 0.25],
      at: [0.03, 2.225, 0.005],
      color: '#4a4038',
      colorTop: '#c9bda6',
      rotation: [-0.048, 0, 0.057],
    },
    {
      shape: 'CONE',
      size: [0.2, 0.757, 0.2],
      at: [0.03, 3.075, 0.015],
      color: '#c9bda6',
      rotation: [0.093, 0, -0.106],
    },
    {
      shape: 'CYLINDER',
      size: [0.075, 0.84, 0.075],
      at: [0.385, 2.185, 0.125],
      color: '#a89c86',
      colorTop: '#c9bda6',
      rotation: [0.384, 0, -0.923],
    },
    {
      shape: 'CONE',
      size: [0.045, 0.526, 0.045],
      at: [0.825, 2.63, 0.235],
      color: '#c9bda6',
      rotation: [0.108, 0, -0.495],
    },
    {
      shape: 'CYLINDER',
      size: [0.065, 0.744, 0.065],
      at: [-0.26, 2.565, -0.09],
      color: '#b3a78f',
      colorTop: '#c9bda6',
      rotation: [-0.396, 0, 0.894],
    },
    {
      shape: 'CONE',
      size: [0.06, 0.515, 0.06],
      at: [-0.165, 1.59, 0.13],
      color: '#17130f',
      rotation: [0.885, 0, 0.987],
    },
    {
      shape: 'CLOTH',
      size: [0.7, 0.95, 0.16],
      at: [0.52, 1.72, 0.17],
      color: '#4a4038',
      colorTop: '#cfc4ac',
      rotation: [0, -0.15, 0.1],
    },
    { shape: 'MOUND', size: [1.5, 0.12, 1.3], at: [0.15, 0.02, 0.55], color: '#2a2724' },
    {
      shape: 'CYLINDER',
      size: [0.07, 0.889, 0.07],
      at: [0.075, 0.085, 0.625],
      color: '#17130f',
      rotation: [1.298, 0, -1.274],
    },
    {
      shape: 'CYLINDER',
      size: [0.06, 0.798, 0.06],
      at: [0.265, 0.09, 0.625],
      color: '#1e1914',
      rotation: [1.391, 0, 0.795],
    },
  ],
  hooks: [{ tag: 'ash-still-warm', at: [0.15, 0.2, 0.55] }],
});
