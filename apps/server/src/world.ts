import { ZoneType, loadGameContent } from '@fch/content';
import { generateWorld, type WorldData, type ZoneSpec } from '@fch/worldgen';

let zones: ZoneSpec[] | null = null;

/** The zone content, validated once per process. */
export function zoneContent(): ZoneSpec[] {
  zones ??= loadGameContent().all(ZoneType);
  return zones;
}

/**
 * The room's world, generated from its seed. Clients generate the same world from the seed in
 * WELCOME (worldgen is bit-identical across engines), so it is never sent over the network.
 */
export function roomWorld(seed: string): WorldData {
  return generateWorld({ seed, zones: zoneContent() });
}
