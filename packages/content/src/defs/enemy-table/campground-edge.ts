import EnemyTableType from '../../types/enemy-table';

/** Enemies of Campground Edge (ring 1). Entries arrive with each enemy (#46–#50) and encounters (#107). */
export default EnemyTableType.define({
  id: 'enemy-table.campground-edge',
  entries: [
    // The Hollowed (#46): rings 1–3 by day and by night.
    // Playable build 1 (#393): by day the visitor is the straggler; the Hollowed comes at night.
    { enemy: 'enemy.hollowed-straggler', weight: 10, phases: ['DAWN', 'DAY', 'DUSK'] },
    { enemy: 'enemy.hollowed', weight: 10, phases: ['NIGHT'] },
    // Snot Meat (#50): creeps in from the camp's edge after dark to raid the stash.
    { enemy: 'enemy.snot-meat', weight: 2, phases: ['DUSK', 'NIGHT'] },
  ],
});
