import ContainerType from '../../types/container';

export default ContainerType.define({
  id: 'container.supply-crate',
  name: 'Supply crate',
  form: 'CRATE',
  table: 'loot-table.supply-crate',
  parts: ['poi-part.supply-crate'],
});
