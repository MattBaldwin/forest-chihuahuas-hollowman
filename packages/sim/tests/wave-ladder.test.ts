import { EnemyTableType, EnemyType, MarkRulesType, loadGameContent, type MarkRulesDef } from '@fch/content';
import type { Phase } from '@fch/protocol';
import { expect, it } from 'vitest';
import { createWaves } from '../src/mark/waves';
import { createRng } from '@fch/shared';

/**
 * The night's wave night by night (#482): one on the first night, two from half-way through it,
 * one more each night after, up to three and then four.
 */

const CONTENT = loadGameContent();
const WAVES: MarkRulesDef['waves'] = CONTENT.all(MarkRulesType)[0]!.waves;
const hollowed = CONTENT.require(EnemyType, 'enemy.hollowed');
const TPS = 20;

it('the wave grows night by night, and by one half-way through each night', () => {
  let phase: Phase = 'DAY';
  let night = 1;
  let share = 0;
  let next = 100;
  let spawned = 0;
  const w = createWaves({
    rules: { ...WAVES, atLeast: 3, atLeastByNight: [1, 2, 3], halfNightExtra: 1, liveCap: 40 },
    rng: createRng('ladder'),
    dt: 1 / TPS,
    phase: () => phase,
    night: () => night,
    nightShare: () => share,
    enabled: () => true,
    camp: { x: 0, z: 0 },
    players: () => [{ eid: 1, x: 0, z: 0 }],
    // No Mark at all: the ladder alone sizes the wave.
    tonight: () => ({ players: [1], total: 0, angered: new Map(), zones: new Map() }),
    home: () => 'zone.whispering-pines',
    tablesFor: () => [CONTENT.require(EnemyTableType, 'enemy-table.whispering-pines')],
    enemy: () => hollowed,
    walkable: () => true,
    watched: () => false,
    sourceLight: () => 0,
    insideFire: () => false,
    spawn: () => {
      spawned++;
      return next++;
    },
    despawn: () => {},
    summon: () => {},
    sendTo: () => {},
    alive: () => true,
    exists: () => true,
    position: () => ({ x: 50, z: 0 }),
  });
  let t = 0;
  const run = (seconds: number) => {
    for (let i = 0; i < seconds * TPS; i++) w.spawner(t++);
  };
  const counts: string[] = [];
  for (night = 1; night <= 5; night++) {
    phase = 'DAY';
    run(1);
    phase = 'NIGHT';
    share = 0;
    spawned = 0;
    run(60);
    const early = spawned + w.queued().length;
    share = 0.5;
    run(60);
    counts.push(`${early}→${spawned + w.queued().length}`);
  }
  expect(counts).toEqual(['1→2', '2→3', '3→4', '3→4', '3→4']);
});
