import PingTypeType from '../../types/ping-type';

/** "Something worth taking": loot. Agent's choice (#87): numbers and colour. */
export default PingTypeType.define({
  id: 'ping-type.loot',
  name: 'Loot',
  icon: 'LOOT',
  color: '#f2c14e',
  lifetimeSeconds: 30,
  maxRangeMeters: 120,
  order: 1,
});
