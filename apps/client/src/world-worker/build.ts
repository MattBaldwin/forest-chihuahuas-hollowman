import { worldContent } from '@fch/content';
import { generateWorld, stampWorld, type WorldData, type WorldStamp } from '@fch/worldgen';
import { gameContent } from '../content';
import { buildTerrainMeshData, type TerrainMeshData } from '../scenes/terrain-data';
import { zones } from '../world';

/**
 * What the game scene needs from the seed before it can draw a world: the world itself and the
 * terrain's mesh data. The world worker builds it off the main thread (#161); tests call it
 * directly.
 */
export interface ClientWorld {
  world: WorldData;
  terrain: TerrainMeshData;
}

export function buildClientWorld(seed: string, stamp?: WorldStamp): ClientWorld {
  const made = generateWorld({ seed, ...worldContent(gameContent()) });
  const world = stamp ? stampWorld(made, stamp) : made;
  return { world, terrain: buildTerrainMeshData(world, zones()) };
}
