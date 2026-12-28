import { describe, expect, it } from 'vitest';
import { resolveText } from '../src';
import { loadGameContent } from '../src/game-content';
import ContainerType from '../src/types/container';
import ItemType from '../src/types/item';
import ResourceNodeType from '../src/types/resource-node';

const registry = loadGameContent();

/**
 * One rule for the capitals of what the HUD names in the world (#393 review: "Camp fire",
 * "Loose Stones", "your pack"): the first word only, as a sentence.
 */
describe('names of things in the world take a capital on the first word only', () => {
  const named = [
    ...registry.all(ResourceNodeType),
    ...registry.all(ItemType),
    ...registry.all(ContainerType),
  ].map((d) => ({ id: d.id, name: resolveText(d.name) }));

  it.each(named)('$id: "$name"', ({ name }) => {
    const [first = '', ...rest] = name.split(/\s+/);
    expect(first[0]).toBe(first[0]?.toUpperCase());
    for (const word of rest) expect(word, name).toBe(word.toLowerCase());
  });
});
