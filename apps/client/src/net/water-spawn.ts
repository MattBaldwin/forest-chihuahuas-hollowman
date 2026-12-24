/**
 * Test and review launches that start at a stream (#242): `?kit=1&spawn=water.bank` stands the
 * local player on a bank facing a shallow ford across the view; `spawn=water.ford` stands them
 * in it. For the water's review captures and end-to-end checks only (gated like `?spawn=`).
 * Picks, deterministically for a world, the ford nearest the camp whose stream runs across the
 * view (the player looks down −Z at yaw 0, as the camera starts) with open ground for the player
 * and the camera behind them.
 */
import { TerrainQueries, type WorldData } from '@fch/worldgen';

export const WATER_SPAWNS = ['water.bank', 'water.ford'] as const;
export type WaterSpawn = (typeof WATER_SPAWNS)[number];

export function isWaterSpawn(spawn: string): spawn is WaterSpawn {
  return (WATER_SPAWNS as readonly string[]).includes(spawn);
}

/** Metres from the camp the ford is searched within. */
const RANGE = 320;

export interface WaterSpot {
  x: number;
  z: number;
  /** The ford's centre (in the water). */
  ford: { x: number; z: number };
}

/** Where `where` stands the player in `world`, or null if it has no suitable ford. */
export function waterSpot(world: WorldData, where: WaterSpawn): WaterSpot | null {
  const q = new TerrainQueries(world);
  const solids: { x: number; z: number; r: number }[] = world.blockers.map((b) => ({
    x: b.x,
    z: b.z,
    r: b.radius,
  }));
  for (let i = 0; i < world.trees.x.length; i++)
    solids.push({ x: world.trees.x[i]!, z: world.trees.z[i]!, r: world.trees.radius[i]! });
  for (const log of world.logs) solids.push({ x: log.x, z: log.z, r: log.length / 2 });
  for (const site of [...world.pois, ...world.landmarks])
    solids.push({ x: site.x, z: site.z, r: site.radius });
  const clear = (x: number, z: number, r: number) =>
    !solids.some((s) => Math.hypot(s.x - x, s.z - z) < s.r + r);

  const candidates: { x: number; z: number; d: number }[] = [];
  for (const f of world.features) {
    if (f.type !== 'STREAM') continue;
    const n = f.points.length;
    const segs = f.closed ? n : n - 1;
    for (let i = 0; i < segs; i++) {
      const a = f.points[i]!;
      const b = f.points[(i + 1) % n]!;
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      // Running across the view (along X), so the camera looks over the water.
      if (len < 1 || Math.abs(b.x - a.x) / len < 0.85) continue;
      for (let t = 0.25; t <= 0.75; t += 0.25) {
        const x = a.x + (b.x - a.x) * t;
        const z = a.z + (b.z - a.z) * t;
        const d = Math.hypot(x, z);
        if (d > RANGE || d < 30) continue;
        candidates.push({ x, z, d });
      }
    }
  }
  candidates.sort((u, v) => u.d - v.d);
  for (const c of candidates) {
    const w = q.waterAt(c.x, c.z);
    if (!w || w.deep || w.depth < 0.2 || w.depth > 0.6) continue;
    // The bank on the +Z side: the first dry ground, then a step further.
    let bank = -1;
    for (let s = 0.5; s < 12; s += 0.25) {
      if (!q.waterAt(c.x, c.z + s)) {
        bank = s + 0.7;
        break;
      }
    }
    if (bank < 0) continue;
    // Shallow all the way across the line the player walks, and level-ish on the bank.
    let fordable = true;
    for (let s = -4; s < bank; s += 0.5) {
      const ws = q.waterAt(c.x, c.z + s);
      if (ws?.deep) fordable = false;
    }
    if (!fordable) continue;
    if (Math.abs(q.heightAt(c.x, c.z + bank) - q.heightAt(c.x, c.z + bank + 4)) > 1.2) continue;
    // Open around the line from the far side of the water back to where the camera stands.
    let open = true;
    for (let s = -6; s <= bank + 6 && open; s += 1) open = clear(c.x, c.z + s, 2.2);
    if (!open) continue;
    const ford = { x: c.x, z: c.z };
    return where === 'water.bank' ? { x: c.x, z: c.z + bank, ford } : { x: c.x, z: c.z, ford };
  }
  return null;
}
