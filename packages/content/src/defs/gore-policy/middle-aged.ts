import GorePolicyType from '../../types/gore-policy';

export default GorePolicyType.define({
  id: 'gore-policy.middle-aged',
  ageBand: 'MIDDLE_AGED',
  bloodLevel: 'FULL',
  allowDismemberment: true,
  deathTreatment: 'GRAPHIC',
  downedTreatment: 'GRAPHIC',
});
