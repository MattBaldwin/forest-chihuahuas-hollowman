import { isInViewCone, type Vec3 } from '@fch/shared';
import { addComponent, hasComponent, query, removeComponent, type World } from 'bitecs';
import type { Components } from '../components';

/**
 * Who is looking at what (#45): per tick, the set of players who observe each observable entity.
 * Snot Meat and Bark Skins move only when no player observes them; the Scare Director uses it
 * for "gone when you look again" scares. ADR 0072.
 *
 * The sim decides it alone, from each connected player's look direction (the `Look` yaw and
 * pitch their input sets) and one stated field of view: a client never says "I see it". The
 * field of view is a cone wider than any camera the game draws, so a creature is observed
 * wherever any player's screen could show it, and never moves in plain sight:
 *
 * - The cone's tip sits `viewBack` metres behind the player's eyes, against their look direction:
 *   further back than the longest camera boom (the portrait rig's 4.8 m, plus its shoulder
 *   offset). A cone pulled back along its axis contains the same cone with its tip further
 *   forward, so it covers the camera wherever its collision pulls it in.
 * - Its half-angle (60°) covers the corners of the widest view the game supports: an iPhone held
 *   sideways (aspect 2.16, 65° vertical field of view) reaches 57° to its corners, an upright one
 *   40°. Screens up to about aspect 2.5 fit.
 *
 * Darkness (decided for #45): within `darkViewRange` of a player, an entity is observed in any
 * light. The rendered night is dim, not black, and a shape that close shows. Further out it is
 * observed only where any visible light reaches it (`litThreshold`: the sky at dusk and dawn,
 * or a flashlight or lantern with nothing in the way). So a light holds a stalker in place, and the
 * dark beyond it is where things move.
 *
 * Cover (#48, supervisor review of #45): a player sees from the camera, 1.5 to 5 m behind them
 * and over a shoulder, not from their eyes, and a creature half behind a trunk still shows its
 * head or an arm. So an entity counts as unseen only when every line is blocked: from the eyes and
 * from each place the camera can be (`cameraPoints`: both shoulders, pulled in, the landscape boom,
 * the raised portrait boom), to its centre, its head and its two sides. The first clear line ends
 * the test, eyes to centre first, so an entity in the open costs one ray.
 */
export interface ObservationConfig {
  /** Half-angle of the view cone, degrees. */
  viewHalfAngleDegrees: number;
  /** How far behind the eyes the cone's tip sits, metres. */
  viewBack: number;
  /** A player's eyes, metres above their feet. */
  eyeHeight: number;
  /** Nobody observes anything further than this, metres (an entity may set less). */
  maxRange: number;
  /** In any light, an entity this near a player is observed (if in view), metres. */
  darkViewRange: number;
  /**
   * Beyond `darkViewRange`, an entity is observed only where the light is at least this: the
   * faintest light a player can still see, not the 0.3 that counts as "lit" for creatures that
   * answer light. A flashlight (18 m) reaches it at about 16.7 m, the end of the beam the client
   * draws, so whatever shows in the beam is observed.
   */
  litThreshold: number;
  /** Side of the grid cells observables are bucketed into each tick, metres. */
  cellSize: number;
  /**
   * Where a player's camera can be, relative to their eyes (#48): `back` metres against the look
   * direction, `side` metres to the right (negative: left shoulder), `up` metres higher. Lines of
   * sight are tried from the eyes and from each of these.
   */
  cameraPoints: readonly { back: number; side: number; up: number }[];
}

/** Agent's choice (#45); see the module comment for where each number comes from. */
export const DEFAULT_OBSERVATION: ObservationConfig = {
  viewHalfAngleDegrees: 60,
  viewBack: 5.5,
  eyeHeight: 1.6,
  maxRange: 60,
  darkViewRange: 12,
  litThreshold: 0.02,
  cellSize: 16,
  // The client's rigs (camera/third-person-camera.ts): landscape 3.4 m back, 0.6 m shoulder, at eye
  // height; portrait 4.8 m back on a 2 m pivot tilted 14° down (about 4.7 m back, 1.55 m above the
  // eyes), 0.3 m shoulder; collision pulls either in, and aiming brings it to 1.7 m. Either
  // shoulder: left-handed touch controls mirror it.
  cameraPoints: [
    { back: 1.5, side: 0.6, up: 0 },
    { back: 1.5, side: -0.6, up: 0 },
    { back: 3.4, side: 0.6, up: 0 },
    { back: 3.4, side: -0.6, up: 0 },
    { back: 4.7, side: 0.3, up: 1.55 },
    { back: 4.7, side: -0.3, up: 1.55 },
  ],
};

/** An observable's shape for lines of sight: its centre, and how far its head and sides reach. */
export interface Sighted extends Vec3 {
  /** Half its width, metres (0: the centre only). */
  radius?: number;
  /** How far its head is above its centre, metres (0: the centre only). */
  top?: number;
}

/** A player who can observe: eyes and look direction. */
export interface Viewer {
  eid: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
}

/** Line of sight between two points, through static scenery only. */
export type LineCheck = (
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
) => boolean;

/**
 * Whether `viewer` observes `at` (an entity's centre, with its radius and head), within `range`
 * metres. `lightAt` is asked only when the point is beyond the dark view range and otherwise in
 * view; lines of sight only when it is in view and visible.
 */
export function observes(
  viewer: Viewer,
  at: Sighted,
  range: number,
  config: ObservationConfig,
  clear: LineCheck,
  lightAt: (p: Vec3) => number,
): boolean {
  const dx = at.x - viewer.x;
  const dy = at.y - viewer.y;
  const dz = at.z - viewer.z;
  const d = Math.hypot(dx, dy, dz);
  if (d > Math.min(range, config.maxRange)) return false;
  // Sim convention: yaw 0 faces -Z, positive pitch looks up.
  const cp = Math.cos(viewer.pitch);
  const forward = {
    x: -Math.sin(viewer.yaw) * cp,
    y: Math.sin(viewer.pitch),
    z: -Math.cos(viewer.yaw) * cp,
  };
  const apex = {
    x: viewer.x - forward.x * config.viewBack,
    y: viewer.y - forward.y * config.viewBack,
    z: viewer.z - forward.z * config.viewBack,
  };
  const half = (config.viewHalfAngleDegrees * Math.PI) / 180;
  if (!isInViewCone(apex, forward, at, half, Infinity)) return false;
  if (d > config.darkViewRange && lightAt(at) < config.litThreshold) return false;
  return anyLineClear(viewer, forward, at, config, clear);
}

/**
 * Whether any line from where the player can see (eyes, then camera points) reaches any part of
 * the entity (centre, head, sides). Stops at the first clear one.
 */
function anyLineClear(
  viewer: Viewer,
  forward: Vec3,
  at: Sighted,
  config: ObservationConfig,
  clear: LineCheck,
): boolean {
  // Targets: centre, head, then the two sides, across the line of sight from the eyes.
  const r = at.radius ?? 0;
  const top = at.top ?? 0;
  const hx = at.x - viewer.x;
  const hz = at.z - viewer.z;
  const hl = Math.hypot(hx, hz) || 1;
  const sx = (-hz / hl) * r;
  const sz = (hx / hl) * r;
  const targets = 1 + (top > 0 ? 1 : 0) + (r > 0 ? 2 : 0);
  const target = (i: number, out: Vec3): Vec3 => {
    out.x = at.x;
    out.y = at.y;
    out.z = at.z;
    if (i === 1 && top > 0) out.y += top;
    else if (i >= 1 && r > 0) {
      const sign = i === targets - 1 ? -1 : 1;
      out.x += sx * sign;
      out.z += sz * sign;
    }
    return out;
  };
  const t: Vec3 = { x: 0, y: 0, z: 0 };
  for (let i = 0; i < targets; i++) {
    target(i, t);
    if (clear(viewer.x, viewer.y, viewer.z, t.x, t.y, t.z)) return true;
  }
  // The camera's places: back along the look, over a shoulder (right = (cos yaw, 0, -sin yaw)).
  const rx = Math.cos(viewer.yaw);
  const rz = -Math.sin(viewer.yaw);
  for (const p of config.cameraPoints) {
    const ox = viewer.x - forward.x * p.back + rx * p.side;
    const oy = viewer.y - forward.y * p.back + p.up;
    const oz = viewer.z - forward.z * p.back + rz * p.side;
    for (let i = 0; i < targets; i++) {
      target(i, t);
      if (clear(ox, oy, oz, t.x, t.y, t.z)) return true;
    }
  }
  return false;
}

export interface ObservationDeps {
  world: World;
  c: Components;
  config: ObservationConfig;
  clear: LineCheck;
  /** The light at a point, 0–1 (sky and sources, blocked by scenery). */
  lightAt: (p: Vec3) => number;
}

export interface ObservationCounters {
  /** Viewer–observable pairs tested this tick after the grid cull. */
  pairs: number;
  /** Lines of sight cast this tick (#48: eyes and camera points to centre, head and sides). */
  rays: number;
}

export interface Observation {
  /**
   * Make an entity observable: `range` caps how far it is seen, `height` is its centre's height,
   * `radius` and `top` how far its sides and head reach from the centre (lines of sight to them).
   */
  watch(eid: number, o: { range?: number; height: number; radius?: number; top?: number }): void;
  /** Stop tracking an entity (it left the sim or no longer cares). */
  forget(eid: number): void;
  /** Recompute every observable's observers (the `observation` system, each tick). */
  update(): void;
  /** The players (entity ids) observing an entity as of the last update: empty if none. */
  observedBy(eid: number): ReadonlySet<number>;
  /**
   * Whether any player could see the point within `range`, light or dark (the spawner: a
   * creature never appears or disappears where a screen could show it, however dim). Someone down
   * still sees theirs.
   */
  pointObserved(p: Sighted, range?: number): boolean;
  /**
   * The same for a fighter already there, by its whole hit capsule: half behind a trunk it still
   * shows, so it may not disappear yet (#400).
   */
  bodyObserved(eid: number): boolean;
  /**
   * Whether player `viewer` could see fighter `eid` now, by its hit capsule, by the same rule as
   * any observable (#465: what a crew member growls at is what its owner cannot see). Asked on
   * demand: `eid` need not be watched. Someone down still sees. False if either is gone. With
   * `halfAngle`, only within that many degrees either side of their look (#505: in the picture).
   */
  sees(viewer: number, eid: number, halfAngle?: number): boolean;
  readonly counters: ObservationCounters;
}

const NONE: ReadonlySet<number> = new Set();

export function createObservation(deps: ObservationDeps): Observation {
  const { world, c, config } = deps;
  const O = c.Observable;
  const counters: ObservationCounters = { pairs: 0, rays: 0 };
  const clear: LineCheck = (ax, ay, az, bx, by, bz) => {
    counters.rays++;
    return deps.clear(ax, ay, az, bx, by, bz);
  };
  // The grid, rebuilt each update: cell key → observables in it.
  const grid = new Map<number, number[]>();
  const key = (cx: number, cz: number) => (cx + 32768) * 65536 + (cz + 32768);

  /** Who looks: only those up hold a creature still, but whoever is down still has a screen. */
  function viewers(downToo = false): Viewer[] {
    const out: Viewer[] = [];
    for (const eid of query(world, [c.Player, c.Transform, c.Look])) {
      if (c.Player.connected[eid] !== true) continue;
      if (!downToo && !((c.Health.current[eid] ?? 1) > 0)) continue;
      const v = viewerOf(eid);
      if (v) out.push(v);
    }
    return out;
  }

  /** One connected player's eyes and look, as `viewers` gives them, or null. */
  function viewerOf(eid: number): Viewer | null {
    if (c.Player.connected[eid] !== true || c.Transform.x[eid] === undefined) return null;
    const cmd = c.PlayerInput.current[eid];
    return {
      eid,
      x: c.Transform.x[eid] as number,
      y: (c.Transform.y[eid] as number) + config.eyeHeight,
      z: c.Transform.z[eid] as number,
      // This tick's look, from the input command the player acts on this tick (player movement
      // copies it into `Look` later in the tick, after the AI has read who is watching).
      yaw: cmd?.yaw ?? c.Look.yaw[eid] ?? (c.Transform.yaw[eid] as number),
      pitch: cmd?.pitch ?? c.Look.pitch[eid] ?? 0,
    };
  }

  const shape = (eid: number): Sighted => ({
    x: c.Transform.x[eid] as number,
    y: (c.Transform.y[eid] as number) + (O.height[eid] as number),
    z: c.Transform.z[eid] as number,
    radius: O.radius[eid] ?? 0,
    top: O.top[eid] ?? 0,
  });

  /** A fighter by its hit capsule, or null if it is gone. */
  const body = (eid: number): Sighted | null => {
    const height = c.Hitbox.height[eid];
    if (height === undefined || c.Transform.x[eid] === undefined) return null;
    return {
      x: c.Transform.x[eid] as number,
      y: (c.Transform.y[eid] as number) + height * 0.6,
      z: c.Transform.z[eid] as number,
      radius: c.Hitbox.radius[eid] ?? 0,
      top: height * 0.4,
    };
  };

  return {
    counters,
    sees(viewer, eid, halfAngle) {
      const v = viewerOf(viewer);
      const at = body(eid);
      if (!v || !at) return false;
      const cone =
        halfAngle === undefined ? config : { ...config, viewHalfAngleDegrees: halfAngle };
      return observes(v, at, config.maxRange, cone, clear, deps.lightAt);
    },
    watch(eid, o) {
      if (!hasComponent(world, eid, O)) addComponent(world, eid, O);
      O.range[eid] = o.range ?? config.maxRange;
      O.height[eid] = o.height;
      O.radius[eid] = o.radius ?? 0;
      O.top[eid] = o.top ?? 0;
      O.observedBy[eid] ??= new Set();
    },
    forget(eid) {
      if (hasComponent(world, eid, O)) removeComponent(world, eid, O);
      O.observedBy[eid]?.clear();
    },
    update() {
      counters.pairs = 0;
      counters.rays = 0;
      grid.clear();
      for (const eid of query(world, [O, c.Transform])) {
        O.observedBy[eid]!.clear();
        const cx = Math.floor((c.Transform.x[eid] as number) / config.cellSize);
        const cz = Math.floor((c.Transform.z[eid] as number) / config.cellSize);
        const k = key(cx, cz);
        let cell = grid.get(k);
        if (!cell) grid.set(k, (cell = []));
        cell.push(eid);
      }
      if (grid.size === 0) return;
      // The light at each observable, asked at most once a tick.
      const light = new Map<number, number>();
      const reach = Math.ceil(config.maxRange / config.cellSize);
      for (const v of viewers()) {
        const vx = Math.floor(v.x / config.cellSize);
        const vz = Math.floor(v.z / config.cellSize);
        for (let gx = vx - reach; gx <= vx + reach; gx++) {
          for (let gz = vz - reach; gz <= vz + reach; gz++) {
            const cell = grid.get(key(gx, gz));
            if (!cell) continue;
            for (const eid of cell) {
              counters.pairs++;
              const at = shape(eid);
              const lightAt = () => {
                let l = light.get(eid);
                if (l === undefined) light.set(eid, (l = deps.lightAt(at)));
                return l;
              };
              if (observes(v, at, O.range[eid] as number, config, clear, lightAt)) {
                O.observedBy[eid]!.add(v.eid);
              }
            }
          }
        }
      }
    },
    observedBy(eid) {
      return (hasComponent(world, eid, O) && O.observedBy[eid]) || NONE;
    },
    pointObserved(p, range = config.maxRange) {
      return viewers(true).some((v) => observes(v, p, range, config, clear, () => 1));
    },
    bodyObserved(eid) {
      const at = body(eid);
      return at !== null && this.pointObserved(at);
    },
  };
}
