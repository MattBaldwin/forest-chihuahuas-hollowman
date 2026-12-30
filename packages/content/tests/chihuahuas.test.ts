import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { generateChihuahuaDocs, isChihuahuaDocsCurrent } from '../scripts/chihuahua-docs';
import { loadGameContent } from '../src/game-content';
import { PLANNED_RECIPES, teachableUnlocks } from '../src/planned-recipes';
import { ContentRegistry, defineContentType, formatIssue } from '../src/registry';
import { RARITIES, resolveText } from '../src/schema/primitives';
import ChihuahuaType, {
  CHIHUAHUA_ROLES,
  DIALOGUE_CONTEXTS,
  EQUIPMENT_SLOTS_BY_RARITY,
  MAX_LINE_LENGTH,
  MIN_TYPES_PER_RARITY,
  MIN_TYPES_PER_ROLE,
  checkChihuahuas,
  danglingPendingRefs,
  isChihuahuaVoice,
  type ChihuahuaDef,
} from '../src/types/chihuahua';
import ItemType from '../src/types/item';
import ZoneType from '../src/types/zone';
import { CONTENT_DEFS, CONTENT_TYPES } from '../src/generated/content-index';

const content = loadGameContent();
const roster = content.all(ChihuahuaType);
const byId = (id: string) => content.require(ChihuahuaType, id);

function allLines(def: ChihuahuaDef): string[] {
  return DIALOGUE_CONTEXTS.flatMap((c) =>
    def.dialogue[c].flatMap((t) => (typeof t === 'string' ? [t] : Object.values(t))),
  );
}

/** A minimal valid definition, for schema tests. */
const sample = {
  id: 'chihuahua.sample',
  name: 'Sample',
  description: 'A test chihuahua.',
  rarity: 'NORMAL',
  role: 'GUARDIAN',
  baseStats: { health: 50, damage: 5, attackSpeed: 1, moveSpeed: 6, armor: 0, senseRadius: 10 },
  passive: {
    name: 'Test',
    description: 'Test.',
    modifiers: [{ stat: 'ARMOR', op: 'ADD', value: 1 }],
  },
  ability: 'ability.sample',
  campJob: 'camp-job.sample',
  craftingUnlocks: ['recipe.sample'],
  equipmentSlots: 1,
  spawn: [{ zone: 'zone.sample', weight: 1 }],
  recruitment: [{ kind: 'PURIFY' }],
  dialogue: {
    greeting: ['HELLO.'],
    recruited: ['YES.'],
    idle: ['HM.'],
    danger: ['RUN.'],
    farewell: ['GO.'],
  },
  model: 'models/chihuahuas/sample',
} as const;

const SampleZone = defineContentType('zone', z.object({}));

function schemaIssues(def: unknown): string[] {
  const registry = new ContentRegistry().addTypes([ChihuahuaType, SampleZone, ItemType]);
  try {
    registry.register([def, { id: 'zone.sample' }]);
  } catch (error) {
    return (error as { issues: Parameters<typeof formatIssue>[0][] }).issues.map(formatIssue);
  }
  return [];
}

describe('chihuahua roster', () => {
  it('has at least 15 types, with the returning and named new ones', () => {
    expect(roster.length).toBeGreaterThanOrEqual(15);
    const ids = roster.map((d) => d.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        // Returning from the prequel.
        'chihuahua.standard',
        'chihuahua.mohawk',
        'chihuahua.elder',
        // New.
        'chihuahua.ember',
        'chihuahua.moss',
        'chihuahua.shade',
        'chihuahua.lantern',
        'chihuahua.frost',
        'chihuahua.thunder',
        // Legendary.
        'chihuahua.the-first-bork',
        'chihuahua.old-mother-yip',
      ]),
    );
    expect(byId('chihuahua.the-first-bork').rarity).toBe('LEGENDARY');
    expect(byId('chihuahua.old-mother-yip').rarity).toBe('LEGENDARY');
  });

  it('covers every rarity and every role at least twice', () => {
    for (const rarity of RARITIES) {
      expect(roster.filter((d) => d.rarity === rarity).length).toBeGreaterThanOrEqual(2);
    }
    for (const role of CHIHUAHUA_ROLES) {
      expect(roster.filter((d) => d.role === role).length).toBeGreaterThanOrEqual(2);
    }
  });

  it('speaks only in short ALL CAPS lines (dialogue lint)', () => {
    const bad = roster.flatMap((d) =>
      allLines(d)
        .filter((line) => !isChihuahuaVoice(line))
        .map((line) => `${d.id}: "${line}"`),
    );
    expect(bad).toEqual([]);
  });

  it('never names George: his fate is never explained, least of all by a chihuahua', () => {
    const lines = roster
      .flatMap(allLines)
      .concat(
        roster.flatMap((d) => [resolveText(d.description), resolveText(d.passive.description)]),
      );
    expect(lines.filter((l) => /george/i.test(l))).toEqual([]);
  });

  it('has distinct names, abilities and models, and one file per type', () => {
    const unique = (xs: string[]) => new Set(xs).size === xs.length;
    expect(unique(roster.map((d) => resolveText(d.name)))).toBe(true);
    expect(unique(roster.map((d) => d.ability))).toBe(true);
    expect(unique(roster.map((d) => d.model))).toBe(true);
    // Each def module exports one chihuahua, so the index imports one module per type.
    expect(
      CONTENT_DEFS.filter((d) => (d as { id: string }).id.startsWith('chihuahua.')),
    ).toHaveLength(roster.length);
    expect(CONTENT_TYPES).toContain(ChihuahuaType);
  });

  it('only spawns where the zone allows its rarity', () => {
    const bad: string[] = [];
    for (const def of roster) {
      for (const rule of def.spawn) {
        const zone = content.require(ZoneType, rule.zone);
        if (!(zone.chihuahuaRarityWeights[def.rarity] ?? 0)) bad.push(`${def.id} in ${zone.id}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('meets every rarity each zone allows with at least one type that spawns there (#149)', () => {
    // The zones' rarity ranges rise outwards (checkZones); the roster must fill each of them.
    const missing: string[] = [];
    for (const zone of content.all(ZoneType)) {
      for (const [rarity, weight] of Object.entries(zone.chihuahuaRarityWeights)) {
        if (!(weight! > 0)) continue;
        const types = roster.filter(
          (d) => d.rarity === rarity && d.spawn.some((rule) => rule.zone === zone.id),
        );
        if (types.length === 0) missing.push(`${rarity} in ${zone.id}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('never puts a Legendary type in rings 1–3', () => {
    for (const def of roster.filter((d) => d.rarity === 'LEGENDARY')) {
      for (const rule of def.spawn) {
        expect(content.require(ZoneType, rule.zone).ring).toBeGreaterThan(3);
      }
    }
  });

  it('gives rarer types at least as many equipment slots', () => {
    const order = (d: ChihuahuaDef) => RARITIES.indexOf(d.rarity);
    for (const a of roster) {
      for (const b of roster) {
        if (order(a) < order(b)) expect(a.equipmentSlots).toBeLessThanOrEqual(b.equipmentSlots);
      }
    }
  });

  it('every type has a passive, an ability, a camp job and a crafting unlock', () => {
    for (const def of roster) {
      expect(def.passive.modifiers.length).toBeGreaterThan(0);
      expect(def.ability.startsWith('ability.')).toBe(true);
      expect(def.campJob.startsWith('camp-job.')).toBe(true);
      expect(def.craftingUnlocks.length).toBeGreaterThan(0);
    }
  });

  it('has no dangling ability, job or recipe refs once those types exist', () => {
    expect(danglingPendingRefs(content)).toEqual([]);
  });

  it('lists only planned recipes: each with its issue, named by the roster, not yet defined', () => {
    const planned = Object.keys(PLANNED_RECIPES);
    const named = new Set(roster.flatMap((d) => d.craftingUnlocks as readonly string[]));
    expect(planned.length).toBeGreaterThan(0);
    for (const id of planned) expect(PLANNED_RECIPES[id], id).toMatch(/^#\d+$/);
    // Remove a recipe from PLANNED_RECIPES when its issue defines it…
    expect(planned.filter((id) => content.has(id))).toEqual([]);
    // …and never keep one no chihuahua names any more.
    expect(planned.filter((id) => !named.has(id))).toEqual([]);
  });

  it('never offers a player a planned recipe (#307)', () => {
    for (const def of roster) {
      const shown = teachableUnlocks(content, def.craftingUnlocks);
      expect(
        shown.filter((id) => id in PLANNED_RECIPES),
        def.id,
      ).toEqual([]);
      expect(
        shown.every((id) => content.has(id)),
        def.id,
      ).toBe(true);
    }
    // A defined recipe a chihuahua names does come through.
    expect(teachableUnlocks(content, ['recipe.torch', 'recipe.moss-bandage'])).toEqual([
      'recipe.torch',
    ]);
  });
});

describe('chihuahua schema', () => {
  it('accepts a minimal definition and fills defaults', () => {
    expect(schemaIssues(sample)).toEqual([]);
    const parsed = ChihuahuaType.schema.parse(sample);
    expect(parsed.spawn[0]?.phases).toEqual(['DAY', 'DUSK', 'NIGHT', 'DAWN']);
    expect(parsed.spawn[0]?.conditions).toEqual([]);
    expect(parsed.dialogue.combat).toEqual([]);
  });

  it('rejects lowercase and long dialogue, in every translation', () => {
    const lower = { ...sample, dialogue: { ...sample.dialogue, idle: ['Stay in the light.'] } };
    expect(schemaIssues(lower).join('\n')).toMatch(/ALL CAPS/);
    const fr = {
      ...sample,
      dialogue: { ...sample.dialogue, idle: [{ en: 'STAY.', fr: 'Reste.' }] },
    };
    expect(schemaIssues(fr).join('\n')).toMatch(/ALL CAPS/);
    const long = {
      ...sample,
      dialogue: { ...sample.dialogue, idle: ['A'.repeat(MAX_LINE_LENGTH + 1)] },
    };
    expect(schemaIssues(long).join('\n')).toMatch(/short/);
    expect(isChihuahuaVoice('STAY IN THE LIGHT.')).toBe(true);
    expect(isChihuahuaVoice('Stay in the light.')).toBe(false);
  });

  it('requires the five core dialogue groups', () => {
    const { farewell: _, ...rest } = sample.dialogue;
    expect(schemaIssues({ ...sample, dialogue: rest }).join('\n')).toMatch(/dialogue\.farewell/);
  });

  it('checks the namespace of pending ability, job and recipe refs', () => {
    expect(schemaIssues({ ...sample, ability: 'item.stick' }).join('\n')).toMatch(
      /must reference a "ability"/,
    );
    expect(schemaIssues({ ...sample, campJob: 'Camp Job' }).join('\n')).toMatch(
      /not a valid content ID/,
    );
    expect(schemaIssues({ ...sample, craftingUnlocks: ['ability.x'] }).join('\n')).toMatch(
      /must reference a "recipe"/,
    );
  });

  it('rejects unknown roles, bad recruitment and empty spawn rules', () => {
    expect(schemaIssues({ ...sample, role: 'HEALER' })).not.toEqual([]);
    expect(schemaIssues({ ...sample, recruitment: [] })).not.toEqual([]);
    expect(schemaIssues({ ...sample, recruitment: [{ kind: 'OFFERING', items: [] }] })).not.toEqual(
      [],
    );
    expect(
      schemaIssues({ ...sample, recruitment: [{ kind: 'TRIAL', challenge: 'DANCE' }] }),
    ).not.toEqual([]);
    expect(schemaIssues({ ...sample, spawn: [] })).not.toEqual([]);
    expect(
      schemaIssues({
        ...sample,
        spawn: [{ zone: 'zone.sample', weight: 1, conditions: ['SNOW'] }],
      }),
    ).not.toEqual([]);
  });

  it('reports dangling zone and offering item refs', () => {
    const registry = new ContentRegistry().addTypes([ChihuahuaType, SampleZone, ItemType]);
    registry.register([
      {
        ...sample,
        spawn: [{ zone: 'zone.nowhere', weight: 1 }],
        recruitment: [{ kind: 'OFFERING', items: [{ item: 'item.nothing', count: 1 }] }],
      },
    ]);
    const issues = registry.validate().filter((i) => i.kind === 'DANGLING_REFERENCE');
    expect(issues.map((i) => i.path.join('.'))).toEqual(
      expect.arrayContaining(['spawn.0.zone', 'recruitment.0.items.0.item']),
    );
  });

  it('flags pending refs that are missing once their type exists', () => {
    const AbilityType = defineContentType('ability', z.object({}));
    const registry = new ContentRegistry()
      .addTypes([ChihuahuaType, SampleZone, AbilityType])
      .register([sample, { id: 'zone.sample' }]);
    expect(danglingPendingRefs(registry)).toEqual(['chihuahua.sample → ability.sample']);
    registry.register([{ id: 'ability.sample' }]);
    expect(danglingPendingRefs(registry)).toEqual([]);
  });
});

describe('checkChihuahuas', () => {
  const row = (id: string, rarity: string, role: string, equipmentSlots = 1) =>
    ({ id, rarity, role, equipmentSlots }) as Parameters<typeof checkChihuahuas>[0][number];

  it('requires every rarity and role to be covered', () => {
    const messages = checkChihuahuas([row('chihuahua.a', 'NORMAL', 'GUARDIAN')]).map(
      (v) => v.message,
    );
    expect(messages).toContain(`NORMAL has 1 type(s); needs at least ${MIN_TYPES_PER_RARITY}`);
    expect(messages).toContain(`LEGENDARY has 0 type(s); needs at least ${MIN_TYPES_PER_RARITY}`);
    expect(messages).toContain(`SCOUT has 0 type(s); needs at least ${MIN_TYPES_PER_ROLE}`);
  });

  it('keeps equipment slots within the rarity range', () => {
    const v = checkChihuahuas([row('chihuahua.a', 'LEGENDARY', 'GUARDIAN', 1)]).filter((x) => x.id);
    expect(v).toEqual([expect.objectContaining({ id: 'chihuahua.a', path: ['equipmentSlots'] })]);
    for (const [, [min, max]] of Object.entries(EQUIPMENT_SLOTS_BY_RARITY)) {
      expect(min).toBeLessThanOrEqual(max);
    }
  });

  it('passes the shipped roster', () => {
    expect(checkChihuahuas(roster)).toEqual([]);
  });
});

describe('docs/design/chihuahuas.md', () => {
  it('is up to date (run `pnpm content:docs`)', () => {
    expect(isChihuahuaDocsCurrent()).toBe(true);
  });

  it('lists every type with its rarity and role', () => {
    const doc = generateChihuahuaDocs(content);
    for (const def of roster) {
      expect(doc).toContain(`### ${resolveText(def.name)}`);
      expect(doc).toContain(def.ability);
    }
    expect(doc).toContain('| **Total** |');
  });
});

describe('coats (#465)', () => {
  const types = loadGameContent().all(ChihuahuaType);

  it('tell every type apart: a tint each, and sizes about the body’s own', () => {
    const tints = types.map((t) => t.coat.tint.toLowerCase());
    expect(new Set(tints).size).toBe(types.length);
    const mean = types.reduce((sum, t) => sum + t.coat.size, 0) / types.length;
    expect(mean).toBeGreaterThan(0.97);
    expect(mean).toBeLessThan(1.03);
  });

  it('refuses a size outside 0.92 to 1.12 and a colour that is not #rrggbb', () => {
    const coat = ChihuahuaType.schema.shape.coat;
    expect(coat.safeParse({ tint: '#a0b0c0', size: 1.12 }).success).toBe(true);
    expect(coat.safeParse({ tint: '#a0b0c0', size: 1.2 }).success).toBe(false);
    expect(coat.safeParse({ tint: '#a0b0c0', size: 0.9 }).success).toBe(false);
    expect(coat.safeParse({ tint: 'red', size: 1 }).success).toBe(false);
  });
});
