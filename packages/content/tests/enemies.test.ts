import { describe, expect, it } from 'vitest';
import { loadGameContent } from '../src/game-content';
import { ContentRegistry, formatIssue } from '../src/registry';
import EnemyTableType from '../src/types/enemy-table';
import EnemyType from '../src/types/enemy';
import ItemType from '../src/types/item';
import GoreProfileType from '../src/types/gore-profile';
import MovesetType from '../src/types/moveset';
import TreeSpeciesType from '../src/types/tree-species';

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
    expect(def.body).toEqual({ radius: 0.35, height: 1.8, weight: 1 });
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

  it('loads with the game content: the plain test enemy, the Hollowed (#46), Needle Crows (#47), Bark Skins (#48), Rattlers (#49), Snot Meat (#50), the wild chihuahua body (#64), the straggler of the playable build (#393)', () => {
    const content = loadGameContent();
    const enemies = content.all(EnemyType);
    expect(enemies.map((e) => e.id).sort()).toEqual([
      'enemy.bark-skin',
      'enemy.hollowed',
      'enemy.hollowed-straggler',
      'enemy.needle-crow',
      'enemy.practice-hollowed',
      'enemy.rattler',
      'enemy.snot-meat',
      'enemy.wild-chihuahua',
    ]);
    const practice = content.require(EnemyType, 'enemy.practice-hollowed');
    expect(practice.light.kind).toBe('NONE');
    expect(practice.ai.alertRadius).toBe(0); // hunts alone: the default
    // It commits to a swing: it turns slower while winding up than when walking.
    expect(practice.ai.attackTurnRateDegrees).toBeLessThan(practice.ai.turnRateDegrees);
  });

  it('makes Rattlers shrieking, swarming packs with sharp ears, weak to sweeps (#49)', () => {
    const content = loadGameContent();
    const r = content.require(EnemyType, 'enemy.rattler');
    expect(r.ai.shriek).toBeDefined();
    expect(r.ai.swarm).toBeDefined();
    expect(r.perception.hearing).toBeGreaterThan(2);
    expect(r.areaWeakness?.multiplier).toBeGreaterThan(1);
    expect(r.light.kind).toBe('AVOID'); // a minion: no firelight
    // They come in packs, after dark.
    for (const id of ['enemy-table.whispering-pines', 'enemy-table.drowned-hollow']) {
      const entry = content.require(EnemyTableType, id).entries.find((e) => e.enemy === r.id);
      expect(entry?.pack).toEqual({ min: 3, max: 5 });
      expect(entry?.phases).toEqual(['DUSK', 'NIGHT']);
    }
    // Nothing else shrieks or swarms.
    for (const e of content.all(EnemyType)) {
      if (e.id !== r.id) expect(e.ai.shriek ?? e.ai.swarm ?? e.areaWeakness).toBeUndefined();
    }
  });

  it('refuses a pack whose max is under its min', () => {
    const issues = issuesFor([
      enemy(),
      {
        id: 'enemy-table.test-bad-pack',
        entries: [{ enemy: 'enemy.test-shambler', weight: 1, pack: { min: 4, max: 2 } }],
      },
    ]);
    expect(issues.join('\n')).toMatch(/pack/);
  });

  it('makes Snot Meat a thief who moves only unseen and keeps out of firelight (#50)', () => {
    const content = loadGameContent();
    const s = content.require(EnemyType, 'enemy.snot-meat');
    expect(s.ai.movesOnlyWhenUnseen).toBe(true); // Lore #15: look-to-freeze
    expect(s.light.kind).toBe('AVOID'); // a minion: no firelight
    expect(s.ai.temperament).toBe('WARY'); // after the cache, not the campers
    const thief = s.ai.thief!;
    // Fuel first, then marshmallows; every preference is real content.
    expect(thief.prefers).toEqual(['item.wood', 'item.stick', 'item.marshmallow']);
    for (const id of thief.prefers) expect(content.get(ItemType, id)).toBeDefined();
    expect(thief.lines.sneak).toContain('*slithers*');
    expect(thief.lines.steal).toEqual(expect.arrayContaining(['Yoink.', "You weren't looking."]));
    expect(thief.lines.caught.length).toBeGreaterThan(0);
    // Nothing else steals.
    for (const e of content.all(EnemyType)) if (e.id !== s.id) expect(e.ai.thief).toBeUndefined();
    // He creeps in from the camp's edge after dark.
    const edge = content.require(EnemyTableType, 'enemy-table.campground-edge');
    expect(edge.entries.find((e) => e.enemy === s.id)?.phases).toEqual(['DUSK', 'NIGHT']);
  });

  it('refuses a thief that prefers something that is not an item', () => {
    const issues = issuesFor([enemy({ ai: { thief: { prefers: ['item.no-such-thing'] } } })]);
    expect(issues.join('\n')).toMatch(/prefers/);
  });

  it('makes Needle Crows fliers that perch on crow perches, shy of fire (#47)', () => {
    const content = loadGameContent();
    const crow = content.require(EnemyType, 'enemy.needle-crow');
    expect(crow.flight?.perchTag).toBe('crow');
    expect(crow.flight!.diveSpeed).toBeGreaterThan(crow.flight!.climbSpeed);
    expect(crow.light.kind).toBe('AVOID');
    // Some tree species carry the perches it looks for.
    const species = content.all(TreeSpeciesType);
    expect(species.some((t) => t.perches.some((p) => p.tags.includes('crow')))).toBe(true);
    // Nothing else flies.
    for (const e of content.all(EnemyType)) if (e.id !== crow.id) expect(e.flight).toBeUndefined();
  });

  it('makes Bark Skins pass for trees, stalk unseen, wait in reach, and burn (#48)', () => {
    const content = loadGameContent();
    const b = content.require(EnemyType, 'enemy.bark-skin');
    expect(b.disguise).toEqual({ as: 'TREE', droppedBy: ['REVEALED'] });
    expect(b.ai.movesOnlyWhenUnseen).toBe(true);
    expect(b.ai.strikesWhileHeld).toBe(true);
    expect(b.ai.heldBy).toEqual(['REVEALED']);
    expect(b.resist.FIRE).toBeLessThan(0); // takes bonus fire damage
    expect(b.ai.patrolRadius).toBe(0); // stands still, like a tree
    // Defaults: nothing else holds still or strikes while held.
    const h = content.require(EnemyType, 'enemy.hollowed');
    expect([h.disguise, h.ai.strikesWhileHeld, h.ai.heldBy]).toEqual([undefined, false, []]);
  });

  it('makes wild chihuahuas wary, not hostile: no blood, no quarry for the Hollowed (#64)', () => {
    const content = loadGameContent();
    const w = content.require(EnemyType, 'enemy.wild-chihuahua');
    expect(w.ai.temperament).toBe('GUARDED');
    expect(w.ai.ignoredByEnemies).toBe(true);
    expect(w.faction).not.toBe('HOLLOW');
    const gore = content.require(GoreProfileType, w.goreProfile!);
    expect([gore.bloodLevel, gore.allowDismemberment]).toEqual(['NONE', false]);
    // No enemy table spawns it: only chihuahua encounters do.
    for (const t of content.all(EnemyTableType)) {
      expect(t.entries.map((e) => e.enemy)).not.toContain(w.id);
    }
    // Every other enemy is still noticed and fights on.
    const h = content.require(EnemyType, 'enemy.hollowed');
    expect([h.ai.ignoredByEnemies, h.ai.temperament]).toEqual([false, 'HUNTER']);
  });

  it('makes the Hollowed shamble, then sprint, in packs, stopped by a flashlight (#46)', () => {
    // Its speeds against a player's are checked in the sim (tests/hollowed.test.ts).
    const h = loadGameContent().require(EnemyType, 'enemy.hollowed');
    expect(h.runSpeed).toBeGreaterThan(h.walkSpeed * 4); // the sprint is the scare
    expect(h.ai.temperament).toBe('HUNTER');
    expect(h.ai.alertRadius).toBeGreaterThan(0);
    expect(h.light).toMatchObject({ kind: 'STUNNED_BY' });
    if (h.light.kind === 'STUNNED_BY') expect(h.light.stunMs).toBeLessThanOrEqual(2000); // briefly
    expect(h.goreProfile).toBe('gore-profile.flesh');
    expect(loadGameContent().require(GoreProfileType, h.goreProfile!).allowDismemberment).toBe(
      true,
    );
    expect(h.xpTier).toBe(1);
  });
});
