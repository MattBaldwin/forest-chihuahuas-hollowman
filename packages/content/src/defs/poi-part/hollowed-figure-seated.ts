import PoiPartType from '../../types/poi-part';

/** Slumped as if resting, hands open, chest an empty cavity of dead leaves. */
export default PoiPartType.define({
  id: 'poi-part.hollowed-figure-seated',
  name: 'Seated Hollowed Figure',
  groups: ['hollowed-campsite', 'trail-shelter', 'rotted-picnic-site'],
  slot: 'OCCUPANT',
  placeholder: [
    { shape: 'ROCK', size: [0.95, 0.46, 0.6], at: [0.1, 0.1, -0.62], color: '#5d5c57' },
    {
      shape: 'CRUMPLE',
      size: [0.75, 0.14, 0.6],
      at: [0.55, 0.05, -0.25],
      color: '#4d4a42',
      rotation: [0, 0.5, 0],
    },
  ],
  figure: { pose: 'SITTING', at: [0, 0, 0] },
  hooks: [
    {
      tag: 'head-turns',
      at: [0.03, 0.85, 0.18],
    },
  ],
});
