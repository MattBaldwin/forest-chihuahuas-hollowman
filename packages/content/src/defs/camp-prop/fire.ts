import CampPropType from '../../types/camp-prop';

/**
 * The camp's fire, at the camp centre. The collider covers the stone ring (its outer edge is
 * about 0.87 m out) and stands 0.5 m, above the 0.35 m a character steps up, so nobody walks
 * through it. A jump clears 0.5 m, so it is not standable: a player who lands on it slides off.
 */
export default CampPropType.define({
  id: 'camp-prop.fire',
  name: 'Campfire',
  offset: [0, 0],
  collider: { radius: 0.9, height: 0.5, standable: false },
  visual: { type: 'CAMPFIRE' },
});
