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
    { shape: 'STUMP', size: [0.8, 0.5, 0.8], at: [0, 0.16, 0], color: '#3d352e' },
    {
      shape: 'LOFT',
      size: [0.5, 3.5, 0.5],
      at: [0, 1.65, 0],
      color: '#a4977f',
      colorTop: '#c9bda6',
      stain: { color: '#3a322b', height: 1.55, ragged: 0.42 },
      rings: [
        { at: [0, -1.7, 0], r: [0.168, 0.168] },
        { at: [0, -1.3, 0], r: [0.178, 0.172] },
        { at: [0.01, -0.95, 0.01], r: [0.155, 0.15] },
        { at: [0.03, -0.5, 0.02], r: [0.14, 0.135] },
        { at: [0.05, 0.3, 0.01], r: [0.115, 0.11] },
        { at: [0.01, 1.0, -0.01], r: [0.085, 0.08] },
        { at: [0.03, 1.5, 0.02], r: [0.045, 0.05] },
        { at: [0.06, 1.73, 0.03], r: [0.006, 0.006] },
      ],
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
      color: '#3a322b',
      rotation: [0.885, 0, 0.987],
    },
    {
      shape: 'DRAPE',
      size: [0.8, 1.3, 0.3],
      at: [0.46, 1.75, 0.16],
      color: '#8d8370',
      colorTop: '#cfc4ac',
      stain: { color: '#3a322b', height: 1.52, ragged: 0.14 },
      ties: [
        [-0.28, 0.29, -0.09],
        [0.02, 0.5, -0.01],
        [0.25, 0.66, 0.06],
      ],
    },
    { shape: 'MOUND', size: [1.5, 0.12, 1.3], at: [0.15, 0.02, 0.55], color: '#2a2724' },
    {
      shape: 'CYLINDER',
      size: [0.07, 0.889, 0.07],
      at: [0.075, 0.085, 0.625],
      color: '#3a322b',
      rotation: [1.298, 0, -1.274],
    },
    {
      shape: 'CYLINDER',
      size: [0.06, 0.798, 0.06],
      at: [0.265, 0.09, 0.625],
      color: '#453c33',
      rotation: [1.391, 0, 0.795],
    },
  ],
  hooks: [{ tag: 'ash-still-warm', at: [0.15, 0.2, 0.55] }],
});
