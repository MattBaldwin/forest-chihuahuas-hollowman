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
  /** Enough is to hand. */
  ok: boolean;
}

/**
 * - `READY`: it can be made here and now (for a campfire recipe, at the campfire, counting the
 *   camp stash).
 * - `ELSEWHERE`: a campfire recipe with everything to hand there, but the player is not at the
 *   campfire (#362: never shown as ready).
 * - `MISSING`: some input is short; `missing` says what.
 * - `LOCKED`: known, but a requirement the player cannot meet here yet (a camp structure or a
 *   chihuahua in the party); `locked` says which.
 */
export type CraftStatus = 'READY' | 'ELSEWHERE' | 'MISSING' | 'LOCKED';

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
  /** How many known recipes are `READY` (can be made here). */
  ready: number;
  /** How many are `ELSEWHERE` (ready once the player is at the campfire). */
  atCampfire: number;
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

const COUNT_WORDS = ['', 'a', 'two', 'three', 'four', 'five', 'six'];

/** "a recipe", "two recipes", "12 recipes". */
function recipesWord(n: number): string {
  return `${COUNT_WORDS[n] ?? n} recipe${n === 1 ? '' : 's'}`;
}

/** The hint for `n` recipes not known yet that are learnt as `def` is. */
export function hintFor(content: ContentRegistry, def: RecipeDef, n = 1): string {
  const what = recipesWord(n);
  switch (def.unlock.kind) {
    case 'MATERIALS': {
      const names = unlockMaterials(def).map((id) => itemNameOf(content, id));
      const together = names.length > 1 ? ' together' : '';
      return `Carry ${listNames(names)}${together} to discover ${what}.`;
    }
    case 'NOTE':
      return `Find a note somewhere in the forest to discover ${what}.`;
    case 'CHIHUAHUA':
      return `A chihuahua could teach you ${what}.`;
    case 'START':
      return `Everyone knows ${what}.`;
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
  /** Whether the authority says the player stands at the campfire (`CRAFT_PLACE`). */
  atCampfire: boolean,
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
    const station = def.station === 'CAMPFIRE';
    const needs = def.inputs
      .map(({ item, count }) => ({
        itemId: item,
        name: itemNameOf(content, item),
        def: content.get(ItemType, item),
        need: count,
        have: countIn(holdings.pack, item) + (station ? countIn(holdings.stash, item) : 0),
      }))
      .map((n) => ({ ...n, ok: n.have >= n.need }));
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
      atCampfire: station,
      status: locked
        ? 'LOCKED'
        : missing.length
          ? 'MISSING'
          : station && !atCampfire
            ? 'ELSEWHERE'
            : 'READY',
      missing,
      locked,
    });
  }
  const rank: Record<CraftStatus, number> = { READY: 0, ELSEWHERE: 1, MISSING: 2, LOCKED: 3 };
  out.sort((a, b) => rank[a.status] - rank[b.status] || a.name.localeCompare(b.name));
  const hints: RecipeHint[] = [...unknown.values()]
    .map((defs) => ({ ids: defs.map((d) => d.id), text: hintFor(content, defs[0]!, defs.length) }))
    .sort((a, b) => a.text.localeCompare(b.text));
  const count = (status: CraftStatus) => out.filter((r) => r.status === status).length;
  return { known: out, hints, ready: count('READY'), atCampfire: count('ELSEWHERE') };
}

/** The list's heading count: "3 of 3 ready", or "1 ready here, 2 at the campfire". */
export function readyLine(list: CraftList): string {
  if (list.atCampfire > 0) return `${list.ready} ready here, ${list.atCampfire} at the campfire`;
  return `${list.ready} of ${list.known.length} ready`;
}

/** The short status line under a recipe's name. */
export function statusLine(recipe: KnownRecipe): string {
  if (recipe.status === 'LOCKED') return recipe.locked ?? 'Not yet';
  if (recipe.status === 'MISSING') return `Missing ${listNames(recipe.missing)}`;
  if (recipe.status === 'ELSEWHERE') return 'Needs the campfire';
  return 'Ready';
}

/** What Make says: what it will do, or, unlit, why it won't. */
export function makeLabel(recipe: KnownRecipe): string {
  if (recipe.status === 'ELSEWHERE') return 'Needs the campfire';
  if (recipe.status === 'MISSING') return 'Missing materials';
  if (recipe.status === 'LOCKED') return 'Can’t make this yet';
  return `Make ${recipe.name}`;
}

/** The line under Make when nothing was refused. */
export function makeNote(recipe: KnownRecipe): string {
  if (recipe.status === 'ELSEWHERE') return 'Go to the campfire to make this.';
  if (recipe.status === 'MISSING') return statusLine(recipe);
  if (recipe.status === 'LOCKED') return recipe.locked ?? '';
  return 'Moving or getting hurt stops a craft.';
}

/** "Need 4, have 5". */
export function needLine(need: NeedLine): string {
  return `Need ${need.need}, have ${need.have}`;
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
 * "Takes 10 seconds", or what it makes when that isn't just one of the item the recipe is named
 * for: "Makes 2 Bandage · takes 4 seconds".
 */
export function makesLine(recipe: KnownRecipe): string {
  const time = formatSeconds(recipe.seconds);
  const [only, ...more] = recipe.outputs;
  if (only && more.length === 0 && only.count === 1 && only.name === recipe.name) {
    return `Takes ${time}`;
  }
  const made = recipe.outputs.map((o) => (o.count > 1 ? `${o.count} ${o.name}` : o.name));
  return `Makes ${made.join(', ')} · takes ${time}`;
}

const unit = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** "3 seconds", "1 minute 10 seconds". */
export function formatSeconds(seconds: number): string {
  const s = Math.max(1, Math.round(seconds));
  if (s < 60) return unit(s, 'second');
  return `${unit(Math.floor(s / 60), 'minute')}${s % 60 ? ` ${unit(s % 60, 'second')}` : ''}`;
}
