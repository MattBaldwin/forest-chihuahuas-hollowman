import PoiPartType from '../../types/poi-part';

/** What the forest left: bones, a torn jacket, no sign of a struggle. */
export default PoiPartType.define({
  id: 'poi-part.scattered-remains',
  name: 'Scattered Remains',
  groups: ['hollowed-campsite', 'overgrown-grave-plot', 'bone-cairn', 'collapsed-root-cellar'],
  slot: 'OCCUPANT',
  placeholder: [
    { shape: 'CRUMPLE', size: [0.75, 0.16, 0.85], at: [0.1, 0.06, -0.3], color: '#3b3328' },
    { shape: 'ROCK', size: [0.17, 0.2, 0.22], at: [-0.05, 0.09, 0.12], color: '#a39a88' },
    {
      shape: 'BOX',
      size: [0.11, 0.05, 0.1],
      at: [-0.05, 0.03, 0.24],
      color: '#9a917f',
      bevel: 0.02,
    },
    { shape: 'SPHERE', size: [0.05, 0.05, 0.03], at: [-0.09, 0.1, 0.215], color: '#1a1613' },
    { shape: 'SPHERE', size: [0.05, 0.05, 0.03], at: [-0.01, 0.1, 0.215], color: '#1a1613' },
    {
      shape: 'CYLINDER',
      size: [0.035, 0.424, 0.035],
      at: [0.35, 0.045, 0.2],
      color: '#a39a88',
      rotation: [1.546, 0, -0.337],
    },
    { shape: 'SPHERE', size: [0.067, 0.067, 0.067], at: [0.28, 0.04, 0.0], color: '#a39a88' },
    { shape: 'SPHERE', size: [0.067, 0.067, 0.067], at: [0.42, 0.05, 0.4], color: '#a39a88' },
    {
      shape: 'CYLINDER',
      size: [0.03, 0.399, 0.03],
      at: [-0.275, 0.035, 0.365],
      color: '#a39a88',
      rotation: [1.544, 0, -0.385],
    },
    { shape: 'SPHERE', size: [0.057, 0.057, 0.057], at: [-0.35, 0.03, 0.18], color: '#a39a88' },
    { shape: 'SPHERE', size: [0.057, 0.057, 0.057], at: [-0.2, 0.04, 0.55], color: '#a39a88' },
    { shape: 'ARC', size: [0.3, 0.17, 0.018], at: [0.12, 0.12, -0.32], color: '#9a917f' },
    { shape: 'ARC', size: [0.3, 0.17, 0.018], at: [0.12, 0.12, -0.245], color: '#9a917f' },
    { shape: 'ARC', size: [0.3, 0.17, 0.018], at: [0.12, 0.12, -0.17], color: '#9a917f' },
    { shape: 'ARC', size: [0.3, 0.17, 0.018], at: [0.12, 0.12, -0.095], color: '#9a917f' },
    { shape: 'ARC', size: [0.3, 0.17, 0.018], at: [0.12, 0.12, -0.02], color: '#9a917f' },
  ],
  hooks: [
    {
      tag: 'remains-gone-on-return',
      at: [0, 0.1, 0],
    },
  ],
});
