import GoreProfileType from '../../types/gore-profile';

/**
 * Flesh: the Hollowed and other once-human minions (art direction: full blood, dismemberment,
 * graphic death). In the air the blood is the palette's blood token (#251: it has to read on a
 * phone); on the ground it is that token darkened for the night grade, as if drying.
 * The fallback: until enemies name their profile (#44), every enemy uses this one.
 */
export default GoreProfileType.define({
  id: 'gore-profile.flesh',
  bloodLevel: 'FULL',
  bloodColor: '#6e0d0d',
  sprayColor: '#9b1616',
  entrySplash: 0.33,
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
