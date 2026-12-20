import PingTypeType from '../../types/ping-type';

/** "Something is here": a warning. Agent's choice (#87): numbers and colour. */
export default PingTypeType.define({
  id: 'ping-type.danger',
  name: 'Danger',
  icon: 'WARNING',
  color: '#ff6b5e',
  lifetimeSeconds: 20,
  maxRangeMeters: 120,
  order: 0,
});
