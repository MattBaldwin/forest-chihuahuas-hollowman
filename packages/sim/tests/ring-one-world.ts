import { worldContent, type ContentRegistry } from '@fch/content';
import { generateWorld, type WorldData } from '@fch/worldgen';

/**
 * A generated world of the first ring alone, with the shipped content (#334): its camp, trails,
 * trees, rocks and logs are made by the same generator as the whole world's, in about a tenth of
 * the time (0.1 s, not 1.1 s). Use it where a test needs a real forest round camp and nothing
 * past ring 1: the spawner's reach from a player at camp (35–60 m), a crow's tree, a wave at
 * camp. Read-only: a test that changes a world generates its own.
 */
export function ringOneWorld(content: ContentRegistry, seed: string): WorldData {
  const all = worldContent(content);
  return generateWorld({ seed, ...all, zones: all.zones.filter((z) => z.ring === 1) });
}
