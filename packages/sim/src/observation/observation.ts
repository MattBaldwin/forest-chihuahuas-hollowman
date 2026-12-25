import { isInViewCone, type Vec3 } from '@fch/shared';
import { addComponent, hasComponent, query, removeComponent, type World } from 'bitecs';
import type { Components } from '../components';

/**
 * Who is looking at what (#45): per tick, the set of players who observe each observable entity.
 * Snot Meat and Bark Skins move only when no player observes them; the Scare Director uses it
 * for "gone when you look again" scares. ADR 0071.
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
};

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
 * Whether `viewer` observes the point `at` (an entity's centre), within `range` metres. `lightAt`
 * is asked only when the point is beyond the dark view range and otherwise in view.
 */
export function observes(
  viewer: Viewer,
  at: Vec3,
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
  return clear(viewer.x, viewer.y, viewer.z, at.x, at.y, at.z);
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
}

export interface Observation {
  /** Make an entity observable: `range` caps how far it is seen, `height` its centre's height. */
  watch(eid: number, o: { range?: number; height: number }): void;
  /** Stop tracking an entity (it left the sim or no longer cares). */
  forget(eid: number): void;
  /** Recompute every observable's observers (the `observation` system, each tick). */
  update(): void;
  /** The players (entity ids) observing an entity as of the last update: empty if none. */
  observedBy(eid: number): ReadonlySet<number>;
  /**
   * Whether any player could see the point within `range`, light or dark (the spawner: a
   * creature never appears where a screen could show it, however dim).
   */
  pointObserved(p: Vec3, range?: number): boolean;
  readonly counters: ObservationCounters;
}

const NONE: ReadonlySet<number> = new Set();

export function createObservation(deps: ObservationDeps): Observation {
  const { world, c, config } = deps;
  const O = c.Observable;
  const counters: ObservationCounters = { pairs: 0 };
  // The grid, rebuilt each update: cell key → observables in it.
  const grid = new Map<number, number[]>();
  const key = (cx: number, cz: number) => (cx + 32768) * 65536 + (cz + 32768);

  function viewers(): Viewer[] {
    const out: Viewer[] = [];
    for (const eid of query(world, [c.Player, c.Transform, c.Look])) {
      if (c.Player.connected[eid] !== true || !((c.Health.current[eid] ?? 1) > 0)) continue;
      const cmd = c.PlayerInput.current[eid];
      out.push({
        eid,
        x: c.Transform.x[eid] as number,
        y: (c.Transform.y[eid] as number) + config.eyeHeight,
        z: c.Transform.z[eid] as number,
        // This tick's look, from the input command the player acts on this tick (player movement
        // copies it into `Look` later in the tick, after the AI has read who is watching).
        yaw: cmd?.yaw ?? c.Look.yaw[eid] ?? (c.Transform.yaw[eid] as number),
        pitch: cmd?.pitch ?? c.Look.pitch[eid] ?? 0,
      });
    }
    return out;
  }

  const centre = (eid: number, height: number): Vec3 => ({
    x: c.Transform.x[eid] as number,
    y: (c.Transform.y[eid] as number) + height,
    z: c.Transform.z[eid] as number,
  });

  return {
    counters,
    watch(eid, o) {
      if (!hasComponent(world, eid, O)) addComponent(world, eid, O);
      O.range[eid] = o.range ?? config.maxRange;
      O.height[eid] = o.height;
      O.observedBy[eid] ??= new Set();
    },
    forget(eid) {
      if (hasComponent(world, eid, O)) removeComponent(world, eid, O);
      O.observedBy[eid]?.clear();
    },
    update() {
      counters.pairs = 0;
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
              const at = centre(eid, O.height[eid] as number);
              const lightAt = () => {
                let l = light.get(eid);
                if (l === undefined) light.set(eid, (l = deps.lightAt(at)));
                return l;
              };
              if (observes(v, at, O.range[eid] as number, config, deps.clear, lightAt)) {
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
      return viewers().some((v) => observes(v, p, range, config, deps.clear, () => 1));
    },
  };
}
