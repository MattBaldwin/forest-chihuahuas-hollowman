import type { EnemyDef, EnemyTableDef } from '@fch/content';
import type { Phase } from '@fch/protocol';
import type { Rng } from '@fch/shared';
import type { AiConfig } from './config';

/** What the spawner reads and does in the sim. */
export interface SpawnerDeps {
  readonly rng: Rng;
  readonly config: AiConfig['population'];
  readonly phase: () => Phase;
  /** Where the players who draw enemies stand (connected, not down). */
  players(): readonly { x: number; z: number }[];
  /** The enemies the spawner made that are still in the sim, and whether each is still up. */
  spawned(): readonly { eid: number; x: number; z: number; up: boolean }[];
  /** The zone content id at a point, or null where there are no zones (tests without a world). */
  zoneAt(x: number, z: number): string | null;
  /** A zone's enemy tables. */
  tablesFor(zoneId: string): readonly EnemyTableDef[];
  enemy(enemyId: string): EnemyDef | undefined;
  /** Whether an enemy wading `maxDepth` may stand at the point. */
  walkable(x: number, z: number, maxDepth: number): boolean;
  /** Whether a player looks at the point (enemies never pop in where someone is looking). */
  watched(x: number, z: number): boolean;
  /** The light from sources at the point, 0–1. */
  sourceLight(x: number, z: number): number;
  spawn(enemyId: string, x: number, z: number, yaw: number): number;
  despawn(eid: number): void;
  /**
   * Whether it may spawn at all now (#46: the session preset's switch and the grace period at
   * the start of a game). Always, if absent.
   */
  enabled?(): boolean;
  /** Whether a point is closed to spawns now (#46: near camp outside NIGHT). Never, if absent. */
  blockedAt?(x: number, z: number): boolean;
}

/** One weighted pick from a zone's tables for the phase, or null when none applies. */
export function pickEnemy(tables: readonly EnemyTableDef[], phase: Phase, rng: Rng): string | null {
  const entries = tables
    .flatMap((t) => t.entries)
    .filter((e) => !e.phases || e.phases.includes(phase));
  const total = entries.reduce((sum, e) => sum + e.weight, 0);
  if (!(total > 0)) return null;
  let roll = rng.next() * total;
  for (const e of entries) {
    roll -= e.weight;
    if (roll < 0) return e.enemy;
  }
  return (entries[entries.length - 1] as { enemy: string }).enemy;
}

/**
 * The enemy spawner (#44): keeps a population near the players from the enemy tables of the zone
 * each spawn lands in, for the phase. Spawns land out of every player's sight, on ground the enemy
 * can stand on, and never in light it answers; enemies far from every player are removed. Picks
 * with the seeded RNG. With no zones (no generated world) or empty tables it spawns nothing.
 */
export function createSpawner(deps: SpawnerDeps): (tick: number) => void {
  const { config, rng } = deps;
  return (tick) => {
    if (tick % Math.max(1, config.everyTicks) !== 0) return;
    const players = deps.players();
    const spawned = deps.spawned();
    // Far from everyone: gone (corpses too, so the forest does not fill with them).
    for (const e of spawned) {
      if (!players.some((p) => Math.hypot(p.x - e.x, p.z - e.z) <= config.despawn)) {
        deps.despawn(e.eid);
      }
    }
    if (players.length === 0 || deps.enabled?.() === false) return;
    const up = spawned.filter(
      (e) => e.up && players.some((p) => Math.hypot(p.x - e.x, p.z - e.z) <= config.despawn),
    ).length;
    const wanted = Math.min(config.max, Math.ceil(config.perPlayer * players.length));
    if (up >= wanted) return;
    // One spawn per run at most: the population builds up, never all at once.
    for (let attempt = 0; attempt < config.tries; attempt++) {
      const near = players[rng.int(0, players.length - 1)] as { x: number; z: number };
      const angle = rng.next() * 2 * Math.PI;
      const r = config.spawnMin + rng.next() * (config.spawnMax - config.spawnMin);
      const x = near.x + Math.cos(angle) * r;
      const z = near.z + Math.sin(angle) * r;
      if (players.some((p) => Math.hypot(p.x - x, p.z - z) < config.spawnMin)) continue;
      if (deps.blockedAt?.(x, z)) continue;
      const zone = deps.zoneAt(x, z);
      if (zone === null) return;
      const enemyId = pickEnemy(deps.tablesFor(zone), deps.phase(), rng);
      if (enemyId === null) continue;
      const def = deps.enemy(enemyId);
      if (!def) continue;
      if (!deps.walkable(x, z, def.ai.maxWadeDepth) || deps.watched(x, z)) continue;
      const light = def.light;
      if (light.kind !== 'NONE' && deps.sourceLight(x, z) >= light.threshold) continue;
      // Facing the player it came for.
      deps.spawn(enemyId, x, z, Math.atan2(-(near.x - x), -(near.z - z)));
      return;
    }
  };
}
