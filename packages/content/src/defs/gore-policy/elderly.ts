import GorePolicyType from '../../types/gore-policy';

export default GorePolicyType.define({
  id: 'gore-policy.elderly',
  ageBand: 'ELDERLY',
  bloodLevel: 'FULL',
  allowDismemberment: true,
  deathTreatment: 'GRAPHIC',
  downedTreatment: 'GRAPHIC',
});
