import PingTypeType from '../../types/ping-type';

/** "Go here": a waypoint, and the default ping. Agent's choice (#87): numbers and colour. */
export default PingTypeType.define({
  id: 'ping-type.go-here',
  name: 'Go here',
  icon: 'WAYPOINT',
  color: '#8fd8f2',
  lifetimeSeconds: 25,
  maxRangeMeters: 120,
  order: 2,
  default: true,
});
