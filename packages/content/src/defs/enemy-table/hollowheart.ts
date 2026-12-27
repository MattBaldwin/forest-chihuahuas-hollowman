import EnemyTableType from '../../types/enemy-table';

/** Enemies of Hollowheart (ring 5). Entries arrive with each enemy (#46–#50) and encounters (#107). */
export default EnemyTableType.define({
  id: 'enemy-table.hollowheart',
  entries: [
    // The Hollowed (#46): out here only at night, when they are everywhere.
    { enemy: 'enemy.hollowed', weight: 10, phases: ['NIGHT'] },
  ],
});
