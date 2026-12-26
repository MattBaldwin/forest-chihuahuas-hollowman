/**
 * Crafting (#307): the events that tell a player which recipes they know and what a craft made.
 * Crafting itself runs on the interaction channel (`BEGIN_INTERACTION` is not used: the `CRAFT`
 * intent starts a channel whose target is the craft job), so its progress and interruptions are
 * the usual `INTERACTION_STARTED` / `INTERACTION_ENDED` events. Clients never decide what a craft
 * makes or uses (bible Non-Negotiable #3).
 *
 * Extending: add fields and events; never rename or remove one in parallel mode.
 */
import type { ItemCount } from './interaction';
import type { EntityId } from './snapshot';

declare module './messages' {
  interface SimEventPayloads {
    /**
     * The recipes `entityId`'s player knows, by id (to that player). `learned` lists the ones new
     * since the last event (empty on a sync: join, reconnect or reload, marked `full`).
     */
    RECIPES_KNOWN: { entityId: EntityId; recipeIds: string[]; learned: string[]; full?: boolean };
    /**
     * Whether `entityId`'s player stands where a campfire recipe can be made (to that player),
     * sent when it changes and again after a sync. Campfire recipes are made only there (#362).
     */
    CRAFT_PLACE: { entityId: EntityId; atCampfire: boolean };
    /**
     * A craft finished: `made` went into the pack, `dropped` lay at the crafter's feet (no room),
     * and `used` came out of the pack and, for a campfire recipe, the camp stash.
     */
    CRAFTED: {
      entityId: EntityId;
      recipeId: string;
      made: ItemCount[];
      dropped: ItemCount[];
      used: ItemCount[];
    };
  }
}
