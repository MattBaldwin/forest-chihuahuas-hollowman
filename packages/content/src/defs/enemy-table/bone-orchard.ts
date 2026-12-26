import EnemyTableType from '../../types/enemy-table';

/** Enemies of The Bone Orchard (ring 4). Entries arrive with each enemy (#46–#50) and encounters (#107). */
export default EnemyTableType.define({
  id: 'enemy-table.bone-orchard',
  entries: [
    // The Hollowed (#46): out here only at night, when they are everywhere.
    { enemy: 'enemy.hollowed', weight: 10, phases: ['NIGHT'] },
    // Bark Skins (#48): rings 2–4, by day and by night (they hide in plain sight).
    { enemy: 'enemy.bark-skin', weight: 3 },
    // Needle Crows (#47): on the dead snags, after dark (bible: the watchtower draws them).
    { enemy: 'enemy.needle-crow', weight: 3, phases: ['DUSK', 'NIGHT'] },
  ],
});
