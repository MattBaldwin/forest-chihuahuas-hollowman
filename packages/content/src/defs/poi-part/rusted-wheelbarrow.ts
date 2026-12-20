import PoiPartType from '../../types/poi-part';

/** A wheelbarrow full of black water and leaves. */
export default PoiPartType.define({
  id: 'poi-part.rusted-wheelbarrow',
  name: 'Rusted Wheelbarrow',
  groups: ['collapsed-root-cellar', 'overgrown-grave-plot', 'sunken-cabin'],
  slot: 'BELONGINGS',
  placeholder: [
    {
      shape: 'BOX',
      size: [0.6, 0.35, 1.0],
      at: [0, 0.45, 0],
      color: '#3b2c22',
      rotation: [0.1, 0, 0],
    },
    {
      shape: 'CYLINDER',
      size: [0.4, 0.08, 0.4],
      at: [0, 0.2, 0.6],
      color: '#1a1716',
      rotation: [0, 0, 1.5708],
    },
  ],
});
