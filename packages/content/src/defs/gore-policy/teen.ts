import GorePolicyType from '../../types/gore-policy';

export default GorePolicyType.define({
  id: 'gore-policy.teen',
  ageBand: 'TEEN',
  bloodLevel: 'MINIMAL',
  allowDismemberment: false,
  deathTreatment: 'CUT_AWAY',
  downedTreatment: 'FADE',
});
