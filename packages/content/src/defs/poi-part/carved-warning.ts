import PoiPartType from '../../types/poi-part';

/** Words gouged into a fallen log with a knife. */
export default PoiPartType.define({
  id: 'poi-part.carved-warning',
  name: 'Carved Warning',
  groups: [
    'hollowed-campsite',
    'overgrown-grave-plot',
    'bone-cairn',
    'burned-church',
    'collapsed-root-cellar',
  ],
  slot: 'LORE',
  text: 'Carved deep into the log: IT CANNOT CROSS THE FIRE.',
  placeholder: [
    {
      shape: 'CYLINDER',
      size: [0.4, 3.0, 0.4],
      at: [0, 0.2, 0],
      color: '#2a2119',
      rotation: [1.5708, 0.3, 0],
    },
  ],
});
