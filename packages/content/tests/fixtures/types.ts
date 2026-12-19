import { z } from 'zod';
import { defineContentType } from '../../src/registry';
import { AssetRef, LocalizableText, Rarity } from '../../src/schema/primitives';
import { ref } from '../../src/schema/refs';

export const ItemType = defineContentType(
  'item',
  z.object({
    name: LocalizableText,
    rarity: Rarity,
    model: AssetRef.optional(),
  }),
);

export const RecipeType = defineContentType(
  'recipe',
  z.object({
    output: ref('item'),
    inputs: z.array(z.object({ item: ref('item'), count: z.number().int().positive() })).min(1),
  }),
);

export const stick = ItemType.define({ id: 'item.stick', name: 'Stick', rarity: 'NORMAL' });
export const torch = ItemType.define({
  id: 'item.torch',
  name: { en: 'Torch', de: 'Fackel' },
  rarity: 'UNCOMMON',
  model: 'models/torch',
});
export const torchRecipe = RecipeType.define({
  id: 'recipe.torch',
  output: 'item.torch',
  inputs: [{ item: 'item.stick', count: 2 }],
});
