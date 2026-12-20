import { worldContent } from '@fch/content';
import { generateWorld, type WorldData } from '@fch/worldgen';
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

export function buildClientWorld(seed: string): ClientWorld {
  const world = generateWorld({ seed, ...worldContent(gameContent()) });
  return { world, terrain: buildTerrainMeshData(world, zones()) };
}
