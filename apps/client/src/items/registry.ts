import type { ItemModel } from './model';

/*
 * Every item model, found by file (`models/*.ts`, one default export each), keyed by the item's
 * `asset` ref. Adding an item's model is adding its file: nothing here changes.
 */
const modules = import.meta.glob<ItemModel>('./models/*.ts', { eager: true, import: 'default' });

function collect(): ReadonlyMap<string, ItemModel> {
  const out = new Map<string, ItemModel>();
  for (const [file, model] of Object.entries(modules)) {
    const existing = out.get(model.asset);
    if (existing) throw new Error(`${file}: a second model for ${model.asset}`);
    out.set(model.asset, model);
  }
  return out;
}

/** Item models by asset ref (`models/items/<name>`). */
export const ITEM_MODELS: ReadonlyMap<string, ItemModel> = collect();

/** The file each model came from (`<name>.ts` in `models/`), by asset ref, for input hashing. */
export const ITEM_MODEL_FILES: ReadonlyMap<string, string> = new Map(
  Object.entries(modules).map(([file, model]) => [model.asset, file.replace(/^\.\/models\//, '')]),
);
