import { ContainerType, type ContainerDef, type ContentRegistry } from '@fch/content';
import type { PoiSite } from '@fch/worldgen';

/*
 * Kept apart from the rest of the sim (exported as `@fch/sim/loot-sites`): the client's renderer
 * derives the same containers from the world without loading the simulation.
 */

/**
 * A container in the generated world (#37): a point-of-interest part that a `container` claims.
 * Every peer derives the same list from the world, so `id` (its index) names it on the wire.
 */
export interface ContainerSite {
  id: number;
  /** The `container` content id. */
  container: string;
  /** The point of interest it belongs to (`PoiSite.id`) and the part's index in it. */
  poi: number;
  part: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  ring: number;
  /** How many times its table is rolled when searched (the part's loot rolls, at least 1). */
  rolls: number;
}

/** Every container in a world's points of interest, in a stable order. */
export function containerSites(
  pois: readonly PoiSite[],
  content: ContentRegistry,
): ContainerSite[] {
  const byPart = new Map<string, ContainerDef>();
  for (const def of content.all(ContainerType)) for (const p of def.parts) byPart.set(p, def);
  const out: ContainerSite[] = [];
  for (const poi of pois) {
    poi.parts.forEach((part, i) => {
      const def = byPart.get(part.part);
      if (!def) return;
      out.push({
        id: out.length,
        container: def.id,
        poi: poi.id,
        part: i,
        x: part.x,
        y: part.y,
        z: part.z,
        yaw: part.yaw,
        ring: poi.ring,
        rolls: Math.max(1, part.loot),
      });
    });
  }
  return out;
}
