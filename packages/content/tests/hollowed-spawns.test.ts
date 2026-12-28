import { describe, expect, it } from 'vitest';
import { loadGameContent } from '../src/game-content';
import EnemyTableType from '../src/types/enemy-table';
import SessionPresetType from '../src/types/session-preset';
import ZoneType from '../src/types/zone';

/*
 * Where the Hollowed spawn (#46): rings 1–3 by day, every ring at night. In the playable build
 * (#393) the day's Hollowed in rings 1–3 is its straggler, the night's the Hollowed itself. And the switch that keeps
 * every creature out of the shipped game until the models land (off in every preset).
 */
describe('Hollowed spawns (#46)', () => {
  const content = loadGameContent();

  it('spawn in rings 1–3 in every phase, and in the deeper rings only at night', () => {
    const ALL = ['DAWN', 'DAY', 'DUSK', 'NIGHT'];
    for (const zone of content.all(ZoneType)) {
      const entries = zone.enemyTables
        .map((id) => content.require(EnemyTableType, id))
        .flatMap((t) => t.entries);
      const of = (enemy: string) => entries.filter((e) => e.enemy === enemy);
      const hollowed = of('enemy.hollowed');
      const straggler = of('enemy.hollowed-straggler');
      expect(hollowed, zone.id).toHaveLength(1);
      if (zone.ring > 3) {
        expect(hollowed[0]!.phases, zone.id).toEqual(['NIGHT']);
        expect(straggler, zone.id).toHaveLength(0);
        continue;
      }
      // Each phase has exactly one of them: the straggler by day, if it is there, else the Hollowed.
      const phases = [...hollowed, ...straggler].flatMap((e) => e.phases ?? ALL);
      expect([...phases].sort(), zone.id).toEqual([...ALL].sort());
      if (straggler.length) expect(hollowed[0]!.phases, zone.id).toEqual(['NIGHT']);
    }
  });

  it('stay out of every shipped game until they have models: spawning is off in every preset', () => {
    const presets = content.all(SessionPresetType);
    expect(presets.length).toBeGreaterThan(0);
    for (const p of presets) {
      expect(p.enemySpawns.enabled, p.id).toBe(false);
      // When it is on, Day 1 stays learnable: a clear camp by day, and a quiet start.
      expect(p.enemySpawns.campClearRadius, p.id).toBeGreaterThan(0);
      expect(p.enemySpawns.graceSeconds, p.id).toBeGreaterThan(0);
    }
  });
});
