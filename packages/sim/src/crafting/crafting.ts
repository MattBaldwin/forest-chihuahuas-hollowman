import { RecipeType, unlockMaterials, type ContentRegistry, type RecipeDef } from '@fch/content';
import type { InteractionRefusal, InteractionTarget, ItemCount, SimEvent } from '@fch/protocol';
import type { Components } from '../components';
import type { EventBus } from '../events';
import type { InteractionProvider, TargetPlace } from '../interaction/interaction';
import type { IntentHandlers, IntentOutcome } from '../intents';
import type { InventoryActions } from '../inventory/actions';

/** Crafting's tunables (#307). */
export interface CraftingConfig {
  /** Where the campfire burns (the camp's centre), and its reach radius, metres. */
  campfire: { x: number; z: number; radius: number };
  /** How far from the camp's centre still counts as in camp (the stash counts there), metres. */
  campRadius: number;
  /** How often (ticks) each player's pack is checked for recipes it teaches. */
  discoveryEveryTicks: number;
  /** The most crafts one `CRAFT` intent queues. */
  maxRepeat: number;
}

export const DEFAULT_CRAFTING: CraftingConfig = {
  campfire: { x: 0, z: 0, radius: 0.9 },
  campRadius: 14,
  discoveryEveryTicks: 5,
  maxRepeat: 20,
};

/** What a craft can draw on besides the pack (the camp stash, at the campfire). */
export interface CraftingStash {
  count(itemId: string): number;
  /** Take exactly `count`, or nothing. */
  take(itemId: string, count: number): boolean;
}

export interface CraftingDeps {
  readonly c: Components;
  readonly events: EventBus;
  readonly tick: () => number;
  readonly content: ContentRegistry;
  readonly config: CraftingConfig;
  /** Whether this game has crafting (its session preset, `SimOptions.craftingOn`). */
  readonly on: boolean;
  readonly inventory: InventoryActions;
  readonly stash: CraftingStash;
  /** Start a channel through the interaction runtime (its reach, facing and interruptions). */
  readonly begin: (eid: number, target: InteractionTarget) => IntentOutcome;
  /** `eid`'s channel's target, if any. */
  readonly channelTarget: (eid: number) => InteractionTarget | undefined;
  /** The items `eid` has equipped (they count as held for discovery). */
  readonly equipped: (eid: number) => readonly string[];
  /** Whether `eid` is close enough to begin a channel at `at` (the interaction runtime's rule). */
  readonly inReach: (eid: number, at: TargetPlace) => boolean;
}

export interface Crafting {
  readonly provider: InteractionProvider;
  readonly intents: IntentHandlers;
  /** Recipe ids `eid`'s player knows, sorted. */
  known(eid: number): string[];
  /** A `RECIPES_KNOWN` sync for `eid`'s player (join, reconnect, reload), not emitted. */
  sync(eid: number): SimEvent | undefined;
  /** The end of a tick: learn for the players whose pack or hands changed in it (#307). */
  endTick(): void;
}

interface Job {
  eid: number;
  recipeId: string;
  /** Crafts still to make, this one included. */
  remaining: number;
  /** Finished one and waiting to start the next on the next tick. */
  restart: boolean;
}

/** Where an input comes from: so many from the pack, the rest from the stash. */
interface Plan {
  fromPack: ItemCount[];
  fromStash: ItemCount[];
}

/**
 * Crafting (#307). A `CRAFT` intent makes a job and starts it on the generic interaction channel,
 * so moving, being hurt, fighting, disconnecting or leaving interrupts it as any channel. Nothing
 * is used until the channel completes; then the inputs are taken all at once (pack first, then,
 * for a campfire recipe made in camp, the stash) and the outputs go into the pack, any that do not
 * fit dropping at the crafter's feet. A repeat starts the next craft on the following tick.
 *
 * What a player knows: `START` recipes from the beginning; `MATERIALS` ones once they have held
 * every item that teaches them; `NOTE` ones once they have held the note. Knowledge belongs to the
 * player (it survives a reconnect). Rules come only from the recipes' data.
 */
export function createCrafting(deps: CraftingDeps): Crafting {
  const { c, events, content, config, inventory, stash } = deps;
  const recipes: readonly RecipeDef[] = deps.on
    ? [...content.all(RecipeType)].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    : [];
  const byId = new Map<string, RecipeDef>(recipes.map((r) => [r.id, r]));
  const jobs = new Map<number, Job>();
  let nextJob = 1;
  /** Per player: the recipes they know, and every item they have held. */
  const knownBy = new Map<string, Set<string>>();
  const heldBy = new Map<string, Set<string>>();
  /** Players whose pack or hands changed since the last look (learnt from at the tick's end). */
  const changed = new Set<number>();
  if (recipes.length > 0) {
    const mark = (e: { entityId: number }) => {
      if (c.Player.playerId[e.entityId] !== undefined) changed.add(e.entityId);
    };
    events.on('INVENTORY_CHANGED', mark);
    events.on('EQUIPMENT_CHANGED', mark);
  }

  const playerKey = (eid: number): string => c.Player.playerId[eid] ?? `entity:${eid}`;
  const audience = (eid: number) => {
    const owner = c.Player.playerId[eid];
    return owner === undefined ? {} : { audience: owner };
  };

  function knowledge(eid: number): Set<string> {
    const key = playerKey(eid);
    let set = knownBy.get(key);
    if (!set) {
      set = new Set<string>(recipes.filter((r) => r.unlock.kind === 'START').map((r) => r.id));
      knownBy.set(key, set);
    }
    return set;
  }

  const sortedKnown = (eid: number): string[] => [...knowledge(eid)].sort();

  /** The campfire as a crafting place: stood at, facing any way. */
  const campfirePlace: TargetPlace = { ...config.campfire, y: 0, anyFacing: true };
  /** Per player: whether they were last told they stand at the campfire. */
  const placeSent = new Map<string, boolean>();

  /** Tell each player when where they stand changes whether campfire recipes can be made. */
  function reportPlaces(): void {
    for (let eid = 0; eid < c.Player.playerId.length; eid++) {
      if (c.Player.playerId[eid] === undefined || c.Player.connected[eid] !== true) continue;
      const at = deps.inReach(eid, campfirePlace);
      const key = playerKey(eid);
      if (placeSent.get(key) === at) continue;
      placeSent.set(key, at);
      events.emit({
        type: 'CRAFT_PLACE',
        tick: deps.tick(),
        ...audience(eid),
        entityId: eid,
        atCampfire: at,
      });
    }
  }

  const inCamp = (eid: number): boolean =>
    Math.hypot(
      (c.Transform.x[eid] ?? Infinity) - config.campfire.x,
      (c.Transform.z[eid] ?? Infinity) - config.campfire.z,
    ) <= config.campRadius;

  /** How the inputs of `recipe` would be met for `eid` now, or null if they can't be. */
  function plan(eid: number, recipe: RecipeDef): Plan | null {
    const pack = inventory.get(eid);
    if (!pack) return null;
    const useStash = recipe.station === 'CAMPFIRE' && inCamp(eid);
    const out: Plan = { fromPack: [], fromStash: [] };
    for (const { item, count } of recipe.inputs) {
      const have = pack.slots.reduce((n, s) => (s?.itemId === item ? n + s.count : n), 0);
      const fromPack = Math.min(have, count);
      const rest = count - fromPack;
      if (rest > 0 && (!useStash || stash.count(item) < rest)) return null;
      if (fromPack > 0) out.fromPack.push({ itemId: item, count: fromPack });
      if (rest > 0) out.fromStash.push({ itemId: item, count: rest });
    }
    return out;
  }

  /** Why `eid` can't make `recipe` beyond its materials, or null. */
  function requirement(recipe: RecipeDef): InteractionRefusal | null {
    // No structures (#51–#59) or party (#73) exist yet: any such requirement is unmet.
    if (recipe.requiresStructure !== undefined) return 'NEEDS_STATION';
    if (recipe.requiresChihuahua !== undefined) return 'NEEDS_STATION';
    return null;
  }

  const recipeOf = (id: number): { job: Job; recipe: RecipeDef } | null => {
    const job = jobs.get(id);
    const recipe = job && byId.get(job.recipeId);
    return job && recipe ? { job, recipe } : null;
  };

  const provider: InteractionProvider = {
    kind: 'CRAFT',
    locate(id): TargetPlace | null {
      const found = recipeOf(id);
      if (!found) return null;
      if (found.recipe.station === 'CAMPFIRE') return campfirePlace;
      // Made in the hands: it stands where the crafter does.
      const eid = found.job.eid;
      return {
        x: c.Transform.x[eid] ?? 0,
        y: c.Transform.y[eid] ?? 0,
        z: c.Transform.z[eid] ?? 0,
        radius: 0,
      };
    },
    begin(eid, id) {
      const found = recipeOf(id);
      if (!found || found.job.eid !== eid) return { ok: false, reason: 'NO_TARGET' };
      const needs = requirement(found.recipe);
      if (needs) return { ok: false, reason: needs };
      if (!plan(eid, found.recipe)) return { ok: false, reason: 'MISSING_MATERIALS' };
      return { ok: true, seconds: found.recipe.seconds };
    },
    blocked(id) {
      const found = recipeOf(id);
      if (!found) return 'NO_TARGET';
      return plan(found.job.eid, found.recipe) ? null : 'MISSING_MATERIALS';
    },
    complete(eid, id) {
      const found = recipeOf(id);
      if (!found) return;
      const { job, recipe } = found;
      const p = plan(eid, recipe);
      // `blocked` ran this tick, so the plan holds; never take part of it.
      if (!p) {
        jobs.delete(id);
        return;
      }
      if (!inventory.take(eid, p.fromPack, 'CRAFTED')) {
        jobs.delete(id);
        return;
      }
      for (const { itemId, count } of p.fromStash) {
        if (!stash.take(itemId, count)) throw new Error(`craft: the stash lost ${itemId} mid-take`);
      }
      const made = recipe.outputs.map((o) => ({ itemId: o.item, count: o.count }));
      const { added, dropped } = inventory.grant(eid, made);
      events.emit({
        type: 'CRAFTED',
        tick: deps.tick(),
        ...audience(eid),
        entityId: eid,
        recipeId: recipe.id,
        made: added,
        dropped,
        used: [...p.fromPack, ...p.fromStash],
      });
      if (job.remaining > 1) {
        job.remaining -= 1;
        job.restart = true;
      } else {
        jobs.delete(id);
      }
    },
    update(tick) {
      // The next of a repeat, then forget jobs whose channel ended (interrupted, cancelled, left).
      for (const [id, job] of [...jobs].sort((a, b) => a[0] - b[0])) {
        if (job.restart) {
          job.restart = false;
          if (!deps.begin(job.eid, { kind: 'CRAFT', id }).ok) jobs.delete(id);
          continue;
        }
        const t = deps.channelTarget(job.eid);
        if (!t || t.kind !== 'CRAFT' || t.id !== id) jobs.delete(id);
      }
      if (recipes.length > 0 && tick % config.discoveryEveryTicks === 0) discover();
      if (recipes.some((r) => r.station === 'CAMPFIRE')) reportPlaces();
    },
  };

  /** Learn what every connected player's pack teaches them (the regular look). */
  function discover(): void {
    changed.clear();
    const players = c.Player.playerId
      .map((id, eid) => (id === undefined ? -1 : eid))
      .filter((eid) => eid >= 0 && c.Player.connected[eid] === true);
    for (const eid of players) learn(eid);
  }

  /**
   * Learn for the players whose pack or hands changed since the last look, at the end of the tick
   * it happened (#307): a player who picks something up and opens the pack at once (which pauses a
   * single-player game) finds the recipe there. Nothing a player could not learn on the regular
   * look is learnt here, only sooner; a tick with no change looks at no one.
   */
  function learnChanged(): void {
    if (changed.size === 0) return;
    const eids = [...changed].sort((a, b) => a - b);
    changed.clear();
    for (const eid of eids) if (c.Player.connected[eid] === true) learn(eid);
  }

  /** Learn what `eid`'s pack and hands teach them, and tell them what they learnt. */
  function learn(eid: number): void {
    const pack = inventory.get(eid);
    if (!pack) return;
    const key = playerKey(eid);
    let held = heldBy.get(key);
    if (!held) heldBy.set(key, (held = new Set()));
    for (const s of pack.slots) if (s) held.add(s.itemId);
    for (const item of deps.equipped(eid)) held.add(item);
    const known = knowledge(eid);
    const learned: string[] = [];
    for (const r of recipes) {
      if (known.has(r.id)) continue;
      const teach =
        r.unlock.kind === 'MATERIALS'
          ? unlockMaterials(r).every((i) => held.has(i))
          : r.unlock.kind === 'NOTE'
            ? held.has(r.unlock.note)
            : false;
      if (teach) {
        known.add(r.id);
        learned.push(r.id);
      }
    }
    if (learned.length > 0) {
      events.emit({
        type: 'RECIPES_KNOWN',
        tick: deps.tick(),
        ...audience(eid),
        entityId: eid,
        recipeIds: sortedKnown(eid),
        learned,
      });
    }
  }

  const isCount = (v: unknown): v is number =>
    Number.isSafeInteger(v) && (v as number) >= 1 && (v as number) <= config.maxRepeat;

  const intents: IntentHandlers = {
    CRAFT: (eid, intent) => {
      if (!deps.on) return { ok: false, reason: 'CRAFTING_OFF' };
      if (typeof intent.recipeId !== 'string' || !isCount(intent.count)) {
        return { ok: false, reason: 'INVALID_INTENT' };
      }
      const recipe = byId.get(intent.recipeId);
      if (!recipe || !knowledge(eid).has(recipe.id)) return { ok: false, reason: 'UNKNOWN_RECIPE' };
      const id = nextJob++;
      jobs.set(id, { eid, recipeId: recipe.id, remaining: intent.count, restart: false });
      const outcome = deps.begin(eid, { kind: 'CRAFT', id });
      if (!outcome.ok) jobs.delete(id);
      return outcome;
    },
  };

  return {
    provider,
    intents,
    known: sortedKnown,
    endTick: learnChanged,
    sync(eid) {
      if (!deps.on || c.Player.playerId[eid] === undefined) return undefined;
      // Where they stand is told again on the next tick (a reconnect or reload forgot it).
      placeSent.delete(playerKey(eid));
      return {
        type: 'RECIPES_KNOWN',
        tick: deps.tick(),
        ...audience(eid),
        entityId: eid,
        recipeIds: sortedKnown(eid),
        learned: [],
        full: true,
      };
    },
  };
}
