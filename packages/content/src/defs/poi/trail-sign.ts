import PoiType from '../../types/poi';

/** An old trail marker at the path's edge, sometimes with a note pinned to it or a warning cut in. */
export default PoiType.define({
  id: 'poi.trail-sign',
  name: 'Trail Marker',
  zones: ['zone.campground-edge', 'zone.whispering-pines', 'zone.drowned-hollow'],
  weight: 3,
  radius: 1.5,
  minSpacing: 25,
  setting: 'DRY',
  placement: 'TRAILSIDE',
  parts: {
    group: 'trail-sign',
    slots: [
      { slot: 'BELONGINGS', count: [1, 1] },
      { slot: 'LORE', count: [0, 1] },
    ],
  },
});
