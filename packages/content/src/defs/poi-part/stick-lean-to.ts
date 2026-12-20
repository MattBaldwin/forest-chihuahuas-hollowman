import PoiPartType from '../../types/poi-part';

/** A lean-to of cut branches, built in a hurry, never finished. */
export default PoiPartType.define({
  id: 'poi-part.stick-lean-to',
  name: 'Stick Lean-To',
  groups: ['hollowed-campsite', 'trail-shelter'],
  slot: 'SHELTER',
  placement: 'CENTRE',
  blocker: {
    radius: 1.3,
    height: 1.5,
  },
  placeholder: [
    {
      shape: 'BOX',
      size: [2.6, 0.12, 2.1],
      at: [0, 0.75, 0],
      color: '#2e251c',
      rotation: [0.75, 0, 0],
    },
    {
      shape: 'CYLINDER',
      size: [0.08, 2.8, 0.08],
      at: [0, 1.45, -0.7],
      color: '#2e251c',
      rotation: [0, 0, 1.5708],
    },
    {
      shape: 'CYLINDER',
      size: [0.08, 1.6, 0.08],
      at: [1.3, 0.8, -0.7],
      color: '#2e251c',
    },
    {
      shape: 'CYLINDER',
      size: [0.08, 1.6, 0.08],
      at: [-1.3, 0.8, -0.7],
      color: '#2e251c',
    },
  ],
  hooks: [
    {
      tag: 'breathing-under-lean-to',
      at: [0, 0.4, 0],
    },
  ],
});
