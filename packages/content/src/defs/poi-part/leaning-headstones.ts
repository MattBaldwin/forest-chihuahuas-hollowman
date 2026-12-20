import PoiPartType from '../../types/poi-part';

/** Headstones in a ring, all leaning towards the middle. */
export default PoiPartType.define({
  id: 'poi-part.leaning-headstones',
  name: 'Leaning Headstones',
  groups: ['overgrown-grave-plot'],
  slot: 'SHELTER',
  placement: 'CENTRE',
  placeholder: [
    {
      shape: 'BOX',
      size: [0.55, 1.0, 0.16],
      at: [1.568, 0.45, 0.318],
      color: '#4a4844',
      rotation: [0.1412, 0.2, 0.1842],
    },
    {
      shape: 'BOX',
      size: [0.55, 1.0, 0.16],
      at: [0.428, 0.45, 1.542],
      color: '#4a4844',
      rotation: [-0.1719, 1.3, -0.1714],
    },
    {
      shape: 'BOX',
      size: [0.55, 1.0, 0.16],
      at: [-1.282, 0.45, 0.958],
      color: '#4a4844',
      rotation: [0.2345, 2.5, 0.0567],
    },
    {
      shape: 'BOX',
      size: [0.55, 1.0, 0.16],
      at: [-1.357, 0.45, -0.848],
      color: '#4a4844',
      rotation: [-0.2486, 3.7, 0.0877],
    },
    {
      shape: 'BOX',
      size: [0.55, 1.0, 0.16],
      at: [0.298, 0.45, -1.572],
      color: '#4a4844',
      rotation: [0.2114, 4.9, -0.1861],
    },
  ],
  hooks: [
    {
      tag: 'names-scratched-out',
      at: [0, 0.5, 0],
    },
  ],
});
