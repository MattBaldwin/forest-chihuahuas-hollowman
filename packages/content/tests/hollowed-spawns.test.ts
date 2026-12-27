import { describe, expect, it } from 'vitest';
import { loadGameContent } from '../src/game-content';
import EnemyTableType from '../src/types/enemy-table';
import SessionPresetType from '../src/types/session-preset';
import ZoneType from '../src/types/zone';

/*
 * Where the Hollowed spawn (#46): rings 1–3 by day, every ring at night. And the switch that keeps
 * every creature out of the shipped game until the models land (off in every preset).
 */
describe('Hollowed spawns (#46)', () => {
  const content = loadGameContent();

  it('spawn in rings 1–3 in every phase, and in the deeper rings only at night', () => {
    for (const zone of content.all(ZoneType)) {
      const entries = zone.enemyTables
        .map((id) => content.require(EnemyTableType, id))
        .flatMap((t) => t.entries)
        .filter((e) => e.enemy === 'enemy.hollowed');
      expect(entries, zone.id).toHaveLength(1);
      const phases = entries[0]!.phases;
      if (zone.ring <= 3) expect(phases, zone.id).toBeUndefined();
      else expect(phases, zone.id).toEqual(['NIGHT']);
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
