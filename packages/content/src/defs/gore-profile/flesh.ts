import GoreProfileType from '../../types/gore-profile';

/**
 * Flesh: the Hollowed and other once-human minions (art direction: full blood, dismemberment,
 * graphic death). The blood is the palette's blood token, darkened for the night grade.
 * The fallback: until enemies name their profile (#44), every enemy uses this one.
 */
export default GoreProfileType.define({
  id: 'gore-profile.flesh',
  bloodLevel: 'FULL',
  bloodColor: '#6e0d0d',
  woundColor: '#4a0a0c',
  allowDismemberment: true,
  sever: [
    { location: 'HEAD', part: 'HEAD', minDamageFraction: 0.15, lethalOnly: true },
    { location: 'TORSO', part: 'ARM', minDamageFraction: 0.15, lethalOnly: true },
    { location: 'LEGS', part: 'LEG', minDamageFraction: 0.15, lethalOnly: true },
    { location: 'TORSO', part: 'ARM', minDamageFraction: 0.6, lethalOnly: false },
  ],
  deathTreatment: 'GRAPHIC',
  downedTreatment: 'GRAPHIC',
  fallback: true,
});
