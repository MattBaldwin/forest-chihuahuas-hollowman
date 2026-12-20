import { ZoneType, worldContent, type ZoneDef } from '@fch/content';
import { generateWorld, type WorldData } from '@fch/worldgen';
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
 * worker and the game scene share one generation.
 */
export function worldForSeed(seed: string): WorldData {
  if (last?.seed !== seed) last = generateWorld({ seed, ...worldContent(gameContent()) });
  return last;
}
