/**
 * Interactions (#34): a player looks at something, presses the interact key (or taps the prompt)
 * and channels for a while; the authority decides when it starts, whether it is interrupted and
 * what happens at the end. One generic channel serves every kind of target: resource nodes now,
 * and later containers, revives, structures and recruitment. A new kind of target is a new
 * `INTERACTION_TARGET_KINDS` value and a sim-side provider, never a new system.
 *
 * Clients only send `BEGIN_INTERACTION` / `CANCEL_INTERACTION` and draw the prompt and progress
 * from the events below; they never decide an outcome (bible Non-Negotiable #3).
 *
 * Extending: add kinds, outcomes, reasons and fields; never rename or remove one in parallel mode.
 */
import type { EntityId } from './snapshot';

/**
 * What an interaction targets. `RESOURCE_NODE` ids are indexes into the generated world's
 * `resourceNodes` (every client builds the same world from the seed, so ids agree);
 * `WORLD_ITEM` ids are entity ids of items lying in the world. `STASH` ids are the camp stash's
 * entity id (#38). `CONTAINER` ids are indexes into the world's containers (#37, see `loot.ts`).
 * `CHIHUAHUA` ids are wild chihuahuas' entity ids (#64).
 */
export const INTERACTION_TARGET_KINDS = [
  'RESOURCE_NODE',
  'WORLD_ITEM',
  'STASH',
  /** A downed teammate (#42): the channel revives them. `id` is their entity. */
  'DOWNED_PLAYER',
  /** A pack left where a player bled out (#42): the channel takes it. `id` is its entity. */
  'PACK',
  'CONTAINER',
  /**
   * A craft in progress (#307): `id` is the craft job the sim made for it, standing where it is
   * made (the crafter, or the campfire for a campfire recipe).
   */
  'CRAFT',
  /** A wild chihuahua's entity id: an offering's channel (#64, started by the `RECRUIT` intent). */
  'CHIHUAHUA',
  /** A hiding place in a building (#485): `id` is the building's id × 256 + the place's index. */
  'HIDING_SPOT',
  /** A building's task socket (#485): set an item in it, or hold it. `id` is the building's id. */
  'TASK_SOCKET',
  /** A building's chest (#485): it opens once the task is done. `id` is the building's id. */
  'BUILDING_CHEST',
] as const;
export type InteractionTargetKind = (typeof INTERACTION_TARGET_KINDS)[number];

export interface InteractionTarget {
  kind: InteractionTargetKind;
  id: number;
}

/**
 * How close and how squarely a player must face a target to start an interaction (the sim's
 * defaults; clients use them to decide when to show the prompt). Reach is horizontal, metres,
 * measured from the target's edge; the facing cone's half-angle is in radians; within the free
 * distance (centre to centre) the target counts as faced whatever the look.
 */
export const INTERACTION_REACH = 1.6;
export const INTERACTION_FACING_HALF_ANGLE = (70 * Math.PI) / 180;
export const INTERACTION_FACING_FREE_DISTANCE = 1.0;

/** How a channel ended (in `INTERACTION_ENDED`). */
export const INTERACTION_OUTCOMES = [
  /** The channel ran its full time and the interaction happened. */
  'COMPLETED',
  /** The player asked to stop (`CANCEL_INTERACTION`, or began another). */
  'CANCELLED',
  /** Something stopped it: see `reason`. */
  'INTERRUPTED',
] as const;
export type InteractionOutcome = (typeof INTERACTION_OUTCOMES)[number];

/**
 * Why an interaction was refused (`INTENT_RESULT.reason`) or interrupted
 * (`INTERACTION_ENDED.reason`).
 */
export const INTERACTION_REFUSALS = [
  /** The payload is malformed. */
  'INVALID_INTENT',
  /** No such target (or it no longer exists). */
  'NO_TARGET',
  /** Too far away. */
  'OUT_OF_RANGE',
  /** Not looking at it. */
  'NOT_FACING',
  /** Already channelling another interaction. */
  'BUSY',
  /** The player is attacking, blocking, dodging, staggered or defeated. */
  'OCCUPIED',
  /** A resource node with nothing left until it grows back. */
  'DEPLETED',
  /** The target needs a tool in the main hand (`INTERACTION_ENDED` never uses this). */
  'TOOL_REQUIRED',
  /** Interrupted: the player moved. */
  'MOVED',
  /** Interrupted: the player was hurt. */
  'DAMAGED',
  /** Interrupted: the player disconnected. */
  'DISCONNECTED',
  /** The player is not in the game (or disconnected). */
  'NOT_IN_GAME',
  /** Nothing of it fits in the inventory (picking up an item). */
  'INVENTORY_FULL',
  /** Someone else's pack, before the dawn that lets teammates take it (#42). */
  'NOT_YOURS',
  /** Someone else is already on it (a container being searched, #37). */
  'IN_USE',
  /** Crafting (#307): no such recipe, or the player hasn't learned it. */
  'UNKNOWN_RECIPE',
  /** Crafting: the pack (and the camp stash, at the campfire) lacks an input. */
  'MISSING_MATERIALS',
  /** Crafting: the recipe is made at a station (the campfire) the player isn't at. */
  'NEEDS_STATION',
  /** Crafting is off in this game (its session preset). */
  'CRAFTING_OFF',
  /** A building's stalker sees the player: no hiding under its eyes (#485). */
  'SEEN',
  /** A building's chest before its task is done, or opened already this day (#485). */
  'LOCKED',
  /** A task socket wants nothing the player carries (#485). */
  'NOTHING_TO_PLACE',
] as const;
export type InteractionRefusal = (typeof INTERACTION_REFUSALS)[number];

/** A count of one item (yields, overflow). */
export interface ItemCount {
  itemId: string;
  count: number;
}

declare module './intent' {
  interface IntentPayloads {
    /**
     * Start channelling an interaction with `target`. Refused unless the player is close enough,
     * facing it, free to act and the target allows it; answered `ok` once the channel starts.
     */
    BEGIN_INTERACTION: { target: InteractionTarget };
    /** Stop the current channel, if any (always `ok`). */
    CANCEL_INTERACTION: Record<never, never>;
  }
}

declare module './messages' {
  interface SimEventPayloads {
    /** `entityId` began channelling an interaction that completes after `durationMs`. */
    INTERACTION_STARTED: { entityId: EntityId; target: InteractionTarget; durationMs: number };
    /** `entityId`'s channel ended; `reason` says why when `outcome` is `INTERRUPTED`. */
    INTERACTION_ENDED: {
      entityId: EntityId;
      target: InteractionTarget;
      outcome: InteractionOutcome;
      reason?: InteractionRefusal;
    };
    /**
     * Resource nodes ran out (`depleted`) or grew back (`respawned`), by node id. With `full`,
     * `depleted` is every node that is currently depleted and replaces what the client had (sent
     * to a client on join, reconnect or reload); `respawned` is then empty.
     */
    RESOURCE_NODES_CHANGED: { depleted: number[]; respawned: number[]; full?: boolean };
    /**
     * `entityId` gathered from resource node `nodeId`. `items` went into the inventory;
     * `dropped` did not fit and lies on the ground. Private: `audience` is the gathering player.
     */
    RESOURCES_GATHERED: {
      entityId: EntityId;
      nodeId: number;
      items: ItemCount[];
      dropped: ItemCount[];
    };
    /** `entityId` picked up `count` of world item `worldItemId` (gone if `count` was all of it). */
    ITEM_PICKED_UP: { entityId: EntityId; worldItemId: EntityId; itemId: string; count: number };
  }
}

/** Whether `value` is a well-formed interaction target (untrusted payloads). */
export function isInteractionTarget(value: unknown): value is InteractionTarget {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.kind === 'string' &&
    (INTERACTION_TARGET_KINDS as readonly string[]).includes(v.kind) &&
    Number.isSafeInteger(v.id) &&
    (v.id as number) >= 0
  );
}

/** Two targets are the same thing. */
export function sameTarget(a: InteractionTarget, b: InteractionTarget): boolean {
  return a.kind === b.kind && a.id === b.id;
}
