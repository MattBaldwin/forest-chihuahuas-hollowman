import { describe, expect, it } from 'vitest';
import { loadGameContent } from '../src/game-content';
import { ContentRegistry, formatIssue } from '../src/registry';
import EnemyTableType from '../src/types/enemy-table';
import EnemyType from '../src/types/enemy';
import GoreProfileType from '../src/types/gore-profile';
import MovesetType from '../src/types/moveset';

const enemy = (over: Record<string, unknown> = {}) => ({
  id: 'enemy.test-shambler',
  name: 'Test shambler',
  model: 'models/test-shambler',
  healthMax: 40,
  xpTier: 1,
  ...over,
});

function issuesFor(defs: readonly unknown[]): string[] {
  const registry = new ContentRegistry().addTypes([
    EnemyType,
    EnemyTableType,
    GoreProfileType,
    MovesetType,
  ]);
  try {
    registry.register(defs);
  } catch (error) {
    return (error as { issues: Parameters<typeof formatIssue>[0][] }).issues.map(formatIssue);
  }
  return registry.validate().map(formatIssue);
}

describe('enemies (#44)', () => {
  it('fills a minimal enemy with the documented defaults', () => {
    const registry = new ContentRegistry().addTypes([EnemyType]);
    registry.register([enemy()]);
    const def = registry.get(EnemyType, 'enemy.test-shambler')!;
    expect(def.faction).toBe('HOLLOW');
    expect(def.body).toEqual({ radius: 0.35, height: 1.8 });
    expect(def.ai.temperament).toBe('HUNTER');
    expect(def.ai.leashRadius).toBeGreaterThan(def.ai.patrolRadius);
    expect(def.perception.sightRange).toBe(25);
    expect(def.light).toEqual({ kind: 'NONE' });
    expect(def.stats).toEqual({});
  });

  it('takes every light response, with its own fields', () => {
    expect(issuesFor([enemy({ light: { kind: 'AVOID', threshold: 0.3 } })])).toEqual([]);
    expect(issuesFor([enemy({ light: { kind: 'STUNNED_BY', stunMs: 1500 } })])).toEqual([]);
    expect(issuesFor([enemy({ light: { kind: 'VULNERABLE_ONLY_IN' } })])).toEqual([]);
    expect(issuesFor([enemy({ light: { kind: 'STUNNED_BY' } })]).join()).toMatch(/stunMs/);
    expect(issuesFor([enemy({ light: { kind: 'GLOW' } })])).not.toEqual([]);
  });

  it('rejects a run slower than the walk and a leash inside the patrol', () => {
    expect(issuesFor([enemy({ walkSpeed: 3, runSpeed: 2 })]).join()).toMatch(/runSpeed/);
    expect(issuesFor([enemy({ ai: { patrolRadius: 20, leashRadius: 15 } })]).join()).toMatch(
      /leashRadius/,
    );
  });

  it('checks its references and the tables that list it, with their phases', () => {
    expect(issuesFor([enemy({ moveset: 'moveset.nothing' })]).join()).toMatch(/Dangling/);
    expect(issuesFor([enemy({ goreProfile: 'gore-profile.nothing' })]).join()).toMatch(/Dangling/);
    const table = {
      id: 'enemy-table.test',
      entries: [{ enemy: 'enemy.test-shambler', weight: 2, phases: ['NIGHT'] }],
    };
    expect(issuesFor([enemy(), table])).toEqual([]);
    expect(
      issuesFor([enemy(), { ...table, entries: [{ enemy: 'enemy.nobody', weight: 1 }] }]).join(),
    ).toMatch(/Dangling/);
    expect(
      issuesFor([enemy(), { ...table, entries: [{ ...table.entries[0], phases: ['NOON'] }] }]),
    ).not.toEqual([]);
  });

  it('takes a loot table ID ahead of #37, checked for its form and type', () => {
    expect(issuesFor([enemy({ loot: 'loot-table.shambler' })])).toEqual([]);
    expect(issuesFor([enemy({ loot: 'gore-profile.shambler' })]).join()).toMatch(/loot-table/);
    expect(issuesFor([enemy({ loot: 'Not An Id' })]).join()).toMatch(/loot-table/);
  });

  it('loads with the game content: one plain test enemy, in no table (#46–#50 add the rest)', () => {
    const content = loadGameContent();
    const enemies = content.all(EnemyType);
    expect(enemies.map((e) => e.id)).toEqual(['enemy.practice-hollowed']);
    const [practice] = enemies;
    expect(practice!.light.kind).toBe('NONE');
    // It commits to a swing: it turns slower while winding up than when walking.
    expect(practice!.ai.attackTurnRateDegrees).toBeLessThan(practice!.ai.turnRateDegrees);
  });
});
