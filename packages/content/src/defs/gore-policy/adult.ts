import GorePolicyType from '../../types/gore-policy';

export default GorePolicyType.define({
  id: 'gore-policy.adult',
  ageBand: 'ADULT',
  bloodLevel: 'FULL',
  allowDismemberment: true,
  deathTreatment: 'GRAPHIC',
  downedTreatment: 'GRAPHIC',
});
