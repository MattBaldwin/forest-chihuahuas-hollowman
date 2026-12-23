import { describe, expect, it } from 'vitest';
import { loadGameContent } from '../src/game-content';
import { ContentRegistry, formatIssue } from '../src/registry';
import ItemType, { checkItems } from '../src/types/item';
import { iconKey } from '../src/schema/icon';

const base = {
  name: 'Thing',
  description: 'A thing.',
  rarity: 'NORMAL',
  stackSize: 1,
  weight: 1,
  asset: 'models/items/thing',
  icon: { paths: ['M4 4h16v16H4Z'] },
} as const;

function issuesFor(defs: readonly unknown[]): string[] {
  const registry = new ContentRegistry().addTypes([ItemType]);
  try {
    registry.register(defs);
  } catch (error) {
    return (error as { issues: Parameters<typeof formatIssue>[0][] }).issues.map(formatIssue);
  }
  return registry.validate().map(formatIssue);
}

describe('item content', () => {
  it('ships the initial item set', () => {
    const ids = loadGameContent()
      .all(ItemType)
      .map((d) => d.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        'item.wood',
        'item.stone',
        'item.fiber',
        'item.bone',
        'item.cloth',
        'item.scrap-metal',
        'item.stick',
        'item.rock',
        'item.torch',
        'item.marshmallow',
        'item.flashlight-battery',
      ]),
    );
  });

  it('fills defaults: no stats, consumed on use', () => {
    const content = loadGameContent();
    expect(content.require(ItemType, 'item.wood').stats).toEqual({});
    expect(content.require(ItemType, 'item.marshmallow').use?.consumed).toBe(true);
  });

  it('accepts a well-formed item of each wearer', () => {
    expect(
      issuesFor([
        { ...base, id: 'item.a', category: 'RESOURCE', usableBy: 'BOTH' },
        {
          ...base,
          id: 'item.b',
          category: 'ARMOR',
          usableBy: 'PLAYER',
          equipSlot: 'HEAD',
          tier: 'CRAFTED',
          stats: { ARMOR: 2 },
        },
        {
          ...base,
          id: 'item.c',
          category: 'CHIHUAHUA_GEAR',
          usableBy: 'CHIHUAHUA',
          equipSlot: 'COLLAR',
          rarity: 'LEGENDARY',
        },
      ]),
    ).toEqual([]);
  });

  it('rejects malformed fields', () => {
    const issues = issuesFor([
      {
        ...base,
        id: 'item.bad',
        category: 'chihuahua-gear',
        usableBy: 'DOG',
        stackSize: 0,
        weight: -1,
        rarity: 'COMMON',
        stats: { SPEEDINESS: 3 },
        asset: 'Models/Thing',
      },
    ]);
    for (const field of [
      'category',
      'usableBy',
      'stackSize',
      'weight',
      'rarity',
      'stats',
      'asset',
    ]) {
      expect(issues.some((i) => i.includes(` at ${field}`))).toBe(true);
    }
  });

  it('defaults to no modifiers and one hand, and ships gear for every visible slot kind', () => {
    const content = loadGameContent();
    expect(content.require(ItemType, 'item.stick')).toMatchObject({
      modifiers: [],
      twoHanded: false,
    });
    expect(content.require(ItemType, 'item.splitting-maul').twoHanded).toBe(true);
    const slots = new Set(content.all(ItemType).map((d) => d.equipSlot));
    for (const slot of ['BODY', 'HANDS', 'FEET', 'MAIN_HAND', 'OFF_HAND', 'TRINKET']) {
      expect(slots.has(slot as never), slot).toBe(true);
    }
  });

  it('accepts stat modifiers and rejects malformed ones', () => {
    const armor = { ...base, category: 'ARMOR', usableBy: 'PLAYER', equipSlot: 'FEET' } as const;
    expect(
      issuesFor([
        {
          ...armor,
          id: 'item.ok',
          modifiers: [
            { stat: 'MOVE_SPEED', op: 'MULTIPLY', value: 1.1 },
            { stat: 'STAMINA_MAX', op: 'ADD', value: 5 },
          ],
        },
      ]),
    ).toEqual([]);
    for (const bad of [
      { stat: 'LUCK', op: 'ADD', value: 1 },
      { stat: 'ARMOR', op: 'DIVIDE', value: 2 },
      { stat: 'ARMOR', op: 'ADD', value: Number.POSITIVE_INFINITY },
    ]) {
      const issues = issuesFor([{ ...armor, id: 'item.bad', modifiers: [bad] }]);
      expect(
        issues.some((i) => i.includes(' at modifiers')),
        JSON.stringify(bad),
      ).toBe(true);
    }
  });

  it('rejects a use with no effects or an unknown resource', () => {
    const issues = issuesFor([
      { ...base, id: 'item.x', category: 'CONSUMABLE', usableBy: 'PLAYER', use: { effects: [] } },
      {
        ...base,
        id: 'item.y',
        category: 'CONSUMABLE',
        usableBy: 'PLAYER',
        use: { effects: [{ kind: 'RESTORE', resource: 'MANA', amount: 5 }] },
      },
    ]);
    expect(issues).toHaveLength(2);
  });
});

describe('item icons (#194)', () => {
  it('rejects an item with no icon', () => {
    const { icon: _icon, ...noIcon } = base;
    const issues = issuesFor([
      { ...noIcon, id: 'item.a', category: 'RESOURCE', usableBy: 'PLAYER' },
    ]);
    expect(issues.join('\n')).toMatch(/item\.a.*icon/);
  });

  it('rejects an empty icon and paths that are not SVG path data', () => {
    for (const icon of [
      { paths: [] },
      { paths: [''] },
      { paths: ['<path d="M0 0"/>'] },
      { paths: ['L4 4'] },
    ]) {
      const issues = issuesFor([
        { ...base, icon, id: 'item.a', category: 'RESOURCE', usableBy: 'PLAYER' },
      ]);
      expect(issues.join('\n'), JSON.stringify(icon)).toMatch(/icon/);
    }
  });

  it('gives every shipped item an icon of its own', () => {
    const defs = loadGameContent().all(ItemType);
    const byIcon = new Map<string, string[]>();
    for (const def of defs) {
      expect(def.icon.paths.length, def.id).toBeGreaterThan(0);
      const key = iconKey(def.icon);
      byIcon.set(key, [...(byIcon.get(key) ?? []), def.id]);
    }
    // Items may share an icon only when they are variants of each other; none are yet.
    const shared = [...byIcon.values()].filter((ids) => ids.length > 1);
    expect(shared).toEqual([]);
  });

  it('gives every shipped item a model of its own (its rendered icon, ADR 0047)', () => {
    const byAsset = new Map<string, string[]>();
    for (const def of loadGameContent().all(ItemType)) {
      expect(def.asset, def.id).toMatch(/^models\/items\/[a-z0-9-]+$/);
      byAsset.set(def.asset, [...(byAsset.get(def.asset) ?? []), def.id]);
    }
    expect([...byAsset.values()].filter((ids) => ids.length > 1)).toEqual([]);
  });
});

describe('checkItems', () => {
  const rule = (def: Record<string, unknown>) =>
    checkItems([{ id: 'item.t', ...def } as Parameters<typeof checkItems>[0][number]]).map(
      (v) => v.message,
    );

  it('requires an equip slot for equippable categories, and none for the rest', () => {
    expect(rule({ category: 'WEAPON', usableBy: 'PLAYER' })).toEqual(['WEAPON needs an equipSlot']);
    expect(rule({ category: 'RESOURCE', usableBy: 'PLAYER', equipSlot: 'HEAD' })[0]).toMatch(
      /RESOURCE cannot go in HEAD/,
    );
  });

  it('keeps the slot inside the category', () => {
    expect(rule({ category: 'ARMOR', usableBy: 'PLAYER', equipSlot: 'MAIN_HAND' })[0]).toMatch(
      /ARMOR cannot go in MAIN_HAND/,
    );
  });

  it('matches the slot to the wearer', () => {
    expect(rule({ category: 'CHIHUAHUA_GEAR', usableBy: 'PLAYER', equipSlot: 'COLLAR' })).toEqual([
      'COLLAR is a CHIHUAHUA slot, so usableBy must be CHIHUAHUA',
    ]);
    expect(rule({ category: 'WEAPON', usableBy: 'BOTH', equipSlot: 'MAIN_HAND' })).toEqual([
      'MAIN_HAND is a PLAYER slot, so usableBy must be PLAYER',
    ]);
  });

  it('allows twoHanded only on main-hand items', () => {
    expect(
      rule({ category: 'WEAPON', usableBy: 'PLAYER', equipSlot: 'MAIN_HAND', twoHanded: true }),
    ).toEqual([]);
    expect(
      rule({ category: 'WEAPON', usableBy: 'PLAYER', equipSlot: 'OFF_HAND', twoHanded: true }),
    ).toEqual(['Only a MAIN_HAND item can be twoHanded (it also takes the off hand)']);
    expect(rule({ category: 'RESOURCE', usableBy: 'BOTH', twoHanded: true })).toHaveLength(1);
  });

  it('allows a moveset only on main-hand items', () => {
    expect(
      rule({
        category: 'WEAPON',
        usableBy: 'PLAYER',
        equipSlot: 'MAIN_HAND',
        moveset: 'moveset.club',
      }),
    ).toEqual([]);
    expect(
      rule({
        category: 'LIGHT',
        usableBy: 'PLAYER',
        equipSlot: 'OFF_HAND',
        moveset: 'moveset.club',
      }),
    ).toEqual(['Only a MAIN_HAND item attacks, so only it can have a moveset']);
  });

  it('requires a use on consumables', () => {
    expect(rule({ category: 'CONSUMABLE', usableBy: 'BOTH' })).toEqual([
      'A CONSUMABLE needs a use',
    ]);
    expect(rule({ category: 'CONSUMABLE', usableBy: 'BOTH', use: { effects: [] } })).toEqual([]);
  });
});
