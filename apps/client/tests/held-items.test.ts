import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { ItemType } from '@fch/content';
import { describe, expect, it } from 'vitest';
import { gameContent } from '../src/content';
import { ITEM_HOLDS } from '../src/items/hold';
import { ITEM_MODELS } from '../src/items/registry';

/**
 * #421: a weapon a player can get must show in the hand. An item shows there only with a model
 * (`items/models`) and a hold (`items/holds`); without the hold it is swung invisibly.
 */

/** Content kinds a player meets only through the test kit (Test starts), never in a build. */
const TEST_KIT_ONLY = new Set(['item', 'start-scenario']);

/** Every item id that content outside the test kit names: loot, recipes, nodes, drops. */
function reachableItems(): Set<string> {
  const content = gameContent();
  const items = new Set<string>(content.all(ItemType).map((i) => i.id));
  const found = new Set<string>();
  const walk = (v: unknown): void => {
    if (typeof v === 'string') {
      if (items.has(v)) found.add(v);
    } else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  for (const type of content.typeNames()) {
    if (TEST_KIT_ONLY.has(type)) continue;
    for (const def of content.all(type)) walk(def);
  }
  return found;
}

/** A GLB's position bounds in its own space (quantised positions, its one node's scale). */
function glbBounds(file: string): { min: number[]; max: number[] } {
  const data = readFileSync(file);
  const json = JSON.parse(data.subarray(20, 20 + data.readUInt32LE(12)).toString('utf8')) as {
    nodes: { mesh?: number; scale?: number[] }[];
    meshes: { primitives: { attributes: { POSITION: number } }[] }[];
    accessors: { min: number[]; max: number[]; normalized?: boolean; componentType: number }[];
  };
  const node = json.nodes.find((n) => n.mesh !== undefined)!;
  const scale = node.scale ?? [1, 1, 1];
  const a = json.accessors[json.meshes[node.mesh!]!.primitives[0]!.attributes.POSITION]!;
  // A normalised SHORT (5122) runs -32767..32767 for -1..1.
  const unit = a.normalized && a.componentType === 5122 ? 1 / 32767 : 1;
  return {
    min: a.min.map((v, i) => v * unit * scale[i]!),
    max: a.max.map((v, i) => v * unit * scale[i]!),
  };
}

describe('what a player can hold (#421)', () => {
  it('every main-hand item a player can get has a model and a hold', () => {
    const reachable = reachableItems();
    const missing = gameContent()
      .all(ItemType)
      .filter((item) => item.equipSlot === 'MAIN_HAND' && reachable.has(item.id))
      .filter((item) => !ITEM_MODELS.has(item.asset) || !ITEM_HOLDS.has(item.asset))
      .map((item) => item.id);
    expect(missing).toEqual([]);
    // The walk finds them at all: the stick and the rock are found in the forest.
    expect([...reachable]).toEqual(expect.arrayContaining(['item.stick', 'item.rock']));
  });

  it.each(['stick', 'rock'])('the %s is gripped inside it, along its longest side', (name) => {
    const hold = ITEM_HOLDS.get(`models/items/${name}`)!;
    expect(hold).toBeDefined();
    const file = resolve(__dirname, `../public/assets/items/models/items/${name}.glb`);
    expect(existsSync(file)).toBe(true);
    const { min, max } = glbBounds(file);
    hold.at.forEach((v, i) => {
      expect(v).toBeGreaterThan(min[i]!);
      expect(v).toBeLessThan(max[i]!);
    });
    const size = max.map((v, i) => v - min[i]!);
    const longest = size.indexOf(Math.max(...size));
    const along = hold.along.map(Math.abs);
    expect(along.indexOf(Math.max(...along))).toBe(longest);
  });
});
