import { loadGameContent, worldContent, type WorldContent } from '@fch/content';
import {
  generateWorld,
  worldVersion,
  type GenerateWorldOptions,
  type WorldData,
  type WorldVersion,
  type ZoneSpec,
} from '@fch/worldgen';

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

/** This build's worldgen version and content hash, which every joining client must match (#149). */
export function serverWorldVersion(): WorldVersion {
  return worldVersion(worldgenContent());
}

/** Generation knobs for cheaper worlds (tests); the game always uses the defaults. */
export type WorldOptions = Pick<GenerateWorldOptions, 'vegetation' | 'cellSize'>;

/**
 * The room's world, generated from its seed. Clients generate the same world from the seed in
 * WELCOME (worldgen is bit-identical across engines), so it is never sent over the network.
 * Synchronous: rooms call it through the worldgen worker (`roomWorldOffThread`), never on the
 * thread that ticks them.
 */
export function roomWorld(seed: string, options: WorldOptions = {}): WorldData {
  return generateWorld({ seed, ...worldgenContent(), ...options });
}
