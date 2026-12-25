import ContainerType from '../../types/container';

export default ContainerType.define({
  id: 'container.cooler',
  name: 'Cooler',
  form: 'COOLER',
  table: 'loot-table.cooler',
  parts: ['poi-part.overturned-cooler'],
  searchSeconds: 1,
});
