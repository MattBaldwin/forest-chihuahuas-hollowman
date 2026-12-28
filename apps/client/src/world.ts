import { ZoneType, worldContent, type ZoneDef } from '@fch/content';
import { generateWorld, stampWorld, type WorldData, type WorldStamp } from '@fch/worldgen';
import { gameContent } from './content';

let last: WorldData | null = null;

/** The zone content (rings, palettes), validated once. */
export function zones(): ZoneDef[] {
  return gameContent().all(ZoneType);
}

/**
 * The world for a seed. The server and the single-player worker build the same world from the
 * same seed (worldgen is bit-identical on every engine), so the rendered ground, the predicted
 * player's collisions and the authority all agree. The last world is kept, so the single-player
 * worker and the game scene share one generation. `stamp` lays a place into it (#315), as the
 * page's world worker does.
 */
export function worldForSeed(seed: string, stamp?: WorldStamp): WorldData {
  if (last?.seed !== seed) last = generateWorld({ seed, ...worldContent(gameContent()) });
  return stamp ? stampWorld(last, stamp) : last;
}
