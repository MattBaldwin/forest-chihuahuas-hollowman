import PoiPartType from '../../types/poi-part';

/** A child's bear, sat upright, facing the way you came. */
export default PoiPartType.define({
  id: 'poi-part.faded-teddy-bear',
  name: 'Faded Teddy Bear',
  groups: [
    'hollowed-campsite',
    'rotted-picnic-site',
    'overgrown-grave-plot',
    'bone-cairn',
    'wrong-thing',
  ],
  slot: 'BELONGINGS',
  placeholder: [
    { shape: 'ROCK', size: [0.2, 0.26, 0.18], at: [0, 0.13, 0], color: '#86705a' },
    { shape: 'ROCK', size: [0.17, 0.16, 0.16], at: [0.01, 0.31, 0.01], color: '#86705a' },
    { shape: 'SPHERE', size: [0.065, 0.065, 0.04], at: [-0.065, 0.385, 0], color: '#86705a' },
    { shape: 'SPHERE', size: [0.065, 0.065, 0.04], at: [0.08, 0.38, 0], color: '#86705a' },
    { shape: 'SPHERE', size: [0.08, 0.07, 0.06], at: [0.01, 0.29, 0.085], color: '#a08a70' },
    { shape: 'SPHERE', size: [0.022, 0.018, 0.015], at: [0.01, 0.31, 0.115], color: '#1a1512' },
    { shape: 'SPHERE', size: [0.02, 0.02, 0.012], at: [-0.025, 0.335, 0.085], color: '#0c0b0a' },
    { shape: 'SPHERE', size: [0.02, 0.02, 0.012], at: [0.045, 0.335, 0.085], color: '#0c0b0a' },
    {
      shape: 'SPHERE',
      size: [0.085, 0.075, 0.19],
      at: [-0.075, 0.045, 0.12],
      color: '#86705a',
      rotation: [0, -0.3, 0],
    },
    {
      shape: 'SPHERE',
      size: [0.085, 0.075, 0.19],
      at: [0.08, 0.045, 0.12],
      color: '#86705a',
      rotation: [0, 0.35, 0],
    },
    {
      shape: 'SPHERE',
      size: [0.065, 0.17, 0.07],
      at: [-0.115, 0.16, 0.03],
      color: '#86705a',
      rotation: [-0.3, 0, -0.4],
    },
    {
      shape: 'SPHERE',
      size: [0.065, 0.17, 0.07],
      at: [0.115, 0.15, 0.03],
      color: '#86705a',
      rotation: [-0.4, 0, 0.5],
    },
  ],
  hooks: [
    {
      tag: 'toy-facing-you',
      at: [0, 0.2, 0],
    },
  ],
});
