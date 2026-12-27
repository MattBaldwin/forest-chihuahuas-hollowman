import EnemyTableType from '../../types/enemy-table';

/** Enemies of Whispering Pines (ring 2). Entries arrive with each enemy (#46–#50) and encounters (#107). */
export default EnemyTableType.define({
  id: 'enemy-table.whispering-pines',
  entries: [
    // The Hollowed (#46): rings 1–3 by day and by night.
    // Playable build 1 (#393): by day the visitor is the straggler; the Hollowed comes at night.
    { enemy: 'enemy.hollowed-straggler', weight: 10, phases: ['DAWN', 'DAY', 'DUSK'] },
    { enemy: 'enemy.hollowed', weight: 10, phases: ['NIGHT'] },
    // Bark Skins (#48): rings 2–4, by day and by night (they hide in plain sight).
    { enemy: 'enemy.bark-skin', weight: 3 },
    // Rattlers (#49): rings 2–3 after dark, in packs of three to five.
    { enemy: 'enemy.rattler', weight: 3, phases: ['DUSK', 'NIGHT'], pack: { min: 3, max: 5 } },
    // Needle Crows (#47): in the deep canopy, after dark.
    { enemy: 'enemy.needle-crow', weight: 2, phases: ['DUSK', 'NIGHT'] },
  ],
});
