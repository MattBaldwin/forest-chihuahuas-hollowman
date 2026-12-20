import PoiPartType from '../../types/poi-part';

/** A clapboard church burned to its black frame, the steeple standing crooked. */
export default PoiPartType.define({
  id: 'poi-part.burned-church-nave',
  name: 'Burned Church',
  groups: ['burned-church'],
  slot: 'SHELTER',
  placement: 'CENTRE',
  blocker: {
    radius: 1.5,
    height: 7,
  },
  placeholder: [
    {
      shape: 'BOX',
      size: [0.4, 4, 12],
      at: [-3.5, 2, 0],
      color: '#1a1715',
    },
    {
      shape: 'BOX',
      size: [0.4, 2.6, 12],
      at: [3.5, 1.3, 0],
      color: '#1a1715',
    },
    {
      shape: 'BOX',
      size: [7.4, 5, 0.4],
      at: [0, 2.5, -6],
      color: '#1a1715',
    },
    {
      shape: 'BOX',
      size: [2.4, 7, 2.4],
      at: [0, 3.5, 6.4],
      color: '#1d1a17',
    },
    {
      shape: 'CONE',
      size: [2.6, 3, 2.6],
      at: [0.3, 7.6, 6.4],
      color: '#141210',
      rotation: [0.25, 0, 0.2],
    },
  ],
  hooks: [
    {
      tag: 'figure-in-pews',
      at: [0, 1, 0],
    },
    {
      tag: 'singing-in-church',
      at: [0, 2, -5],
    },
  ],
});
