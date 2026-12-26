/**
 * What the crafting screen shows (#307), worked out from content and the authority's state: the
 * recipes the player knows with what each needs against what they hold, and the ones they don't
 * know yet as hints. Nothing here decides an outcome: the sim checks every craft again (bible
 * Non-Negotiable #3). Generic over recipe content; no recipe or item is special-cased.
 */
import {
  ChihuahuaType,
  ItemType,
  RecipeType,
  resolveText,
  unlockMaterials,
  type ContentRegistry,
  type ItemDef,
  type RecipeDef,
} from '@fch/content';
import type { ItemStackState } from '@fch/protocol';

/** One line of a recipe's inputs, against what the player holds. */
export interface NeedLine {
  itemId: string;
  name: string;
  def: ItemDef | undefined;
  need: number;
  have: number;
}

/**
 * - `READY`: everything is to hand (for a campfire recipe, counting the camp stash).
 * - `MISSING`: some input is short; `missing` says what.
 * - `LOCKED`: known, but a requirement the player cannot meet here yet (a camp structure or a
 *   chihuahua in the party); `locked` says which.
 */
export type CraftStatus = 'READY' | 'MISSING' | 'LOCKED';

export interface KnownRecipe {
  id: string;
  name: string;
  /** The first output, whose look and description stand for the recipe. */
  output: { itemId: string; def: ItemDef | undefined; count: number };
  outputs: readonly { itemId: string; name: string; count: number }[];
  needs: readonly NeedLine[];
  seconds: number;
  /** Made at the campfire (inputs may come from the camp stash too). */
  atCampfire: boolean;
  status: CraftStatus;
  /** "2 Fiber" and the like, for `MISSING`. */
  missing: readonly string[];
  /** Why it can't be made yet, for `LOCKED`. */
  locked: string | null;
}

/**
 * Recipes the player doesn't know, learnt the same way: only a hint at how to learn them, never a
 * name or an output. `ids` lists them (one line for several, "2 things made from…").
 */
export interface RecipeHint {
  ids: readonly string[];
  text: string;
}

export interface CraftList {
  known: readonly KnownRecipe[];
  hints: readonly RecipeHint[];
  /** How many known recipes are `READY`. */
  ready: number;
}

/** What the player holds: their pack, and the camp stash (counted for campfire recipes). */
export interface Holdings {
  pack: readonly (ItemStackState | null)[];
  stash: readonly (ItemStackState | null)[];
}

function countIn(slots: readonly (ItemStackState | null)[], itemId: string): number {
  return slots.reduce((n, s) => (s?.itemId === itemId ? n + s.count : n), 0);
}

function itemNameOf(content: ContentRegistry, itemId: string): string {
  const def = content.get(ItemType, itemId);
  return def ? resolveText(def.name) : itemId;
}

/** "Cloth and Fiber", "Bone, Cloth and Fiber". */
export function listNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

function lockReason(content: ContentRegistry, def: RecipeDef): string | null {
  if (def.requiresStructure !== undefined) return 'Needs something built at camp first';
  const pup = def.requiresChihuahua;
  if (pup) {
    const type = pup.chihuahua ? content.get(ChihuahuaType, pup.chihuahua) : undefined;
    if (type) return `Needs ${resolveText(type.name)} in your party`;
    return `Needs a ${(pup.role ?? '').toLowerCase()} chihuahua in your party`;
  }
  return null;
}

/** How a recipe not known yet is learnt, as a key: recipes with the same key share one hint. */
function hintKey(def: RecipeDef): string {
  if (def.unlock.kind === 'MATERIALS') return `M:${[...unlockMaterials(def)].sort().join(',')}`;
  if (def.unlock.kind === 'NOTE') return `N:${def.unlock.note}`;
  return def.unlock.kind;
}

const COUNT_WORDS = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six'];

/** The hint for `n` recipes not known yet that are learnt as `def` is. */
export function hintFor(content: ContentRegistry, def: RecipeDef, n = 1): string {
  const many = n > 1;
  const things = many ? `${COUNT_WORDS[n] ?? n} things` : 'Something';
  switch (def.unlock.kind) {
    case 'MATERIALS': {
      const names = unlockMaterials(def).map((id) => itemNameOf(content, id));
      return `${things} made from ${listNames(names)}. Hold them all to work ${many ? 'them' : 'it'} out.`;
    }
    case 'NOTE':
      return `${things} written on a note somewhere in the forest.`;
    case 'CHIHUAHUA':
      return `${things} a chihuahua could show you.`;
    case 'START':
      return many ? `${things} everyone knows.` : 'Something everyone knows.';
  }
}

/**
 * The crafting list: known recipes (ready first, then missing, then locked; by name within each)
 * and hints for the rest. Recipes a chihuahua teaches are hinted only once a chihuahua exists
 * that teaches them, so nothing promises an unlock the game doesn't have.
 */
export function craftList(
  content: ContentRegistry,
  known: ReadonlySet<string>,
  holdings: Holdings,
): CraftList {
  const recipes = content.all(RecipeType);
  const out: KnownRecipe[] = [];
  const unknown = new Map<string, RecipeDef[]>();
  const taught = new Set(content.all(ChihuahuaType).flatMap((c) => c.craftingUnlocks));
  for (const def of recipes) {
    if (!known.has(def.id)) {
      if (def.unlock.kind === 'CHIHUAHUA' && !taught.has(def.id)) continue;
      const key = hintKey(def);
      unknown.set(key, [...(unknown.get(key) ?? []), def]);
      continue;
    }
    const atCampfire = def.station === 'CAMPFIRE';
    const needs = def.inputs.map(({ item, count }) => ({
      itemId: item,
      name: itemNameOf(content, item),
      def: content.get(ItemType, item),
      need: count,
      have: countIn(holdings.pack, item) + (atCampfire ? countIn(holdings.stash, item) : 0),
    }));
    const missing = needs.filter((n) => n.have < n.need).map((n) => `${n.need - n.have} ${n.name}`);
    const locked = lockReason(content, def);
    const first = def.outputs[0]!;
    const name = def.name ? resolveText(def.name) : itemNameOf(content, first.item);
    out.push({
      id: def.id,
      name,
      output: { itemId: first.item, def: content.get(ItemType, first.item), count: first.count },
      outputs: def.outputs.map((o) => ({
        itemId: o.item,
        name: itemNameOf(content, o.item),
        count: o.count,
      })),
      needs,
      seconds: def.seconds,
      atCampfire,
      status: locked ? 'LOCKED' : missing.length ? 'MISSING' : 'READY',
      missing,
      locked,
    });
  }
  const rank: Record<CraftStatus, number> = { READY: 0, MISSING: 1, LOCKED: 2 };
  out.sort((a, b) => rank[a.status] - rank[b.status] || a.name.localeCompare(b.name));
  const hints: RecipeHint[] = [...unknown.values()]
    .map((defs) => ({ ids: defs.map((d) => d.id), text: hintFor(content, defs[0]!, defs.length) }))
    .sort((a, b) => a.text.localeCompare(b.text));
  return { known: out, hints, ready: out.filter((r) => r.status === 'READY').length };
}

/** The short status line under a recipe's name. */
export function statusLine(recipe: KnownRecipe): string {
  if (recipe.status === 'LOCKED') return recipe.locked ?? 'Not yet';
  if (recipe.status === 'MISSING') return `Missing ${listNames(recipe.missing)}`;
  return recipe.atCampfire ? 'Ready to make at the campfire' : 'Ready';
}

/** A player-facing line for a refused craft. */
export function craftRefusalText(reason: string | undefined): string {
  switch (reason) {
    case 'MISSING_MATERIALS':
      return 'You’re missing something for this';
    // The craft's channel stands at its station (the campfire): out of reach means not there.
    case 'NEEDS_STATION':
    case 'OUT_OF_RANGE':
    case 'NOT_FACING':
      return 'Make this at the campfire';
    case 'UNKNOWN_RECIPE':
      return 'You don’t know how to make this yet';
    case 'CRAFTING_OFF':
      return 'Crafting is off in this game';
    case 'OCCUPIED':
      return 'Not while fighting';
    case 'INVENTORY_FULL':
      return 'Your pack is full';
    default:
      return 'Can’t make that now';
  }
}

/**
 * "10 s", or what it makes when that isn't just one of the item the recipe is named for:
 * "Makes 2 Bandage · 4 s".
 */
export function makesLine(recipe: KnownRecipe): string {
  const time = formatSeconds(recipe.seconds);
  const [only, ...more] = recipe.outputs;
  if (only && more.length === 0 && only.count === 1 && only.name === recipe.name) return time;
  const made = recipe.outputs.map((o) => (o.count > 1 ? `${o.count} ${o.name}` : o.name));
  return `Makes ${made.join(', ')} · ${time}`;
}

/** "3 s", "1 min 10 s". */
export function formatSeconds(seconds: number): string {
  const s = Math.round(seconds);
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ''}`;
}
