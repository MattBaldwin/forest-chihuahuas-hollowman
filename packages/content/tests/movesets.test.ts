import { describe, expect, it } from 'vitest';
import { loadGameContent } from '../src/game-content';
import { ContentRegistry, formatIssue } from '../src/registry';
import ItemType from '../src/types/item';
import MovesetType from '../src/types/moveset';

const move = {
  windupMs: 200,
  activeMs: 100,
  recoveryMs: 250,
  damageMultiplier: 1,
  staminaCost: 10,
  arcDegrees: 60,
};

function issuesFor(defs: readonly unknown[]): string[] {
  const registry = new ContentRegistry().addTypes([ItemType, MovesetType]);
  try {
    registry.register(defs);
  } catch (error) {
    return (error as { issues: Parameters<typeof formatIssue>[0][] }).issues.map(formatIssue);
  }
  return registry.validate().map(formatIssue);
}

describe('movesets', () => {
  it('ships the unarmed moveset and one for every melee weapon', () => {
    const content = loadGameContent();
    expect(content.get(MovesetType, 'moveset.unarmed')).toBeDefined();
    for (const id of ['item.stick', 'item.rock', 'item.splitting-maul']) {
      const item = content.require(ItemType, id);
      expect(item.moveset, id).toBeDefined();
      expect(content.get(MovesetType, item.moveset!), id).toBeDefined();
    }
  });

  it('fills defaults: physical damage, no stagger', () => {
    const def = MovesetType.schema.parse({
      id: 'moveset.t',
      hitRadius: 0.2,
      light: move,
      heavy: move,
    });
    expect(def.damageType).toBe('PHYSICAL');
    expect(def.light.hitStaggerMs).toBe(0);
  });

  it('rejects timings without an active tick, and malformed numbers', () => {
    const issues = issuesFor([
      {
        id: 'moveset.t',
        hitRadius: 0,
        damageType: 'ICE',
        light: { ...move, activeMs: 10 },
        heavy: { ...move, damageMultiplier: -1, windupMs: 1.5 },
      },
    ]);
    expect(issues.join('\n')).toMatch(/hitRadius/);
    expect(issues.join('\n')).toMatch(/damageType/);
    expect(issues.join('\n')).toMatch(/light\.activeMs/);
    expect(issues.join('\n')).toMatch(/heavy\.damageMultiplier/);
    expect(issues.join('\n')).toMatch(/heavy\.windupMs/);
  });

  it('reports an item pointing at a moveset that does not exist', () => {
    const issues = issuesFor([
      {
        id: 'item.club',
        name: 'Club',
        description: 'A club.',
        rarity: 'NORMAL',
        category: 'WEAPON',
        stackSize: 1,
        weight: 1,
        usableBy: 'PLAYER',
        equipSlot: 'MAIN_HAND',
        moveset: 'moveset.missing',
        asset: 'models/items/club',
        icon: { paths: ['M5 19 15 9'] },
      },
    ]);
    expect(issues.join('\n')).toMatch(/no moveset with ID "moveset.missing"/);
  });
});
