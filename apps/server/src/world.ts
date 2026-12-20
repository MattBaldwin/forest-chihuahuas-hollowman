import { loadGameContent, worldContent, type WorldContent } from '@fch/content';
import { generateWorld, type WorldData, type ZoneSpec } from '@fch/worldgen';

let content: WorldContent | null = null;

/** Everything worldgen reads (zones, trees, ground cover, sites), validated once per process. */
export function worldgenContent(): WorldContent {
  content ??= worldContent(loadGameContent());
  return content;
}

/** The zone content, validated once per process. */
export function zoneContent(): ZoneSpec[] {
  return worldgenContent().zones;
}

/**
 * The room's world, generated from its seed. Clients generate the same world from the seed in
 * WELCOME (worldgen is bit-identical across engines), so it is never sent over the network.
 */
export function roomWorld(seed: string): WorldData {
  return generateWorld({ seed, ...worldgenContent() });
}
