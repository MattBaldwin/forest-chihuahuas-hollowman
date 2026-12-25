import ContainerType from '../../types/container';

export default ContainerType.define({
  id: 'container.backpack',
  name: 'Backpack',
  form: 'BACKPACK',
  table: 'loot-table.backpack',
  parts: ['poi-part.spilled-backpack', 'poi-part.dropped-pack'],
  searchSeconds: 1,
});
