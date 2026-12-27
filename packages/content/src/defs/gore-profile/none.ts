import GoreProfileType from '../../types/gore-profile';

/**
 * None: a creature that shows no wounds at all (#64: a wild chihuahua flinches and yields; owner
 * decision, "no blood or dismemberment"). Its colours are never drawn.
 */
export default GoreProfileType.define({
  id: 'gore-profile.none',
  bloodLevel: 'NONE',
  bloodColor: '#3a2a20',
  woundColor: '#3a2a20',
  allowDismemberment: false,
  sever: [],
  deathTreatment: 'FADE',
  downedTreatment: 'FADE',
});
