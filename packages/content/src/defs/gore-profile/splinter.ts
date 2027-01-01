import GoreProfileType from '../../types/gore-profile';

/**
 * Splinter: creatures of wood and bark (Bark Skins, #48). They bleed dark amber sap and lose
 * limbs, never heads (the head is the trunk).
 */
export default GoreProfileType.define({
  id: 'gore-profile.splinter',
  body: 'WOOD',
  bloodLevel: 'LIGHT',
  bloodColor: '#5a3a12',
  woundColor: '#c9a56a',
  allowDismemberment: true,
  sever: [
    { location: 'TORSO', part: 'ARM', minDamageFraction: 0.1, lethalOnly: true },
    { location: 'LEGS', part: 'LEG', minDamageFraction: 0.1, lethalOnly: true },
    { location: 'HEAD', part: 'ARM', minDamageFraction: 0.1, lethalOnly: true },
  ],
  deathTreatment: 'GRAPHIC',
  downedTreatment: 'GRAPHIC',
});
