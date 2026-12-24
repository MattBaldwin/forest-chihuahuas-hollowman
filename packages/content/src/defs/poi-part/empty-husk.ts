import PoiPartType from '../../types/poi-part';

/** A jacket and boots laid out flat as if the person inside just ran out of themselves. */
export default PoiPartType.define({
  id: 'poi-part.empty-husk',
  name: 'Empty Clothes',
  groups: ['hollowed-campsite', 'abandoned-scout-camp'],
  slot: 'OCCUPANT',
  placeholder: [
    { shape: 'CRUMPLE', size: [0.62, 0.13, 0.66], at: [0, 0.05, 0.05], color: '#5b3b2a' },
    {
      shape: 'CRUMPLE',
      size: [0.62, 0.1, 0.2],
      at: [-0.42, 0.04, 0.2],
      color: '#5b3b2a',
      rotation: [0, 0.5, 0],
    },
    {
      shape: 'CRUMPLE',
      size: [0.6, 0.1, 0.2],
      at: [0.44, 0.04, 0.12],
      color: '#54362a',
      rotation: [0, -0.7, 0],
    },
    {
      shape: 'CRUMPLE',
      size: [0.27, 0.1, 0.82],
      at: [-0.15, 0.04, -0.6],
      color: '#3d4148',
      rotation: [0, 0.08, 0],
    },
    {
      shape: 'CRUMPLE',
      size: [0.27, 0.1, 0.82],
      at: [0.16, 0.04, -0.6],
      color: '#3d4148',
      rotation: [0, -0.12, 0],
    },
    {
      shape: 'BOX',
      size: [0.1, 0.09, 0.27],
      at: [-0.2, 0.045, -1.08],
      color: '#2a211b',
      rotation: [0, 0.2, 0],
      bevel: 0.03,
    },
    {
      shape: 'BOX',
      size: [0.1, 0.17, 0.11],
      at: [-0.18, 0.13, -1.0],
      color: '#33281f',
      rotation: [0.08, 0.2, 0],
      bevel: 0.03,
    },
    {
      shape: 'BOX',
      size: [0.1, 0.09, 0.27],
      at: [0.24, 0.05, -1.1],
      color: '#2a211b',
      rotation: [0, -0.5, 1.45],
      bevel: 0.03,
    },
    {
      shape: 'BOX',
      size: [0.1, 0.17, 0.11],
      at: [0.12, 0.05, -1.02],
      color: '#33281f',
      rotation: [0, -0.5, 1.45],
      bevel: 0.03,
    },
  ],
  hooks: [
    {
      tag: 'footprints-lead-away',
      at: [0, 0, -1.5],
    },
  ],
});
