import { describe, expect, it } from 'vitest';
import { loadGameContent } from '../src/game-content';
import { ContentRegistry, formatIssue } from '../src/registry';
import ChihuahuaType from '../src/types/chihuahua';
import ItemType from '../src/types/item';
import RecipeType, { checkRecipes, unlockMaterials } from '../src/types/recipe';

const registry = loadGameContent();
const recipes = registry.all(RecipeType);

const base = {
  id: 'recipe.test',
  inputs: [{ item: 'item.stick', count: 1 }],
  outputs: [{ item: 'item.torch', count: 1 }],
  seconds: 2,
  unlock: { kind: 'START' },
};

/** Problems `defs` (recipes) cause, beside the real items and chihuahuas. */
function issuesFor(defs: unknown[]): string[] {
  const r = new ContentRegistry().addTypes([RecipeType, ItemType, ChihuahuaType]);
  r.register(registry.all(ItemType));
  r.register(registry.all(ChihuahuaType));
  try {
    r.register(defs);
  } catch (error) {
    return (error as { issues: Parameters<typeof formatIssue>[0][] }).issues.map(formatIssue);
  }
  return r
    .validate()
    .filter((issue) => issue.id?.startsWith('recipe.'))
    .map(formatIssue);
}

describe('recipe content (#307)', () => {
  it('ships the first recipes, each making a real item from real items', () => {
    expect(recipes.map((r) => r.id).sort()).toEqual([
      'recipe.camp-jacket',
      'recipe.torch',
      'recipe.work-gloves',
    ]);
    expect(checkRecipes(recipes)).toEqual([]);
    for (const recipe of recipes) {
      for (const line of [...recipe.inputs, ...recipe.outputs]) {
        expect(registry.has(line.item), `${recipe.id} → ${line.item}`).toBe(true);
      }
    }
  });

  it('lets a new player make a light by hand from the start', () => {
    const torch = registry.require(RecipeType, 'recipe.torch');
    expect(torch.station).toBe('NONE');
    expect(torch.unlock.kind).toBe('START');
  });

  it('accepts a minimal recipe and fills its defaults', () => {
    expect(issuesFor([base])).toEqual([]);
    expect(RecipeType.schema.parse(base).station).toBe('NONE');
  });

  it('validates every requirement and unlock shape', () => {
    const ok = [
      { ...base, station: 'CAMPFIRE' },
      { ...base, unlock: { kind: 'MATERIALS' } },
      { ...base, unlock: { kind: 'MATERIALS', items: ['item.fiber'] } },
      { ...base, unlock: { kind: 'NOTE', note: 'item.cloth' } },
      { ...base, unlock: { kind: 'CHIHUAHUA' } },
      { ...base, requiresStructure: 'structure.workbench' },
      { ...base, requiresChihuahua: { role: 'KEEPER' } },
      { ...base, requiresChihuahua: { chihuahua: 'chihuahua.moss' } },
    ];
    for (const def of ok) expect(issuesFor([def]), JSON.stringify(def)).toEqual([]);
    const bad: [unknown, RegExp][] = [
      [{ ...base, inputs: [] }, /inputs/],
      [{ ...base, inputs: [{ item: 'item.nope', count: 1 }] }, /item\.nope/],
      [{ ...base, inputs: [{ item: 'item.stick', count: 0 }] }, /count/],
      [{ ...base, seconds: 0 }, /seconds/],
      [{ ...base, station: 'FORGE' }, /station/],
      [{ ...base, unlock: { kind: 'NOTE' } }, /note/],
      [{ ...base, unlock: { kind: 'NOTE', note: 'chihuahua.moss' } }, /item/],
      [{ ...base, requiresStructure: 'item.stick' }, /structure/],
      [{ ...base, requiresChihuahua: {} }, /chihuahua or a role/],
      [{ ...base, requiresChihuahua: { role: 'CHEF' } }, /role/],
      [{ ...base, requiresChihuahua: { chihuahua: 'chihuahua.nobody' } }, /chihuahua\.nobody/],
    ];
    for (const [def, re] of bad)
      expect(issuesFor([def]).join('\n'), JSON.stringify(def)).toMatch(re);
  });

  it('refuses loops and repeated lines', () => {
    const rule = (def: object) => checkRecipes([{ ...base, ...def }]).map((v) => v.message);
    expect(rule({ outputs: [{ item: 'item.stick', count: 2 }] })).toEqual([
      'item.stick is also an input',
    ]);
    expect(
      rule({
        inputs: [
          { item: 'item.stick', count: 1 },
          { item: 'item.stick', count: 1 },
        ],
      }),
    ).toEqual(['item.stick is listed twice']);
  });

  it('learns a MATERIALS recipe from its inputs unless it names its own items', () => {
    const parse = (unlock: object) => RecipeType.schema.parse({ ...base, unlock });
    expect(unlockMaterials(parse({ kind: 'MATERIALS' }))).toEqual(['item.stick']);
    expect(unlockMaterials(parse({ kind: 'MATERIALS', items: ['item.fiber'] }))).toEqual([
      'item.fiber',
    ]);
    expect(unlockMaterials(parse({ kind: 'START' }))).toEqual([]);
  });
});

describe('what a made item says it is made of (#362)', () => {
  // Every item's name, and materials that are no item in the game: an output's description may
  // name only what its recipe uses.
  const OTHER_MATERIALS = ['leather', 'canvas', 'wool', 'silk', 'iron', 'steel', 'rope', 'hide'];
  const resolve = (t: unknown) => (typeof t === 'string' ? t : JSON.stringify(t));
  const words = (text: string) => new Set(text.toLowerCase().match(/[a-z]+/g) ?? []);

  it.each(recipes.map((r) => [r.id, r] as const))('%s', (_id, recipe) => {
    const uses = new Set(recipe.inputs.map((i) => i.item));
    for (const output of recipe.outputs) {
      const def = registry.get(ItemType, output.item)!;
      const said = words(resolve(def.description));
      const wrong: string[] = [];
      for (const item of registry.all(ItemType)) {
        if (item.id === output.item || uses.has(item.id)) continue;
        const name = resolve(item.name).toLowerCase();
        if (!name.includes(' ') && said.has(name)) wrong.push(name);
      }
      for (const m of OTHER_MATERIALS) if (said.has(m)) wrong.push(m);
      expect(wrong, `${output.item}: "${resolve(def.description)}"`).toEqual([]);
    }
  });
});
