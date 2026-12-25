import EnemyTableType from '../../types/enemy-table';

/** Enemies of Whispering Pines (ring 2). Entries arrive with each enemy (#46–#50) and encounters (#107). */
export default EnemyTableType.define({
  id: 'enemy-table.whispering-pines',
  entries: [
    // The Hollowed (#46): rings 1–3 by day and by night.
    { enemy: 'enemy.hollowed', weight: 10 },
    // Bark Skins (#48): rings 2–4, by day and by night (they hide in plain sight).
    { enemy: 'enemy.bark-skin', weight: 3 },
  ],
});
