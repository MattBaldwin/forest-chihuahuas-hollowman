import { describe, expect, it } from 'vitest';
import { loadGameContent } from '../src/game-content';
import { ContentRegistry, formatIssue } from '../src/registry';
import ContainerType, { checkContainers } from '../src/types/container';
import ItemType from '../src/types/item';
import LootTableType, { checkLootTables } from '../src/types/loot-table';
import PoiPartType from '../src/types/poi-part';

const registry = loadGameContent();
const tables = registry.all(LootTableType);
const containers = registry.all(ContainerType);

/** Problems `defs` (loot tables) cause, beside the real items. */
function issuesFor(defs: unknown[]): string[] {
  const r = new ContentRegistry().addTypes([LootTableType, ItemType]);
  r.register(registry.all(ItemType));
  try {
    r.register(defs);
  } catch (error) {
    return (error as { issues: Parameters<typeof formatIssue>[0][] }).issues.map(formatIssue);
  }
  return r
    .validate()
    .filter((issue) => issue.id?.startsWith('loot-table.'))
    .map(formatIssue);
}

describe('loot-table content', () => {
  it('ships tables that give something, with no loops', () => {
    expect(tables.length).toBeGreaterThanOrEqual(4);
    expect(checkLootTables(tables)).toEqual([]);
    for (const t of tables)
      expect(
        t.entries.some((e) => !e.nothing),
        t.id,
      ).toBe(true);
  });

  it('takes exactly one of item, table or nothing per entry', () => {
    const both = { id: 'loot-table.t', entries: [{ item: 'item.wood', nothing: true, weight: 1 }] };
    expect(issuesFor([both]).join('\n')).toMatch(/exactly one/);
    const none = { id: 'loot-table.t', entries: [{ weight: 1 }] };
    expect(issuesFor([none]).join('\n')).toMatch(/exactly one/);
    const ok = { id: 'loot-table.t', entries: [{ item: 'item.wood', count: [1, 3], weight: 2 }] };
    expect(issuesFor([ok])).toEqual([]);
  });

  it('refuses nested tables that loop', () => {
    const a = { id: 'loot-table.a', entries: [{ table: 'loot-table.b', weight: 1 }] };
    const b = { id: 'loot-table.b', entries: [{ table: 'loot-table.a', weight: 1 }] };
    expect(issuesFor([a, b]).join('\n')).toMatch(/loop back/);
  });

  it('refuses entries for items that do not exist', () => {
    const bad = { id: 'loot-table.t', entries: [{ item: 'item.nope', weight: 1 }] };
    expect(issuesFor([bad]).join('\n')).toMatch(/Dangling/);
  });
});

describe('container content', () => {
  it('has a crate, a backpack and a cooler, each on parts worldgen places', () => {
    expect(new Set(containers.map((c) => c.form))).toEqual(
      new Set(['CRATE', 'BACKPACK', 'COOLER']),
    );
    const parts = new Set(registry.all(PoiPartType).map((p) => p.id));
    for (const c of containers)
      for (const p of c.parts) expect(parts.has(p as never), c.id).toBe(true);
    expect(checkContainers(containers)).toEqual([]);
  });

  it('gives a part to one container only', () => {
    const issues = checkContainers([
      { id: 'container.a', parts: ['poi-part.supply-crate'] },
      { id: 'container.b', parts: ['poi-part.supply-crate'] },
    ]);
    expect(issues).toHaveLength(1);
  });
});
