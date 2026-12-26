import { sampleHeightmap, type Log, type WorldData } from '@fch/worldgen';

/**
 * The spot to try crawling at (#333, `?spawn=low`): a trunk that fell and caught against a tree,
 * so its underside climbs from the ground past crouching height. Test launches only: the world
 * itself has nothing to crawl under yet (#313, #345), and every generated log lies on the ground.
 *
 * The page and the simulation each build the world from its seed, so both add the log here, by the
 * same rule, and what is drawn is what collides.
 */
export interface LowSpot {
  log: Log;
  /** Where the player starts, facing the log (m, radians). */
  start: { x: number; y: number; z: number; yaw: number };
}

/** How steeply it leans (radians), how thick and how long it is, and how deep its foot sits (m). */
const LEAN = 0.38;
const RADIUS = 0.28;
const LENGTH = 7.6;
const SUNK = 0.15;
/** The underside over the way through (m): room for a crouch, not for standing. */
const UNDER = 1.56;
/** How far before it the player starts, and how far past it must be open (m). */
const RUN_UP = 3.5;
/** Out of the camp, and not too far (m). */
const NEAR = 45;
const FAR = 130;

export function lowSpot(world: WorldData): LowSpot | null {
  const { trees } = world;
  const ground = (x: number, z: number) => sampleHeightmap(world.heightmap, x, z);
  const solids: { x: number; z: number; r: number }[] = [
    ...world.blockers.map((b) => ({ x: b.x, z: b.z, r: b.radius })),
    ...world.logs.map((l) => ({ x: l.x, z: l.z, r: l.length / 2 })),
    ...[...world.pois, ...world.landmarks].map((s) => ({ x: s.x, z: s.z, r: s.radius })),
  ];
  for (let i = 0; i < trees.x.length; i++)
    if (Math.hypot(trees.x[i]!, trees.z[i]!) < FAR + 20)
      solids.push({ x: trees.x[i]!, z: trees.z[i]!, r: trees.radius[i]! });
  const run = Math.cos(LEAN) * LENGTH;
  // Along the ground from the foot to where the underside is `UNDER` up.
  const way = (UNDER + SUNK + RADIUS / Math.cos(LEAN)) / Math.tan(LEAN);
  let best: { room: number; spot: LowSpot } | null = null;
  for (let i = 0; i < trees.x.length; i++) {
    const tree = { x: trees.x[i]!, z: trees.z[i]!, r: trees.radius[i]! };
    const out = Math.hypot(tree.x, tree.z);
    if (out < NEAR || out > FAR || tree.r < 0.2) continue;
    for (let k = 0; k < 16; k++) {
      // From the foot up to the tree.
      const yaw = (k * Math.PI) / 8;
      const ax = Math.cos(yaw);
      const az = Math.sin(yaw);
      const foot = { x: tree.x - ax * (run - 0.2), z: tree.z - az * (run - 0.2) };
      const mid = { x: foot.x + ax * way, z: foot.z + az * way };
      const h = ground(foot.x, foot.z);
      // The way through, square to the log: level, and open all along with the camera behind.
      const least = Math.max(1, best?.room ?? 0);
      let room = Infinity;
      for (let s = -4; s <= 9 && room > least; s++) {
        const p = { x: mid.x - az * s, z: mid.z + ax * s };
        if (Math.abs(s) < 5 && Math.abs(ground(p.x, p.z) - h) > 0.12) room = 0;
        for (const o of solids) {
          if (room <= least) break;
          if (o.x === tree.x && o.z === tree.z) continue;
          room = Math.min(room, Math.hypot(o.x - p.x, o.z - p.z) - o.r);
        }
      }
      if (h < -0.15 || room <= least) continue;
      const half = LENGTH / 2;
      const x = mid.x - az * RUN_UP;
      const z = mid.z + ax * RUN_UP;
      best = {
        room,
        spot: {
          log: {
            x: foot.x + (ax * run) / 2,
            y: h - SUNK + Math.sin(LEAN) * half,
            z: foot.z + (az * run) / 2,
            yaw,
            pitch: LEAN,
            length: LENGTH,
            radius: RADIUS,
            featureId: 0,
          },
          // Yaw 0 faces -Z.
          start: { x, y: ground(x, z) + 0.05, z, yaw: Math.atan2(x - mid.x, z - mid.z) },
        },
      };
    }
  }
  return best?.spot ?? null;
}

/**
 * The spot to try hiding at (#333, `?spawn=hide`): a trunk 1.2 m thick lying in the open, the player
 * close behind it, and beyond it, facing them, a place for an enemy.
 */
export interface HideSpot extends LowSpot {
  enemy: { x: number; y: number; z: number; yaw: number };
}

const THICK = 0.6;
/** From the trunk's middle to the player, and to the enemy (m). */
const BEHIND = 1.35;
const BEYOND = 7;

export function hideSpot(world: WorldData): HideSpot | null {
  const { trees } = world;
  const ground = (x: number, z: number) => sampleHeightmap(world.heightmap, x, z);
  const solids: { x: number; z: number; r: number }[] = [
    ...world.blockers.map((b) => ({ x: b.x, z: b.z, r: b.radius })),
    ...world.logs.map((l) => ({ x: l.x, z: l.z, r: l.length / 2 })),
    ...[...world.pois, ...world.landmarks].map((s) => ({ x: s.x, z: s.z, r: s.radius })),
  ];
  for (let i = 0; i < trees.x.length; i++)
    if (Math.hypot(trees.x[i]!, trees.z[i]!) < FAR + 20)
      solids.push({ x: trees.x[i]!, z: trees.z[i]!, r: trees.radius[i]! });
  let best: { room: number; x: number; z: number } | null = null;
  for (let x = -FAR; x <= FAR; x += 4)
    for (let z = -FAR; z <= FAR; z += 4) {
      const out = Math.hypot(x, z);
      if (out < NEAR || out > FAR) continue;
      const h = ground(x, z);
      let room = h < -0.15 ? 0 : Infinity;
      for (let s = -8; s <= 5 && room > (best?.room ?? 0); s++) {
        if (Math.abs(ground(x, z + s) - h) > 0.25) room = 0;
        for (const o of solids) {
          if (room <= (best?.room ?? 0)) break;
          room = Math.min(room, Math.hypot(o.x - x, o.z - z - s) - o.r);
        }
      }
      if (room > (best?.room ?? 1.5)) best = { room, x, z };
    }
  if (!best) return null;
  const { x, z } = best;
  const at = (dz: number, yaw: number) => ({ x, y: ground(x, z + dz) + 0.05, z: z + dz, yaw });
  return {
    log: {
      ...{ x, y: ground(x, z) + THICK, z, yaw: 0, pitch: 0 },
      ...{ length: 5, radius: THICK, featureId: 0 },
    },
    // Yaw 0 faces -Z, over the trunk; the enemy looks back at them.
    start: at(BEHIND, 0),
    enemy: at(-BEYOND, Math.PI),
  };
}

export function withHideLog(world: WorldData): WorldData {
  const spot = hideSpot(world);
  return spot ? { ...world, logs: [...world.logs, spot.log] } : world;
}

/** The world with that log in it. */
export function withLowLog(world: WorldData): WorldData {
  const spot = lowSpot(world);
  return spot ? { ...world, logs: [...world.logs, spot.log] } : world;
}
