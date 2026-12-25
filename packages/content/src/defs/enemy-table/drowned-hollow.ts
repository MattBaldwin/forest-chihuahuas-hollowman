import EnemyTableType from '../../types/enemy-table';

/** Enemies of Drowned Hollow (ring 3). Entries arrive with each enemy (#46–#50) and encounters (#107). */
export default EnemyTableType.define({
  id: 'enemy-table.drowned-hollow',
  entries: [
    // The Hollowed (#46): rings 1–3 by day and by night.
    { enemy: 'enemy.hollowed', weight: 10 },
  ],
});
