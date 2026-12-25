/**
 * Loot (#37): containers at points of interest and the drops they and fallen enemies leave.
 * Containers are part of the generated world: every client derives the same list from the seed
 * (`containerSites` in `@fch/sim`), so ids are indexes into it, as resource node ids are. The
 * sim decides what a container or an enemy gives; finds spill on the ground as world items.
 *
 * Extending: add fields and values; never rename or remove one in parallel mode.
 */
import type { ItemCount } from './interaction';
import type { EntityId } from './snapshot';

declare module './messages' {
  interface SimEventPayloads {
    /**
     * Containers were searched, by container id. With `full`, `searched` is every searched
     * container and replaces what the client had (join, reconnect, reload). A full sync also
     * says how many containers this game has (`count`, ids 0 to count − 1; 0 when containers are
     * off, #37), so a client draws and offers only those.
     */
    CONTAINERS_CHANGED: { searched: number[]; full?: boolean; count?: number };
    /**
     * `entityId` searched container `containerId`; `items` spilled out beside it as world items
     * (empty if it held nothing). Private: `audience` is the searching player.
     */
    CONTAINER_SEARCHED: { entityId: EntityId; containerId: number; items: ItemCount[] };
    /**
     * Something fell and left loot (`entityId`, already defeated; `items` lie around where it
     * fell). Public.
     */
    LOOT_DROPPED: { entityId: EntityId; items: ItemCount[] };
  }
}
