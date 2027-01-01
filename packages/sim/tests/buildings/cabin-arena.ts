import {
  BuildingType,
  loadGameContent,
  OUTSIDE,
  type BuildingDef,
  type ContentRegistry,
} from '@fch/content';
import { INPUT_BUTTON, SERVER_TICK_HZ, type SimEvent } from '@fch/protocol';
import { FLAT_GROUND, type StaticPrimitive } from '../../src/physics/static-world';
import { createSim, type Sim } from '../../src/sim';
import { HIDE_ID_STRIDE, type BuildingSite } from '../../src/buildings/buildings';

/*
 * An arena of boxes for the building rules (#485, part A): a building's rooms walled in, with a
 * gap at every doorway, standing on flat ground away from camp. The forest lane's grey model
 * replaces these walls later; the rules only ever read the building's data.
 */

export const CABIN = 'building.generator-cabin';
/** Where the cabin stands: well away from camp (players spawn 2 m round the origin). */
export const SITE: BuildingSite = { building: CABIN, x: 24, z: 0, yaw: 0 };

const WALL_HALF = 0.1;
const WALL_HALF_HEIGHT = 1.4;
/** A doorway's half width, metres. */
const DOOR_HALF = 0.75;

interface P {
  x: number;
  z: number;
}

const box = (x: number, z: number, hx: number, hz: number): StaticPrimitive => ({
  shape: { type: 'BOX', halfExtents: { x: hx, y: WALL_HALF_HEIGHT, z: hz } },
  position: { x, y: WALL_HALF_HEIGHT, z },
});

/** One wall along a segment, with gaps where doorways cross it. */
function wallSegments(a: P, b: P, doors: readonly P[]): StaticPrimitive[] {
  const horizontal = Math.abs(a.z - b.z) < 1e-6;
  const lo = horizontal ? Math.min(a.x, b.x) : Math.min(a.z, b.z);
  const hi = horizontal ? Math.max(a.x, b.x) : Math.max(a.z, b.z);
  const fixed = horizontal ? a.z : a.x;
  const cuts = doors
    .filter((d) => Math.abs((horizontal ? d.z : d.x) - fixed) < 0.3)
    .map((d) => (horizontal ? d.x : d.z))
    .filter((c) => c > lo - DOOR_HALF && c < hi + DOOR_HALF)
    .sort((p, q) => p - q);
  const out: StaticPrimitive[] = [];
  let from = lo;
  for (const c of [...cuts, Number.POSITIVE_INFINITY]) {
    const to = Math.min(hi, c - DOOR_HALF);
    if (to - from > 0.05) {
      const mid = (from + to) / 2;
      const half = (to - from) / 2;
      out.push(
        horizontal
          ? box(mid, fixed, half + WALL_HALF, WALL_HALF)
          : box(fixed, mid, WALL_HALF, half + WALL_HALF),
      );
    }
    from = Math.max(from, c + DOOR_HALF);
    if (from >= hi) break;
  }
  return out;
}

/** The walls of a building's rooms (world frame), doorways left open. */
export function wallsFor(def: BuildingDef, site: BuildingSite): StaticPrimitive[] {
  const yaw = site.yaw ?? 0;
  if (Math.abs(yaw) > 1e-9) throw new Error('the box arena only builds unturned buildings');
  const doors = def.doorways.map((d) => ({ x: site.x + d.x, z: site.z + d.z }));
  const out: StaticPrimitive[] = [];
  for (const r of def.rooms) {
    const x0 = site.x + r.x - r.hx;
    const x1 = site.x + r.x + r.hx;
    const z0 = site.z + r.z - r.hz;
    const z1 = site.z + r.z + r.hz;
    out.push(
      ...wallSegments({ x: x0, z: z0 }, { x: x1, z: z0 }, doors),
      ...wallSegments({ x: x0, z: z1 }, { x: x1, z: z1 }, doors),
      ...wallSegments({ x: x0, z: z0 }, { x: x0, z: z1 }, doors),
      ...wallSegments({ x: x1, z: z0 }, { x: x1, z: z1 }, doors),
    );
  }
  return out;
}

export interface Arena {
  sim: Sim;
  def: BuildingDef;
  content: ContentRegistry;
  /** Every event so far, in order. */
  events: SimEvent[];
  /** One tick with these inputs per player (none: stand still). */
  step(inputs?: Record<string, Input>): void;
  eid(playerId: string): number;
  at(playerId: string): P;
  place(playerId: string, p: P): void;
  /** World point of a building-frame point. */
  world(p: P): P;
  /** The room (id) a world point is in, or null. */
  roomAt(p: P): string | null;
  /** A route of world points from `from` to `to` through doorways. */
  route(from: P, to: P): P[];
  begin(
    playerId: string,
    kind: 'HIDING_SPOT' | 'TASK_SOCKET' | 'BUILDING_CHEST' | 'WORLD_ITEM',
    id: number,
  ): { ok: boolean; reason?: string };
}

export interface Input {
  moveX?: number;
  moveY?: number;
  yaw?: number;
  buttons?: number;
}

/** The game content, with test extras. */
export function arenaContent(
  extra: Parameters<ContentRegistry['register']>[0] = [],
): ContentRegistry {
  return loadGameContent().register(extra);
}

export function createArena(
  seed: string,
  players: readonly string[] = ['p'],
  content = arenaContent(),
  site: BuildingSite = SITE,
): Arena {
  const def = content.require(BuildingType, site.building);
  const sim = createSim({
    seed,
    mode: 'MULTIPLAYER',
    content,
    staticWorld: { ...FLAT_GROUND, primitives: wallsFor(def, site) },
    buildings: [site],
    downedRulesOn: true,
  });
  for (const id of players) {
    sim.addPlayer(id, { displayName: id.toUpperCase() });
    sim.handleIntent(id, { type: 'TOGGLE_FLASHLIGHT', on: false });
  }
  const events: SimEvent[] = [];
  const seq = new Map<string, number>();
  const world = (p: P): P => ({ x: site.x + p.x, z: site.z + p.z });
  const roomAt = (p: P): string | null => {
    for (const r of def.rooms) {
      if (Math.abs(p.x - site.x - r.x) <= r.hx && Math.abs(p.z - site.z - r.z) <= r.hz) return r.id;
    }
    return null;
  };
  /** The doorway graph: rooms (and outside) joined by doorway points. */
  function route(from: P, to: P): P[] {
    const a = roomAt(from) ?? OUTSIDE;
    const b = roomAt(to) ?? OUTSIDE;
    if (a === b) return [to];
    // From outside: round to the front step first, then in by the front door.
    const step = world(def.outside);
    const frontDoor = [...def.doorways]
      .filter((d) => d.a === OUTSIDE)
      .sort(
        (p, q) =>
          Math.hypot(world(p).x - step.x, world(p).z - step.z) -
          Math.hypot(world(q).x - step.x, world(q).z - step.z),
      )[0];
    if (a === OUTSIDE && Math.hypot(from.x - step.x, from.z - step.z) > 0.6) {
      return [step, ...route(step, to)];
    }
    // Breadth first over rooms; outside is one node.
    const prev = new Map<string, { room: string; door: P }>();
    const seen = new Set([a]);
    const queue = [a];
    while (queue.length > 0) {
      const r = queue.shift() as string;
      if (r === b) break;
      for (const d of def.doorways) {
        const other = d.a === r ? d.b : d.b === r ? d.a : null;
        if (other === null || seen.has(other)) continue;
        // Through the rooms, not round the outside, unless it is going out; and in from the
        // front step only by the door beside it.
        if (other === OUTSIDE && b !== OUTSIDE) continue;
        if (r === OUTSIDE && d !== frontDoor) continue;
        seen.add(other);
        prev.set(other, { room: r, door: world(d) });
        queue.push(other);
      }
    }
    const doors: { door: P; axis: 'x' | 'z' }[] = [];
    for (let r = b; r !== a;) {
      const p = prev.get(r);
      if (!p) return [to];
      // Which way it crosses: across the wall the doorway is in (a room's x edge: along x).
      const room = def.rooms.find((q) => q.id === r) ?? def.rooms.find((q) => q.id === p.room);
      const lx = p.door.x - site.x;
      const onX = room ? Math.abs(Math.abs(lx - room.x) - room.hx) < 0.3 : false;
      doors.unshift({ door: p.door, axis: onX ? 'x' : 'z' });
      r = p.room;
    }
    // Through each doorway square on: a point either side of it.
    const out: P[] = [];
    let here = from;
    for (const { door: d, axis: inOut } of doors) {
      const sign = inOut === 'x' ? Math.sign(d.x - here.x) : Math.sign(d.z - here.z);
      const before =
        inOut === 'x' ? { x: d.x - sign * 0.7, z: d.z } : { x: d.x, z: d.z - sign * 0.7 };
      const after =
        inOut === 'x' ? { x: d.x + sign * 0.7, z: d.z } : { x: d.x, z: d.z + sign * 0.7 };
      out.push(before, after);
      here = after;
    }
    out.push(to);
    return out;
  }
  return {
    sim,
    def,
    content,
    events,
    step(inputs = {}) {
      for (const id of players) {
        if (!sim.hasPlayer(id)) continue;
        const i = inputs[id] ?? {};
        const n = (seq.get(id) ?? 0) + 1;
        seq.set(id, n);
        sim.applyInput(id, {
          seq: n,
          tick: sim.tick + 1,
          moveX: i.moveX ?? 0,
          moveY: i.moveY ?? 0,
          yaw: i.yaw ?? sim.getPlayerMotion(id)?.yaw ?? 0,
          pitch: 0,
          buttons: i.buttons ?? 0,
        });
      }
      sim.tickOnce();
      events.push(...sim.events.drain());
    },
    eid: (id) => sim.playerEntity(id) as number,
    at(id) {
      const m = sim.getPlayerMotion(id);
      return { x: m?.x ?? 0, z: m?.z ?? 0 };
    },
    place(id, p) {
      const m = sim.getPlayerMotion(id);
      if (m) sim.setPlayerMotion(id, { ...m, x: p.x, y: 0.05, z: p.z, vx: 0, vy: 0, vz: 0 });
    },
    world,
    roomAt,
    route,
    begin(id, kind, targetId) {
      const r = sim.handleIntent(id, { type: 'BEGIN_INTERACTION', target: { kind, id: targetId } });
      return r
        ? { ok: r.ok, ...(r.ok ? {} : { reason: (r as { reason?: string }).reason }) }
        : { ok: false };
    },
  };
}

export const hideId = (building: number, spot: number) => building * HIDE_ID_STRIDE + spot;
export const SECOND = SERVER_TICK_HZ;

/** Facing from a to b (yaw 0 faces −z). */
export const yawTo = (a: P, b: P) => Math.atan2(-(b.x - a.x), -(b.z - a.z));

/** One tick's input walking from `a` towards `b` (sprinting if asked). */
export function walkInput(a: P, b: P, sprint = false): Input {
  return { moveY: 1, yaw: yawTo(a, b), buttons: sprint ? INPUT_BUTTON.SPRINT : 0 };
}
