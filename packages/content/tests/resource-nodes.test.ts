import { describe, expect, it } from 'vitest';
import { loadGameContent } from '../src/game-content';
import { ContentRegistry, formatIssue } from '../src/registry';
import ItemType from '../src/types/item';
import ResourceNodeType, { checkResourceNodes } from '../src/types/resource-node';
import ZoneType from '../src/types/zone';

const registry = loadGameContent();
const nodes = registry.all(ResourceNodeType);

const base = {
  id: 'resource-node.test',
  name: 'Test',
  form: 'WOOD_PILE',
  size: [1, 2],
  color: '#5a4330',
  gatherSeconds: 2,
  uses: 2,
  yields: [{ item: 'item.wood', count: [1, 2] }],
  zones: [{ zone: 'zone.campground-edge', weight: 1 }],
} as const;

/** Problems with `def` (only its own), next to the real items and zones it may refer to. */
function issuesFor(def: unknown): string[] {
  const r = new ContentRegistry().addTypes([ResourceNodeType, ItemType, ZoneType]);
  r.register([...registry.all(ItemType), ...registry.all(ZoneType)]);
  try {
    r.register([def]);
  } catch (error) {
    return (error as { issues: Parameters<typeof formatIssue>[0][] }).issues.map(formatIssue);
  }
  return r
    .validate()
    .filter((issue) => issue.id === 'resource-node.test')
    .map(formatIssue);
}

describe('resource-node content', () => {
  it('ships gatherable nodes for every zone ring', () => {
    expect(nodes.length).toBeGreaterThanOrEqual(5);
    for (const zone of registry.all(ZoneType)) {
      const here = nodes.filter((n) => n.zones.some((z) => z.zone === zone.id && z.weight > 0));
      expect(here.length, zone.id).toBeGreaterThanOrEqual(3);
    }
  });

  it('yields only real items, and something on every gather it can', () => {
    for (const node of nodes) {
      for (const line of node.yields) expect(registry.has(line.item), node.id).toBe(true);
      expect(
        node.yields.some((y) => y.count[1] > 0 && y.chance > 0),
        node.id,
      ).toBe(true);
    }
    expect(checkResourceNodes(nodes)).toEqual([]);
  });

  it('can always be gathered: a required tool is held by some item', () => {
    const tools = new Set(registry.all(ItemType).flatMap((i) => i.toolKinds));
    for (const node of nodes) {
      if (node.tool?.required) expect(tools.has(node.tool.kind), node.id).toBe(true);
    }
  });

  it('defaults the verb, chances, rings and richness', () => {
    const r = new ContentRegistry().addTypes([ResourceNodeType]);
    // Without the referenced types the refs are not checked until validate().
    r.register([base]);
    const def = r.require(ResourceNodeType, 'resource-node.test');
    expect(def.verb).toBe('Gather');
    expect(def.richness).toBe(0.25);
    expect(def.yields[0]).toMatchObject({ chance: 1, minRing: 1 });
    expect(def.respawn).toBeUndefined();
  });

  it('rejects broken definitions', () => {
    expect(issuesFor({ ...base, yields: [{ item: 'item.nope', count: [1, 1] }] })).toEqual([
      expect.stringContaining('DANGLING_REFERENCE'),
    ]);
    expect(issuesFor({ ...base, yields: [{ item: 'item.wood', count: [0, 0] }] })).toEqual([
      expect.stringContaining('At least one yield'),
    ]);
    expect(issuesFor({ ...base, yields: [{ item: 'item.wood', count: [3, 1] }] })).not.toEqual([]);
    expect(issuesFor({ ...base, gatherSeconds: 0 })).not.toEqual([]);
    expect(issuesFor({ ...base, tool: { kind: 'SAWING' } })).not.toEqual([]);
    expect(issuesFor({ ...base, zones: [{ zone: 'zone.nowhere', weight: 1 }] })).toEqual([
      expect.stringContaining('DANGLING_REFERENCE'),
    ]);
  });
});
