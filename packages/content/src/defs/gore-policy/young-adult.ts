import GorePolicyType from '../../types/gore-policy';

export default GorePolicyType.define({
  id: 'gore-policy.young-adult',
  ageBand: 'YOUNG_ADULT',
  bloodLevel: 'FULL',
  allowDismemberment: true,
  deathTreatment: 'GRAPHIC',
  downedTreatment: 'GRAPHIC',
});
