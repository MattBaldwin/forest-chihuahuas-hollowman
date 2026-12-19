import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  ContentRegistry,
  ContentValidationError,
  defineContentType,
  formatIssue,
} from '../src/registry';
import { ItemType, RecipeType, stick, torch, torchRecipe } from './fixtures/types';

function registry() {
  return new ContentRegistry().addTypes([ItemType, RecipeType]);
}

function issuesOf(fn: () => unknown) {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(ContentValidationError);
    return (error as ContentValidationError).issues;
  }
  throw new Error('expected a ContentValidationError');
}

describe('defineContentType', () => {
  it('adds a namespaced id field', () => {
    expect(ItemType.schema.safeParse(stick).success).toBe(true);
    expect(ItemType.schema.safeParse({ ...stick, id: 'recipe.stick' }).success).toBe(false);
    expect(ItemType.schema.safeParse({ ...stick, id: 'item.Stick' }).success).toBe(false);
  });

  it('rejects bad type names and schemas that declare id', () => {
    expect(() => defineContentType('Item', z.object({}))).toThrow();
    expect(() => defineContentType('item.x', z.object({}))).toThrow();
    expect(() => defineContentType('item', z.object({ id: z.string() }))).toThrow(/id/);
  });

  it('define() is an identity helper', () => {
    expect(ItemType.define(stick)).toBe(stick);
  });
});

describe('ContentRegistry', () => {
  it('registers, gets and lists definitions by type in ID order', () => {
    const r = registry().register([torchRecipe, torch, stick]).assertValid();
    expect(r.size).toBe(3);
    expect(r.has('item.stick')).toBe(true);
    expect(r.get('item.stick')).toEqual(stick);
    expect(r.get(ItemType, 'item.torch')?.rarity).toBe('UNCOMMON');
    expect(r.get(ItemType, 'recipe.torch')).toBeUndefined();
    expect(r.require(RecipeType, 'recipe.torch').inputs[0]?.count).toBe(2);
    expect(() => r.require(ItemType, 'item.nope')).toThrow(/item.nope/);
    expect(r.all(ItemType).map((d) => d.id)).toEqual(['item.stick', 'item.torch']);
    expect(r.all('recipe')).toHaveLength(1);
    expect(r.typeNames()).toEqual(['item', 'recipe']);
  });

  it('detects duplicate IDs', () => {
    const r = registry().register([stick]);
    const issues = issuesOf(() => r.register([{ ...stick, name: 'Other stick' }]));
    expect(issues).toEqual([expect.objectContaining({ kind: 'DUPLICATE_ID', id: 'item.stick' })]);
    expect(r.get('item.stick')).toEqual(stick);
  });

  it('detects duplicate content types', () => {
    const issues = issuesOf(() => registry().addTypes([ItemType]));
    expect(issues[0]?.kind).toBe('DUPLICATE_TYPE');
  });

  it('detects dangling references with the path to the field', () => {
    const r = registry().register([
      stick,
      {
        ...torchRecipe,
        inputs: [
          { item: 'item.stick', count: 1 },
          { item: 'item.rope', count: 1 },
        ],
      },
    ]);
    const issues = r.validate();
    expect(issues).toEqual([
      expect.objectContaining({ kind: 'DANGLING_REFERENCE', path: ['output'] }),
      expect.objectContaining({
        kind: 'DANGLING_REFERENCE',
        id: 'recipe.torch',
        path: ['inputs', 1, 'item'],
      }),
    ]);
    expect(() => r.assertValid()).toThrow(ContentValidationError);
  });

  it('rejects references to the wrong type or malformed IDs at register time', () => {
    const issues = issuesOf(() =>
      registry().register([
        { ...torchRecipe, output: 'recipe.torch' },
        { ...torchRecipe, id: 'recipe.bad', output: 'Torch!' },
      ]),
    );
    expect(issues.map((i) => [i.id, i.kind, i.path])).toEqual([
      ['recipe.torch', 'SCHEMA', ['output']],
      ['recipe.bad', 'SCHEMA', ['output']],
    ]);
  });

  it('reports every schema failure in a batch and keeps the valid definitions', () => {
    const r = registry();
    const issues = issuesOf(() =>
      r.register([
        stick,
        { id: 'item.bad-rarity', name: 'X', rarity: 'MYTHIC' },
        { id: 'item.bad-model', name: '', rarity: 'RARE', model: 'Models\\x.glb' },
        { id: 'chihuahua.mohawk' },
        { name: 'no id' },
        null,
      ]),
    );
    expect(issues.map((i) => i.kind)).toEqual([
      'SCHEMA',
      'SCHEMA',
      'SCHEMA',
      'UNKNOWN_TYPE',
      'MISSING_ID',
      'MISSING_ID',
    ]);
    expect(issues[1]?.path).toEqual(['name']);
    expect(r.has('item.stick')).toBe(true);
    expect(r.has('item.bad-rarity')).toBe(false);
  });

  it('formats issues for humans', () => {
    expect(formatIssue({ kind: 'SCHEMA', id: 'item.x', path: ['inputs', 0], message: 'Bad' })).toBe(
      '[SCHEMA] item.x at inputs.0: Bad',
    );
    expect(formatIssue({ kind: 'MISSING_ID', path: [], message: 'No id' })).toBe(
      '[MISSING_ID] (no id): No id',
    );
  });
});
