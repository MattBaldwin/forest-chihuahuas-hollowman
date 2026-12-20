import PoiPartType from '../../types/poi-part';

/** The church bell, cracked, half-buried where it fell from the steeple. */
export default PoiPartType.define({
  id: 'poi-part.fallen-bell',
  name: 'Fallen Bell',
  groups: ['burned-church'],
  slot: 'BELONGINGS',
  placeholder: [
    {
      shape: 'CONE',
      size: [1.0, 1.0, 1.0],
      at: [0, 0.45, 0],
      color: '#3b3530',
      rotation: [0.4, 0, 1.3],
    },
  ],
  hooks: [
    {
      tag: 'bell-tolls-once',
      at: [0, 0.5, 0],
    },
  ],
});
