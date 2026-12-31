import { resolveText, type EnemyDef } from '@fch/content';
import {
  DAMAGE_TYPES,
  type DamageImmunity,
  type DamageType,
  type EnemyLineKind,
  type Phase,
} from '@fch/protocol';
import type { Rng } from '@fch/shared';
import { query } from 'bitecs';
import type { Components } from '../components';
import type { EventBus } from '../events';
import type { LightLineCheck } from '../light/lights';
import type { PhysicsWorld } from '../physics/physics-world';
import type { StaticPrimitive } from '../physics/static-world';
import type { SimWorld } from '../systems/types';
import {
  FLIER_STATES,
  goTo,
  provoked,
  withinLeash,
  type AiCache,
  type AiStateName,
  type AiView,
  type Brain,
  type CrewFollow,
  type FlyPoint,
} from './brain';
import type { AiConfig } from './config';
import { NavGrid, type GroundQueries } from './nav/grid';
import { FootprintIndex } from './nav/obstacles';
import { crossesKeepOut, findPath, insideKeepOut, type KeepOut, type PathPoint } from './nav/path';
import type { FireZone } from '../camp/campfire';
import { NoiseField } from './noise';
import type { Observation } from '../observation/observation';
import { combatPhase, type MoveModifiers } from '../combat/combat';
import type { Statuses } from '../status/status';
import { CHEST_HEIGHT, perceive, type Candidate, type Senses } from './perception';
import { AI_STATE_TABLE } from './states';
import { hostile, isTargetable } from './targets';

/** Light queries the AI needs (#32). */
export interface AiLight {
  levelAt(p: { x: number; y: number; z: number }, exclude?: number, clear?: LightLineCheck): number;
  sourceLevelAt(
    p: { x: number; y: number; z: number },
    exclude?: number,
    clear?: LightLineCheck,
  ): number;
}

/** The camp's caches as a thief sees them (#50: the stash). */
export interface AiCaches {
  /** Every cache, in id order. */
  list(): readonly AiCache[];
  /** The items in `cache`, one entry per stack, in slot order. */
  contents(cache: number): readonly string[];
  /** Take one `itemId` out of `cache`; whether it could. */
  take(cache: number, itemId: string): boolean;
  /** Put one `itemId` on the ground at `at` (a thief caught with it); its world item's id. */
  drop(at: { x: number; y: number; z: number }, itemId: string): number;
}

export interface AiDeps {
  readonly world: SimWorld;
  readonly c: Components;
  /** Who is looking at what (#45): holds a stalker still, keeps spawns out of view. */
  readonly observation: Observation;
  /** Status effects: an enemy's `ai.heldBy` pin it, its `disguise.droppedBy` unmask it (#48). */
  readonly statuses: Statuses;
  readonly physics: PhysicsWorld;
  readonly events: EventBus;
  readonly light: AiLight;
  /** Water, slope and bounds (worldgen), or null without a generated world (tests). */
  readonly ground: GroundQueries | null;
  /**
   * Perches in the canopy with `tag` within `radius` of (`x`, `z`), nearest first (#47: where
   * fliers sit; the generated world's tree-species perches). Absent: none anywhere.
   */
  readonly perches?: (x: number, z: number, radius: number, tag: string) => readonly FlyPoint[];
  /**
   * The camp fire's safe zone now (#52), or null while it is out or the game has no fire. A
   * creature that `fearsFire` never paths into it, and leaves it by the shortest way out.
   */
  readonly fireZone?: () => FireZone | null;
  /** The static colliders' primitives: trunks, logs, blockers, camp props (#280). */
  readonly primitives: readonly StaticPrimitive[];
  readonly rng: Rng;
  readonly config: AiConfig;
  /** Fixed timestep, seconds. */
  readonly dt: number;
  readonly phase: () => Phase;
  /** How far a fighter's swing reaches from its centre: its REACH plus its moveset's hit radius. */
  readonly strikeReach: (eid: number) => number;
  /** The caches thieves raid (#50); none without it. */
  readonly caches?: AiCaches;
  /** Take away a thief that got away (`ENEMY_ESCAPED` is already announced); else it is forgotten. */
  readonly depart?: (eid: number) => void;
}

/** An enemy's mind as tests and tools see it. */
export interface AiStateView {
  enemyId: string;
  state: AiStateName;
  target: number | null;
  awareness: Record<number, number>;
  lastKnown: PathPoint | null;
  goal: PathPoint | null;
  path: readonly PathPoint[];
  lit: number;
  /** Held still: a foe observes it (the stalker rule), or a status in its `ai.heldBy` pins it. */
  watched: boolean;
  /** Passes for its `disguise` right now (#48): not attacking and not unmasked by a status. */
  disguised: boolean;
  /** What a thief carries off (#50), or null. */
  carrying: string | null;
}

/** Things to count per tick (the cost report and its test). */
export interface AiCounters {
  perceptions: number;
  rays: number;
  pathSearches: number;
  pathNodes: number;
}

export interface AiRuntime {
  /** Start thinking for an enemy the sim has just spawned. */
  adopt(eid: number, def: EnemyDef, home: PathPoint): void;
  /**
   * A `GUARDED` enemy now fights `by` (#64: it ignored a warning, or a hit; a hit also provokes by
   * itself). Others, and foes of its own side, are left alone.
   */
  provoke(eid: number, by: number): void;
  /** Whether a `GUARDED` enemy is fighting whoever provoked it now. */
  provoked(eid: number): boolean;
  /** A provoked `GUARDED` enemy stands down at once (#64: a trial ended). */
  calm(eid: number): void;
  /**
   * Move an enemy's home to (x, z): it walks there, noticing nothing on the way, and then keeps
   * to it (#64: a wild chihuahua leading a player through the trees).
   */
  setHome(eid: number, x: number, z: number): void;
  /**
   * Make `eid` a crew member of the player `leader` (#465): its home goes with them, and it keeps
   * beside them (`FOLLOW`). Null lets it go (it stands where it is).
   */
  lead(eid: number, leader: number | null, follow: CrewFollow | null): void;
  /** The player a crew member belongs to, or null (#465). */
  leaderOf(eid: number): number | null;
  /** The foes `eid` is alert to now and may go for (#465: what a `SCOUT` shows), by id. */
  alertTo(eid: number): number[];
  /**
   * Let other enemies go after `eid` even though its type is `ignoredByEnemies`, or stop (#64:
   * the Hollowed come for a wild chihuahua a player is defending).
   */
  expose(eid: number, exposed: boolean): void;
  /** Stop thinking for it (despawned). */
  forget(eid: number): void;
  /** Whether `eid` is an AI enemy. */
  has(eid: number): boolean;
  /** Every AI enemy and its content ID, by entity (#49: clients give each its sounds). */
  enemyIds(): { entity: number; enemyId: string }[];
  /** Why blows on an AI enemy do nothing now, if they do (`UNLIT`: hurt only in light). */
  immunity(eid: number): DamageImmunity | undefined;
  /** How fast an AI enemy may turn during an attack's wind-up, radians per second (#310). */
  attackTurnRate(eid: number): number | undefined;
  /** Every AI enemy, in id order. */
  enemies(): number[];
  /** A noise enemies can hear (#44): lures (#41) and anything else that makes one. */
  emitNoise(x: number, y: number, z: number, radius: number, source: number | null): void;
  /**
   * Run `spawner` at the start of every `think` (the zone and phase spawner, #44; chihuahua
   * encounters, #64). Each one given runs, in the order given.
   */
  useSpawner(spawner: (tick: number) => void): void;
  /** Whether a player looks at the point (the stalker rule's test; the spawner uses it too). */
  watched(at: { x: number; y: number; z: number }): boolean;
  /** Before combat: perceive, answer light, decide, and press buttons (`enemy-ai` system). */
  think(tick: number): void;
  /** After combat control: steer the bodies (`enemy-movement` system). */
  move(tick: number): void;
  view(eid: number): AiStateView | undefined;
  readonly grid: NavGrid;
  /** Counters for the last tick. */
  readonly counters: AiCounters;
}

const ATTACKS = new Set(['LIGHT_ATTACK', 'HEAVY_ATTACK']);
/** The calm states a crew member (#465) keeps by its leader in instead. */
const CREW_CALM = new Set<AiStateName>(['IDLE', 'PATROL', 'INVESTIGATE']);
const NONE: readonly number[] = [];
/** Going round its leader (#465): the gap kept from their body, metres... */
const ROUND_LEADER_GAP = 0.3;
/** ...how far ahead of it they must be to be in its way, metres past that... */
const ROUND_LEADER_AHEAD = 1;
/** ...and how hard it turns aside (1: 45°). */
const ROUND_LEADER_SWING = 1.5;

const DEG = Math.PI / 180;
/** How fast a flier struck down drops to the ground, m/s (#47). */
const FALL_SPEED = 9;
/** A goal the fire keeps it from is moved this far outside the fire's keep-out, metres (#52). */
const FIRE_EDGE = 0.25;
/** A goal that moved this far since a failed search is a new goal: no backoff, metres. */
const RETRY_MOVED = 2;

/**
 * How fast an enemy's body may turn now, radians per second (#310): its own rate; slower while
 * an attack winds up (it tracks the target); not at all from the strike to the attack's end, or
 * while staggered or down (it commits, so the client never sees it snap round mid-swing).
 */
export function turnRate(
  b: { def: { ai: { turnRateDegrees: number; attackTurnRateDegrees: number } } },
  combat: { action: string; elapsed: number; attack?: { windup: number } | null } | undefined,
): number {
  if (!combat || combat.action === 'NONE' || combat.action === 'BLOCK') {
    return b.def.ai.turnRateDegrees * DEG;
  }
  if (ATTACKS.has(combat.action) && combat.attack && combat.elapsed < combat.attack.windup) {
    return b.def.ai.attackTurnRateDegrees * DEG;
  }
  if (combat.action === 'DODGE') return b.def.ai.turnRateDegrees * DEG;
  return 0;
}

/**
 * The velocity its own combat action drives it at (a dodge; a step inside a swing), or null. A held
 * enemy (watched, or pinned by a status) gets none: nothing it does moves it, not even its own
 * attack (#48: a Bark Skin strikes from where it stands).
 */
export function combatMotion(
  held: boolean,
  mods: Pick<MoveModifiers, 'overrideVx' | 'overrideVz'> | undefined,
): { x: number; z: number } | null {
  if (held || !mods || mods.overrideVx === null || mods.overrideVz === null) return null;
  return { x: mods.overrideVx, z: mods.overrideVz };
}

export function createAiRuntime(deps: AiDeps): AiRuntime {
  const { world, c, physics, config, rng } = deps;
  const { Transform, Velocity, Hitbox, Combat, Health, CombatControl, DamageResistance } = c;
  const brains = new Map<number, Brain>();
  /** Enemies other enemies may go after despite `ignoredByEnemies` (see `expose`). */
  const exposed = new Set<number>();
  const noises = new NoiseField(config.noiseTicks);
  const grid = new NavGrid({
    obstacles: new FootprintIndex(deps.primitives),
    ground: deps.ground,
    cell: config.navCell,
    chunkCells: config.navChunkCells,
    clearance: config.navClearance,
    maxSlope: config.navMaxSlope,
  });
  const pathQueue: number[] = [];
  const counters: AiCounters = { perceptions: 0, rays: 0, pathSearches: 0, pathNodes: 0 };
  const ticksIn = (seconds: number) => Math.round(seconds / deps.dt);
  let tickNow = 0;
  const spawners: ((tick: number) => void)[] = [];

  // Combat is loud: a swing carries, a landed blow carries further.
  const at = (eid: number) =>
    Transform.x[eid] === undefined
      ? null
      : {
          x: Transform.x[eid] as number,
          y: Transform.y[eid] as number,
          z: Transform.z[eid] as number,
        };
  deps.events.on('ATTACK_STARTED', (e) => {
    const p = at(e.entityId);
    if (p) noises.emit({ ...p, radius: config.noise.attack, source: e.entityId, tick: e.tick });
  });
  deps.events.on('ENTITY_DAMAGED', (e) => {
    const p = at(e.entityId);
    if (p) noises.emit({ ...p, radius: config.noise.hit, source: e.sourceId, tick: e.tick });
    // A blow provokes a `GUARDED` one at once (#64): no warning for a hit.
    const b = brains.get(e.entityId);
    if (b && e.sourceId !== null && b.def.ai.temperament === 'GUARDED') {
      provoke(b, e.sourceId, e.tick);
    }
  });

  /** A `GUARDED` one now fights `by` for its `provokedSeconds` (#64). */
  function provoke(b: Brain, by: number, tick: number): void {
    if (by === b.eid || !hostile(c, b.eid, by)) return;
    const fresh = b.provokedBy !== by || tick >= b.provokedUntil;
    b.provokedBy = by;
    b.provokedUntil = tick + ticksIn(b.def.ai.provokedSeconds);
    if (fresh) deps.events.emit({ type: 'CREATURE_PROVOKED', tick, entityId: b.eid, targetId: by });
  }

  const clear: Senses['clear'] = (ax, ay, az, bx, by, bz) => {
    counters.rays++;
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    const d = Math.hypot(dx, dy, dz);
    if (d < 1e-6) return true;
    return physics.castStaticRay(ax, ay, az, dx / d, dy / d, dz / d, d) === null;
  };

  // Every light an enemy answers or sees by is blocked by what stands in its way (#44): a trunk
  // between a flashlight and a wraith leaves the wraith in the dark.
  const light: AiLight = {
    levelAt: (p, exclude) => deps.light.levelAt(p, exclude, clear),
    sourceLevelAt: (p, exclude) => deps.light.sourceLevelAt(p, exclude, clear),
  };

  /** Who is going for whom this tick (`attackersOf`), worked out once a tick when asked. */
  const attackers = new Map<number, number[]>();
  let attackersTick = -1;
  const view: AiView = {
    get tick() {
      return tickNow;
    },
    config,
    rng,
    ticks: ticksIn,
    position: at,
    yaw: (eid) => (Transform.yaw[eid] as number | undefined) ?? 0,
    targetable: (eid) => isTargetable(c, eid),
    healthShare: (eid) => (Health.current[eid] ?? 0) / Math.max(1e-6, Health.max[eid] ?? 1),
    toBody(a, b) {
      const pa = at(a);
      const pb = at(b);
      if (!pa || !pb) return Number.POSITIVE_INFINITY;
      return Math.max(0, Math.hypot(pa.x - pb.x, pa.z - pb.z) - (Hitbox.radius[b] ?? 0));
    },
    attackReach(b) {
      // A little inside the weapon's reach, so a step back by the target does not miss.
      const weapon = deps.strikeReach(b.eid) * 0.85;
      return Math.min(weapon, b.def.ai.attackRange ?? weapon);
    },
    walkable(b, p) {
      if (!grid.walkableAt(p.x, p.z, b.def.ai.maxWadeDepth)) return false;
      if (insideKeepOut(keepOut(b), p.x, p.z)) return false;
      if (b.def.light.kind !== 'AVOID') return true;
      return (
        light.sourceLevelAt({ x: p.x, y: groundY(p.x, p.z) + 1, z: p.z }) < b.def.light.threshold
      );
    },
    perchFor(b, avoid) {
      const flight = b.def.flight;
      const home = b.home;
      const hover = {
        x: home.x,
        y: (physics.groundHeightAt(home.x, home.z) ?? 0) + (flight?.hoverHeight ?? 8),
        z: home.z,
      };
      if (!flight) return hover;
      const me = at(b.eid) ?? hover;
      const same = (a: FlyPoint, o: FlyPoint) => Math.hypot(a.x - o.x, a.y - o.y, a.z - o.z) < 0.5;
      const fire = keepOut(b);
      const ok = (p: FlyPoint) =>
        !(avoid && same(p, avoid)) && !view.shuns(b, p) && !insideKeepOut(fire, p.x, p.z);
      let best: FlyPoint | null = null;
      let bestD = Number.POSITIVE_INFINITY;
      for (const p of deps.perches?.(home.x, home.z, flight.perchRadius, flight.perchTag) ?? []) {
        if (!ok(p)) continue;
        let taken = false;
        for (const o of brains.values()) {
          if (o !== b && o.perch && same(o.perch, p)) taken = true;
        }
        if (taken) continue;
        const d = Math.hypot(p.x - me.x, p.y - me.y, p.z - me.z);
        if (d < bestD) {
          best = { x: p.x, y: p.y, z: p.z };
          bestD = d;
        }
      }
      if (best) return best;
      // Back to the same spot in the air is fine, unless it is lit.
      if (!view.shuns(b, hover)) return hover;
      // Nowhere in the canopy: a spot in the air round home, out of the light, away from `avoid`.
      const turn = rng.next() * 2 * Math.PI;
      for (let i = 0; i < 8; i++) {
        const a = turn + (i * Math.PI) / 4;
        const r = flight.perchRadius / 2;
        const x = home.x + Math.cos(a) * r;
        const z = home.z + Math.sin(a) * r;
        const spot = { x, y: (physics.groundHeightAt(x, z) ?? 0) + flight.hoverHeight, z };
        if (ok(spot)) return spot;
      }
      return hover;
    },
    shuns(b, point) {
      if (b.def.light.kind !== 'AVOID') return false;
      return light.sourceLevelAt(point, b.eid) >= b.def.light.threshold;
    },
    keepOut: (b) => keepOut(b),
    announceDive(b, target) {
      const p = at(b.eid);
      if (!p) return;
      deps.events.emit({
        type: 'ENEMY_DIVED',
        tick: tickNow,
        entityId: b.eid,
        targetId: target,
        x: p.x,
        y: p.y,
        z: p.z,
        scare: true,
      });
    },
    walkablePointNear(b, around, radius) {
      const avoid = b.def.light.kind === 'AVOID' ? b.def.light.threshold : null;
      for (let i = 0; i < 8; i++) {
        const angle = rng.next() * 2 * Math.PI;
        const r = radius * Math.sqrt(rng.next());
        const x = around.x + Math.cos(angle) * r;
        const z = around.z + Math.sin(angle) * r;
        if (!grid.walkableAt(x, z, b.def.ai.maxWadeDepth)) continue;
        if (avoid !== null && light.sourceLevelAt({ x, y: groundY(x, z) + 1, z }) >= avoid)
          continue;
        return { x, z };
      }
      return null;
    },
    free: (eid) => Combat.state[eid]?.action === 'NONE',
    raidable: () =>
      (deps.caches?.list() ?? []).filter((cache) => deps.caches!.contents(cache.id).length > 0),
    steal(b, cache) {
      const caches = deps.caches;
      const thief = b.def.ai.thief;
      if (!caches || !thief) return null;
      const held = caches.contents(cache.id);
      const itemId = thief.prefers.find((id) => held.includes(id)) ?? held[0];
      if (itemId === undefined || !caches.take(cache.id, itemId)) return null;
      const p = at(b.eid) ?? { ...cache.at };
      deps.events.emit({
        type: 'ENEMY_STOLE',
        tick: tickNow,
        entityId: b.eid,
        itemId,
        cacheId: cache.id,
        at: { x: p.x, y: p.y, z: p.z },
      });
      say(b, 'STEAL');
      return itemId;
    },
    hideout(b, from, distance) {
      const me = at(b.eid);
      if (!me) return null;
      let dx = me.x - from.x;
      let dz = me.z - from.z;
      const len = Math.hypot(dx, dz);
      const away = len < 1e-3 ? rng.next() * 2 * Math.PI : Math.atan2(dz, dx);
      let best: PathPoint | null = null;
      let bestLevel = Number.POSITIVE_INFINITY;
      // A fan of spots the far side of `from`, past `distance`: the darkest one it can stand in.
      for (let i = 0; i < 9; i++) {
        const angle = away + ((i - 4) / 4) * (Math.PI / 3);
        const r = distance * (1 + 0.25 * rng.next());
        dx = Math.cos(angle);
        dz = Math.sin(angle);
        const spot = view.walkablePointNear(b, { x: from.x + dx * r, z: from.z + dz * r }, 3);
        if (!spot || Math.hypot(spot.x - from.x, spot.z - from.z) < distance) continue;
        const level = light.sourceLevelAt({ x: spot.x, y: groundY(spot.x, spot.z) + 1, z: spot.z });
        if (level < bestLevel) {
          best = spot;
          bestLevel = level;
        }
      }
      return best;
    },
    attackersOf(eid) {
      if (attackersTick !== tickNow) {
        attackersTick = tickNow;
        attackers.clear();
        for (const o of brains.values()) {
          if (o.target === null || (o.state !== 'CHASE' && o.state !== 'ATTACK')) continue;
          if (Combat.state[o.eid]?.action === 'DEFEATED') continue;
          const list = attackers.get(o.target);
          if (list) list.push(o.eid);
          else attackers.set(o.target, [o.eid]);
        }
      }
      return attackers.get(eid) ?? NONE;
    },
    isThreat(b, eid) {
      return hostile(c, b.eid, eid) && brains.get(eid)?.def.ai.ignoredByEnemies !== true;
    },
    depart(b) {
      if (b.carrying === null || departing.includes(b.eid)) return;
      const p = at(b.eid) as { x: number; y: number; z: number };
      deps.events.emit({
        type: 'ENEMY_ESCAPED',
        tick: tickNow,
        entityId: b.eid,
        itemId: b.carrying,
        at: { x: p.x, y: p.y, z: p.z },
      });
      // Gone with it: announced once, and nothing left to drop when it is taken away.
      b.carrying = null;
      departing.push(b.eid);
    },
  };

  /** Thieves gone this tick: taken away after everyone has thought. */
  const departing: number[] = [];

  /**
   * A thief lets go of what it carries (#50), at its feet: a world item anyone can pick up. The
   * one way an item leaves a thief other than an announced escape, so nothing ever vanishes:
   * caught, killed, or taken out of the world (despawned at dawn or out of sight).
   */
  function dropCarried(b: Brain, p: { x: number; y: number; z: number }, by: number | null): void {
    if (b.carrying === null) return;
    const itemId = b.carrying;
    b.carrying = null;
    const itemEntityId = deps.caches?.drop(p, itemId) ?? -1;
    deps.events.emit({
      type: 'ENEMY_DROPPED_LOOT',
      tick: tickNow,
      entityId: b.eid,
      itemId,
      itemEntityId,
      by,
      at: { x: p.x, y: p.y, z: p.z },
    });
  }

  /** A thief says one of its `kind` lines, if it has any (#50): a speech bubble. */
  function say(b: Brain, kind: EnemyLineKind): void {
    const lines = b.def.ai.thief?.lines;
    const group = kind === 'SNEAK' ? lines?.sneak : kind === 'STEAL' ? lines?.steal : lines?.caught;
    if (!group || group.length === 0) return;
    const line = group[Math.floor(rng.next() * group.length)] ?? group[0];
    const p = at(b.eid);
    if (!line || !p) return;
    deps.events.emit({
      type: 'ENEMY_SPOKE',
      tick: tickNow,
      entityId: b.eid,
      kind,
      text: resolveText(line),
      at: { x: p.x, y: p.y + b.def.body.height, z: p.z },
    });
  }

  /**
   * A thief is caught (#50) when a foe's body comes within its `contactRadius`, or a blow lands
   * on it: it drops what it carries at its feet (a world item anyone can pick up) and flees from
   * whoever caught it. Held or not: being looked at does not save it from a hand on its collar.
   */
  function caughtThief(
    b: Brain,
    p: { x: number; y: number; z: number },
    fighters: readonly Candidate[],
  ): AiStateName | undefined {
    const thief = b.def.ai.thief;
    if (!thief) return undefined;
    const health = Health.current[b.eid] ?? 0;
    const hurt = health < b.healthWas;
    b.healthWas = health;
    let by: number | null = null;
    let byDistance = Number.POSITIVE_INFINITY;
    for (const f of fighters) {
      if (f.eid === b.eid || !hostile(c, b.eid, f.eid)) continue;
      const d = Math.max(0, Math.hypot(f.x - p.x, f.z - p.z) - (Hitbox.radius[f.eid] ?? 0));
      if (d < byDistance) {
        byDistance = d;
        by = f.eid;
      }
    }
    const touched = by !== null && byDistance <= thief.contactRadius;
    if (!touched && !hurt) return undefined;
    if (b.carrying === null && (b.state === 'FLEE' || !touched)) return undefined;
    const threat = by !== null ? at(by) : null;
    b.fleeFrom = threat ? { x: threat.x, z: threat.z } : { x: p.x, z: p.z };
    b.raid = null;
    b.raidReadyAt = tickNow + ticksIn(thief.raidCooldownSeconds);
    dropCarried(b, p, touched ? by : null);
    say(b, 'CAUGHT');
    // Cornered a moment ago (#393): it lets go of what it carried, and stays.
    return tickNow >= b.fleeAgainAt ? 'FLEE' : undefined;
  }

  function groundY(x: number, z: number): number {
    return physics.groundHeightAt(x, z) ?? 0;
  }

  function enter(b: Brain, wanted: AiStateName): void {
    // A flier (#47) only perches, dives and climbs: running from something is climbing away,
    // and anything a walker would do, it does from its perch.
    let state = wanted;
    if (b.def.flight && !FLIER_STATES.has(state)) state = state === 'FLEE' ? 'RETREAT' : 'PERCH';
    // A crew member (#465) never idles, patrols or goes looking about: it keeps by its leader.
    if (b.leader !== null && CREW_CALM.has(state)) state = 'FOLLOW';
    if (b.def.flight && state === b.state) return;
    const from = b.state;
    b.state = state;
    b.enteredAt = tickNow;
    AI_STATE_TABLE[state].enter?.(b, view);
    if (state === 'IDLE' || state === 'PATROL') b.called = false;
    if (state === 'CHASE' && from !== 'CHASE' && from !== 'ATTACK') {
      if (!shriek(b)) callPack(b);
    }
  }

  /**
   * A shrieker giving chase (#49) shrieks, if its cooldown is over: it calls its faction within
   * the shriek's radius (as `callPack` does, wider), makes a noise anything nearby can hear, and
   * tells the players within the radius (`ENEMY_SHRIEKED`, the Dread hook). Whether it did.
   */
  function shriek(b: Brain): boolean {
    const cry = b.def.ai.shriek;
    const target = b.target;
    if (!cry || target === null || b.called || tickNow < b.shriekReadyAt) return false;
    const me = at(b.eid);
    if (!me) return false;
    b.shriekReadyAt = tickNow + ticksIn(cry.cooldownSeconds);
    const alerted = callPack(b, Math.max(cry.radius, b.def.ai.alertRadius), false);
    if (cry.noiseRadius > 0) {
      noises.emit({ ...me, radius: cry.noiseRadius, source: b.eid, tick: tickNow });
    }
    const heardBy: number[] = [];
    for (const eid of query(world, [c.Player, Transform])) {
      if (c.Player.connected[eid] !== true) continue;
      const p = at(eid) as { x: number; y: number; z: number };
      if (Math.hypot(p.x - me.x, p.z - me.z) <= cry.radius) heardBy.push(eid);
    }
    deps.events.emit({
      type: 'ENEMY_SHRIEKED',
      tick: tickNow,
      entityId: b.eid,
      targetId: target,
      x: me.x,
      y: me.y,
      z: me.z,
      radius: cry.radius,
      dread: cry.dread,
      alerted,
      heardBy: heardBy.sort((x, y) => x - y),
    });
    return true;
  }

  /**
   * A creature that just gave chase calls the others of its faction within its `alertRadius`
   * (#46): each one still calm, up and able to go after the target learns where it is, as sure
   * as if it had seen it, and gives chase on its own turn. Those it called do not call further.
   */
  function callPack(b: Brain, radius = b.def.ai.alertRadius, announce = true): number[] {
    const target = b.target;
    if (radius <= 0 || target === null || b.called) return [];
    const me = at(b.eid);
    const there = at(target);
    if (!me || !there) return [];
    const alerted: number[] = [];
    for (const o of brains.values()) {
      if (o === b || Combat.faction[o.eid] !== Combat.faction[b.eid]) continue;
      if (o.state === 'CHASE' || o.state === 'ATTACK' || o.state === 'STUNNED') continue;
      if (o.state === 'FLEE' || Combat.state[o.eid]?.action === 'DEFEATED') continue;
      const p = at(o.eid);
      if (!p || Math.hypot(p.x - me.x, p.z - me.z) > radius) continue;
      if (!hostile(c, o.eid, target) || !withinLeash(o, there)) continue;
      o.awareness.set(target, Math.max(o.awareness.get(target) ?? 0, config.alertAwareness));
      o.lastKnown = { x: there.x, z: there.z };
      o.lastKnownAt = tickNow;
      o.seenAt = tickNow;
      o.returning = false;
      o.called = true;
      alerted.push(o.eid);
    }
    if (announce && alerted.length > 0) {
      deps.events.emit({
        type: 'ENEMY_ALERTED',
        tick: tickNow,
        entityId: b.eid,
        targetId: target,
        alerted,
      });
    }
    return alerted;
  }

  /** Hostile, targetable fighters, gathered once a tick for every enemy's perception. */
  function candidatesFor(b: Brain, all: readonly Candidate[]): Candidate[] {
    // A crew member (#465) never takes on one enemies leave be (a wild chihuahua), even one the
    // Hollowed are let at (a DEFEND trial): it is there to be won.
    const crew = b.leader !== null;
    return all.filter(
      (t) =>
        t.eid !== b.eid &&
        hostile(c, b.eid, t.eid) &&
        (brains.get(t.eid)?.def.ai.ignoredByEnemies !== true || (!crew && exposed.has(t.eid))),
    );
  }

  function gatherFighters(): Candidate[] {
    const out: Candidate[] = [];
    for (const eid of query(world, [Combat, Health, Transform, Hitbox])) {
      if (!isTargetable(c, eid)) continue;
      out.push({
        eid,
        x: Transform.x[eid] as number,
        y: Transform.y[eid] as number,
        z: Transform.z[eid] as number,
        height: Hitbox.height[eid] as number,
      });
    }
    return out.sort((a, b) => a.eid - b.eid);
  }

  /** Sprinting players make noise every tick they sprint. */
  function sprintNoises(tick: number): void {
    for (const eid of query(world, [c.Player, c.Mover, Transform])) {
      if (c.Mover.mode[eid] !== 'SPRINT' || c.Player.connected[eid] !== true) continue;
      const p = at(eid) as { x: number; y: number; z: number };
      noises.emit({ ...p, radius: config.noise.sprint, source: eid, tick });
    }
  }

  /** The side light comes from: the brightest of eight points around it. */
  function brightestSide(b: Brain, p: { x: number; y: number; z: number }): PathPoint {
    let best = { x: p.x, z: p.z };
    let bestLevel = -1;
    const y = p.y + b.def.body.height * CHEST_HEIGHT;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * 2 * Math.PI;
      const x = p.x + Math.cos(a) * 2;
      const z = p.z + Math.sin(a) * 2;
      const level = light.sourceLevelAt({ x, y, z }, b.eid);
      if (level > bestLevel) {
        bestLevel = level;
        best = { x, z };
      }
    }
    return best;
  }

  /** Light first: it overrides what the enemy was doing. */
  function answerLight(b: Brain, p: { x: number; y: number; z: number }): AiStateName | undefined {
    const response = b.def.light;
    if (response.kind === 'NONE') return undefined;
    b.lit = light.sourceLevelAt(
      { x: p.x, y: p.y + b.def.body.height * CHEST_HEIGHT, z: p.z },
      b.eid,
    );
    switch (response.kind) {
      case 'STUNNED_BY':
        if (b.lit >= response.threshold && tickNow >= b.stunReadyAt && b.state !== 'STUNNED') {
          b.until = tickNow + ticksIn(response.stunMs / 1000);
          b.stunReadyAt = b.until + ticksIn(response.cooldownMs / 1000);
          return 'STUNNED';
        }
        return undefined;
      case 'AVOID':
        if (b.lit >= response.threshold && b.state !== 'FLEE' && tickNow >= b.fleeAgainAt) {
          b.fleeFrom = brightestSide(b, p);
          return 'FLEE';
        }
        return undefined;
      case 'VULNERABLE_ONLY_IN': {
        // Blows land, but do nothing, outside the light: the combat core reads resistances.
        const lit = b.lit >= response.threshold;
        const resist = DamageResistance.resist[b.eid] as Record<DamageType, number>;
        for (const type of DAMAGE_TYPES) resist[type] = lit ? (b.def.resist[type] ?? 0) : 1;
        return undefined;
      }
    }
  }

  /**
   * A foe within a taunting crew member's reach (#465) goes for it rather than anyone else: the
   * nearest such taunter, while it is up. Not a `GUARDED` one (a wild chihuahua fights only what
   * provoked it), and never another crew member.
   */
  function taunted(
    b: Brain,
    p: { x: number; z: number },
    taunters: readonly { eid: number; x: number; z: number; radius: number }[],
  ): void {
    b.tauntedBy = null;
    if (b.leader !== null || b.def.ai.temperament === 'GUARDED') return;
    let best = Number.POSITIVE_INFINITY;
    for (const t of taunters) {
      if (!hostile(c, b.eid, t.eid)) continue;
      const d = Math.hypot(t.x - p.x, t.z - p.z);
      if (d <= t.radius && d < best) {
        best = d;
        b.tauntedBy = t.eid;
      }
    }
    const t = b.tauntedBy;
    if (t === null) return;
    b.awareness.set(t, Math.max(b.awareness.get(t) ?? 0, config.alertAwareness));
    if (b.target !== null && b.target !== t && (b.state === 'CHASE' || b.state === 'ATTACK')) {
      const there = at(t) as { x: number; z: number };
      b.target = t;
      b.lastKnown = { x: there.x, z: there.z };
      b.lastKnownAt = tickNow;
      b.seenAt = tickNow;
    }
  }

  /**
   * A revealing crew member (#465: a `SCOUT`) shares every foe it is alert to with the rest of its
   * leader's crew, as sure as if they had seen it.
   */
  function reveal(b: Brain): void {
    for (const [foe, a] of b.awareness) {
      if (a < config.alertAwareness || !isTargetable(c, foe)) continue;
      const there = at(foe);
      if (!there) continue;
      for (const o of brains.values()) {
        if (o === b || o.leader !== b.leader) continue;
        o.awareness.set(foe, Math.max(o.awareness.get(foe) ?? 0, config.alertAwareness));
      }
    }
  }

  /**
   * A crew member fighting (#465) keeps sight of its foe while it is near its leader (it fights at
   * their side, not by stealth), and breaks off below its role's `breakOffBelowHealth`.
   */
  function crewFight(b: Brain): void {
    if (b.state !== 'CHASE' && b.state !== 'ATTACK') return;
    const t = b.target;
    const floor = b.follow?.tactic.breakOffBelowHealth ?? 0;
    if (t === null || (floor > 0 && view.healthShare(b.eid) < floor)) {
      b.target = null;
      enter(b, 'FOLLOW');
      return;
    }
    const there = at(t);
    if (there && withinLeash(b, there)) {
      b.seenAt = tickNow;
      b.lastKnown = { x: there.x, z: there.z };
      b.lastKnownAt = tickNow;
    }
  }

  function think(tick: number): void {
    tickNow = tick;
    counters.perceptions = 0;
    counters.rays = 0;
    counters.pathSearches = 0;
    counters.pathNodes = 0;
    noises.expire(tick);
    for (const spawner of spawners) spawner(tick);
    if (brains.size === 0) return;
    sprintNoises(tick);
    const fighters = gatherFighters();
    const every = Math.max(1, config.perceptionEveryTicks);
    const senses = {
      tick,
      interval: every * deps.dt,
      candidates: [] as Candidate[],
      noises,
      noiseAwareness: config.noiseAwareness,
      levelAt: (x: number, y: number, z: number) => light.levelAt({ x, y, z }),
      clear,
      sameSide: (a: number, b: number) =>
        Combat.faction[a] !== undefined && Combat.faction[a] === Combat.faction[b],
    };

    // Crew members taunting (#465: a `GUARDIAN`): where they stand, and how far it reaches.
    const taunters: { eid: number; x: number; z: number; radius: number }[] = [];
    for (const b of brains.values()) {
      const taunt = b.follow?.tactic.taunt;
      const p = taunt ? at(b.eid) : null;
      if (taunt && p && isTargetable(c, b.eid)) {
        taunters.push({ eid: b.eid, x: p.x, z: p.z, radius: taunt.radius });
      }
    }

    for (const b of brains.values()) {
      const p = at(b.eid);
      if (!p) continue;
      CombatControl.buttons[b.eid] = 0;
      // A crew member's home is wherever its leader is (#465): its leash goes with them.
      const lead = b.leader === null ? null : at(b.leader);
      if (lead) b.home = { x: lead.x, z: lead.z };
      if (Combat.state[b.eid]?.action === 'DEFEATED') {
        // A thief struck down (#50) drops what it carries, even to a killing blow.
        dropCarried(b, p, null);
        goTo(b, null, 'STOP');
        b.face = null;
        continue;
      }
      if ((tick + b.eid) % every === 0) {
        counters.perceptions++;
        senses.candidates = candidatesFor(b, fighters);
        perceive(b, { ...p, yaw: Transform.yaw[b.eid] as number }, senses);
        taunted(b, p, taunters);
        if (b.follow?.tactic.reveal) reveal(b);
      }
      if (b.leader !== null) crewFight(b);
      // Held still, decided afresh every tick. A stalker is held while the observation system saw
      // a foe observe it this tick (#45): its own side's gaze does not count. Any enemy is held
      // while a status in its `heldBy` is on it (#48: revealed).
      b.watched = false;
      if (b.def.ai.movesOnlyWhenUnseen) {
        for (const w of deps.observation.observedBy(b.eid)) {
          if (hostile(c, b.eid, w)) {
            b.watched = true;
            break;
          }
        }
      }
      if (!b.watched && b.def.ai.heldBy.length > 0) {
        b.watched = deps.statuses.any(b.eid, b.def.ai.heldBy);
      }
      // A thief caught (#50) drops what it carries and runs, before anything else.
      let next = caughtThief(b, p, fighters) ?? answerLight(b, p);
      // A `GUARDED` one fights only while provoked (#64): when that ends, it goes home.
      if (
        !next &&
        b.def.ai.temperament === 'GUARDED' &&
        (b.state === 'CHASE' || b.state === 'ATTACK') &&
        !provoked(b, view)
      ) {
        b.target = null;
        b.provokedBy = null;
        b.returning = true;
        next = 'PATROL';
      }
      if (
        !next &&
        b.def.ai.fleeBelowHealth > 0 &&
        b.state !== 'FLEE' &&
        b.state !== 'STUNNED' &&
        tickNow >= b.fleeAgainAt &&
        view.healthShare(b.eid) <= b.def.ai.fleeBelowHealth
      ) {
        const threat = b.target !== null ? at(b.target) : null;
        b.fleeFrom = threat ? { x: threat.x, z: threat.z } : (b.lastKnown ?? { x: p.x, z: p.z });
        next = 'FLEE';
      }
      if (next) enter(b, next);
      // A thief slithering on after being watched (#50) says so, now and then.
      const thief = b.def.ai.thief;
      if (thief && b.wasWatched && !b.watched && (b.state === 'STEAL' || b.state === 'ESCAPE')) {
        if (tick >= b.sneakLineAt) {
          say(b, 'SNEAK');
          b.sneakLineAt = tick + ticksIn(thief.sneakLineSeconds);
        }
      }
      b.wasWatched = b.watched;
      // A held enemy still perceives, but neither moves nor acts. One that strikes while held
      // (#48) keeps thinking, so it picks its target and attacks whoever walks within reach; its
      // movement stays held (the steering below never moves a held body).
      if (b.watched && !b.def.ai.strikesWhileHeld) continue;
      const after = AI_STATE_TABLE[b.state].tick(b, view);
      if (after && after !== b.state) enter(b, after);
      // Inside the camp fire's keep-out it starts no blow (#52): it is there only because the fire
      // grew over it, and it strikes no one from there.
      const fire = keepOut(b);
      CombatControl.buttons[b.eid] = fire && insideKeepOut(fire, p.x, p.z) ? 0 : b.buttons;
      b.buttons = 0;
      CombatControl.yaw[b.eid] = aimYaw(b, p);
    }

    // Thieves that got away are gone.
    for (const eid of departing.splice(0)) {
      if (deps.depart) deps.depart(eid);
      else runtime.forget(eid);
    }

    // Path searches, oldest request first, within the budget.
    while (counters.pathSearches < config.maxPathSearchesPerTick && pathQueue.length > 0) {
      const eid = pathQueue.shift() as number;
      const b = brains.get(eid);
      const p = at(eid);
      if (!b || !p || !b.goal) {
        if (b) b.pathQueued = false;
        continue;
      }
      b.pathQueued = false;
      counters.pathSearches++;
      const found = findPath(
        grid,
        p,
        b.goal,
        b.def.ai.maxWadeDepth,
        config.maxPathNodes,
        keepOut(b),
      );
      counters.pathNodes += found?.expanded ?? 0;
      b.pathGoal = { ...b.goal };
      b.pathAt = tick;
      if (found?.complete) {
        b.pathFails = 0;
        b.failedGoal = null;
      } else {
        // Back off: 0.5 s, 1 s, 2 s, ... up to the cap, while the goal stays where it was.
        b.pathFails++;
        b.failedGoal = { ...b.goal };
        const wait = Math.min(
          config.pathRetryMaxSeconds,
          config.pathRetrySeconds * 2 ** (b.pathFails - 1),
        );
        b.pathRetryAt = tick + ticksIn(wait);
      }
      if (!found || (!found.complete && found.points.length === 0)) {
        b.path = [];
        b.blocked = true;
      } else {
        b.path = found.points;
        if (!found.complete) b.blocked = found.points.length === 0;
      }
    }
  }

  /** Where it aims a swing: at what it faces, else straight ahead. */
  function aimYaw(b: Brain, p: { x: number; z: number }): number {
    if (!b.face) return Transform.yaw[b.eid] as number;
    return Math.atan2(-(b.face.x - p.x), -(b.face.z - p.z));
  }

  function requestPath(b: Brain): void {
    if (b.pathQueued) return;
    // Backing off from a goal it could not reach, unless the goal has since moved.
    if (
      tickNow < b.pathRetryAt &&
      b.failedGoal &&
      b.goal &&
      Math.hypot(b.goal.x - b.failedGoal.x, b.goal.z - b.failedGoal.z) <= RETRY_MOVED
    ) {
      return;
    }
    b.pathQueued = true;
    pathQueue.push(b.eid);
  }

  /** Where each standing enemy is, bucketed by 4 m cells, for separation. */
  const crowd = new Map<number, number[]>();
  const CROWD_CELL = 4;
  const crowdKey = (x: number, z: number) =>
    Math.floor(x / CROWD_CELL) * 73856093 + Math.floor(z / CROWD_CELL) * 19349663;

  /** The push away from enemies closer than the gap, as a velocity. */
  /**
   * The way a crew member heads (unit `ux`, `uz`), bent round its leader when they stand just ahead
   * in its way (#465): it steps to the side they are not on (by its id when dead ahead).
   */
  function roundLeader(
    b: Brain,
    p: { x: number; z: number },
    ux: number,
    uz: number,
  ): { x: number; z: number } {
    const lead = b.leader === null ? null : at(b.leader);
    if (!lead) return { x: ux, z: uz };
    const lx = lead.x - p.x;
    const lz = lead.z - p.z;
    const ahead = lx * ux + lz * uz;
    // Left of its heading is (-uz, ux).
    const left = -lx * uz + lz * ux;
    const room =
      (Hitbox.radius[b.leader as number] ?? 0) + (Hitbox.radius[b.eid] ?? 0) + ROUND_LEADER_GAP;
    if (ahead <= 0 || ahead > room + ROUND_LEADER_AHEAD || Math.abs(left) >= room) {
      return { x: ux, z: uz };
    }
    const away = left > 0 || (left === 0 && b.eid % 2 === 0) ? -1 : 1;
    const x = ux + away * -uz * ROUND_LEADER_SWING;
    const z = uz + away * ux * ROUND_LEADER_SWING;
    const m = Math.hypot(x, z);
    return { x: x / m, z: z / m };
  }

  function separation(eid: number, p: { x: number; z: number }): { x: number; z: number } {
    let px = 0;
    let pz = 0;
    const r = Hitbox.radius[eid] ?? 0;
    const cx = Math.floor(p.x / CROWD_CELL);
    const cz = Math.floor(p.z / CROWD_CELL);
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        const cell = crowd.get((cx + i) * 73856093 + (cz + j) * 19349663);
        if (!cell) continue;
        for (const other of cell) {
          if (other === eid) continue;
          const dx = p.x - (Transform.x[other] as number);
          const dz = p.z - (Transform.z[other] as number);
          const want = r + (Hitbox.radius[other] ?? 0) + config.separationGap;
          const d2 = dx * dx + dz * dz;
          if (d2 >= want * want) continue;
          const d = Math.sqrt(d2);
          // Exactly on top of each other: part by entity id, the same on every run.
          const ux = d > 1e-4 ? dx / d : eid < other ? 1 : -1;
          const uz = d > 1e-4 ? dz / d : 0;
          const share = (want - d) / want;
          px += ux * share;
          pz += uz * share;
        }
      }
    }
    const m = Math.hypot(px, pz);
    const k = m > 1 ? config.separationSpeed / m : config.separationSpeed;
    return { x: px * k, z: pz * k };
  }

  /**
   * Pull a swing `eid` has under way, wind-up or strike, before it lands (#52: nothing strikes
   * from inside the fire's keep-out). Its recovery, if any, is skipped too; nothing else changes.
   */
  function pullBlow(eid: number): void {
    const c = Combat.state[eid];
    if (!c) return;
    const phase = combatPhase(c);
    if (phase !== 'WINDUP' && phase !== 'ACTIVE') return;
    c.action = 'NONE';
    c.attack = null;
    c.elapsed = 0;
    c.buffered = null;
    c.bufferLeft = 0;
  }

  /** The fire's keep-out for `b` (#52): its safe zone grown by `b`'s body, or null. */
  function keepOut(b: Brain): KeepOut | null {
    if (!b.def.fearsFire) return null;
    const zone = deps.fireZone?.() ?? null;
    if (!zone || zone.radius <= 0) return null;
    return { x: zone.x, z: zone.z, r: zone.radius + b.def.body.radius };
  }

  /** The point just outside `out` nearest `p` (straight out from the centre; from `from` if `p`
   * is the centre itself). */
  function edgeOf(out: KeepOut, p: PathPoint, from: PathPoint): PathPoint {
    let dx = p.x - out.x;
    let dz = p.z - out.z;
    let d = Math.hypot(dx, dz);
    if (d < 1e-3) {
      dx = from.x - out.x;
      dz = from.z - out.z;
      d = Math.hypot(dx, dz);
      if (d < 1e-3) {
        dx = 1;
        dz = 0;
        d = 1;
      }
    }
    const r = out.r + FIRE_EDGE;
    return { x: out.x + (dx / d) * r, z: out.z + (dz / d) * r };
  }

  /**
   * Inside the fire's keep-out (it grew round it, or it was there when the fire was lit): it runs
   * straight out, the shortest way, and nothing else (#52). Whatever it carries, it keeps.
   */
  function leaveFire(b: Brain, p: { x: number; z: number }, out: KeepOut, factor: number): void {
    const eid = b.eid;
    const exit = edgeOf(out, p, b.home);
    const dx = exit.x - p.x;
    const dz = exit.z - p.z;
    const d = Math.hypot(dx, dz);
    const speed = b.def.runSpeed * factor;
    const vx = d > 1e-6 ? (dx / d) * speed : 0;
    const vz = d > 1e-6 ? (dz / d) * speed : 0;
    Velocity.x[eid] = vx;
    Velocity.z[eid] = vz;
    b.path = [];
    b.pathGoal = null;
    b.stuckAt = { x: p.x, z: p.z };
    b.stuckSince = tickNow;
    b.stuckTimes = 0;
    if (vx !== 0 || vz !== 0) Transform.yaw[eid] = Math.atan2(-vx, -vz);
    CombatControl.moveX[eid] = 0;
    CombatControl.moveY[eid] = vx !== 0 || vz !== 0 ? 1 : 0;
  }

  /**
   * A flier (#47) has no feet and no path: it flies straight at `flyTo`, over everything, at
   * `flySpeed`, never below the ground. Held (a status, a blow's stagger) it hangs where it is;
   * struck down, it drops to the ground.
   */
  function fly(
    b: Brain,
    p: { x: number; y: number; z: number },
    down: boolean,
    out: KeepOut | null,
  ): void {
    const eid = b.eid;
    const ground = physics.groundHeightAt(p.x, p.z) ?? 0;
    let vx = 0;
    let vy = 0;
    let vz = 0;
    // Inside the fire's keep-out (#52): straight out, level, at its flying speed.
    const exit = out ? edgeOf(out, p, b.home) : null;
    const to = down
      ? { x: p.x, y: ground, z: p.z }
      : exit
        ? { x: exit.x, y: p.y, z: exit.z }
        : b.flyTo;
    const speed = down ? FALL_SPEED : exit ? (b.def.flight?.flySpeed ?? b.flySpeed) : b.flySpeed;
    const held = !down && !exit && (b.watched || b.state === 'STUNNED' || b.attacking);
    if (to && !held) {
      const dx = to.x - p.x;
      const dy = to.y - p.y;
      const dz = to.z - p.z;
      const d = Math.hypot(dx, dy, dz);
      if (d > 1e-6) {
        const step = Math.min(d, speed * deps.dt);
        vx = (dx / d) * (step / deps.dt);
        vy = (dy / d) * (step / deps.dt);
        vz = (dz / d) * (step / deps.dt);
      }
    }
    Transform.x[eid] = p.x + vx * deps.dt;
    Transform.z[eid] = p.z + vz * deps.dt;
    const below = physics.groundHeightAt(Transform.x[eid] as number, Transform.z[eid] as number);
    Transform.y[eid] = Math.max(below ?? ground, p.y + vy * deps.dt);
    Velocity.x[eid] = vx;
    Velocity.y[eid] = vy;
    Velocity.z[eid] = vz;
    const want = b.face ? aimYaw(b, p) : Math.hypot(vx, vz) > 0.1 ? Math.atan2(-vx, -vz) : null;
    if (want !== null && !down) Transform.yaw[eid] = want;
    CombatControl.moveX[eid] = 0;
    CombatControl.moveY[eid] = 0;
  }

  function move(tick: number): void {
    crowd.clear();
    for (const b of brains.values()) {
      if (Combat.state[b.eid]?.action === 'DEFEATED') continue;
      const x = Transform.x[b.eid];
      const z = Transform.z[b.eid];
      if (x === undefined || z === undefined) continue;
      const key = crowdKey(x, z);
      const cell = crowd.get(key);
      if (cell) cell.push(b.eid);
      else crowd.set(key, [b.eid]);
    }
    for (const b of brains.values()) {
      const eid = b.eid;
      const p = at(eid);
      if (!p) continue;
      const combat = Combat.state[eid];
      const mods = Combat.moves[eid];
      // Attacks: their end starts the pause before the next one.
      const attacking = combat !== undefined && ATTACKS.has(combat.action);
      if (b.attacking && !attacking) {
        b.attackReadyAt = tick + ticksIn(b.def.ai.attackCooldownMs / 1000);
      }
      b.attacking = attacking;

      // The campfire rule (#52): inside the fire's keep-out, the shortest way out, whatever it
      // was doing; a goal inside is moved to the edge, and the state hears it was blocked.
      const out = keepOut(b);
      const inside = out !== null && insideKeepOut(out, p.x, p.z);
      // Nor lands one it had started: the swing is pulled before any blow is dealt this tick.
      if (inside) pullBlow(eid);
      // Held (watched, or pinned by a status) it stays frozen where it is, fire or not; the moment
      // it is free it walks out (the stalker rule wins: it never entered, the fire grew over it).
      const leaving = inside && !b.watched;
      if (out && !inside && b.goal && insideKeepOut(out, b.goal.x, b.goal.z)) {
        b.goal = edgeOf(out, b.goal, p);
        b.blocked = true;
        b.path = [];
        b.pathGoal = null;
      }

      if (b.def.flight) {
        fly(b, p, combat?.action === 'DEFEATED', leaving ? out : null);
        continue;
      }
      if (leaving && out && combat?.action !== 'DEFEATED') {
        leaveFire(b, p, out, mods?.speedFactor ?? 1);
        continue;
      }
      let vx = 0;
      let vz = 0;
      let heading: number | null = null;
      const still =
        !b.goal ||
        b.pace === 'STOP' ||
        b.watched ||
        b.state === 'STUNNED' ||
        combat?.action === 'DEFEATED';
      if (!still && b.goal) {
        const maxWade = b.def.ai.maxWadeDepth;
        // A path is stale once the goal has drifted from the one it was found for.
        if (
          b.pathGoal &&
          Math.hypot(b.goal.x - b.pathGoal.x, b.goal.z - b.pathGoal.z) > 2 &&
          tick - b.pathAt >= ticksIn(config.repathSeconds)
        ) {
          b.path = [];
          b.pathGoal = null;
        }
        while (
          b.path.length > 0 &&
          Math.hypot((b.path[0] as PathPoint).x - p.x, (b.path[0] as PathPoint).z - p.z) <=
            config.arriveDistance
        ) {
          b.path.shift();
        }
        const wp: PathPoint = b.path[0] ?? b.goal;
        if (
          b.path.length === 0 &&
          !b.pathGoal &&
          (!grid.lineClear(p.x, p.z, wp.x, wp.z, maxWade) ||
            crossesKeepOut(out, p.x, p.z, wp.x, wp.z))
        ) {
          requestPath(b);
        }
        const dx = wp.x - p.x;
        const dz = wp.z - p.z;
        const d = Math.hypot(dx, dz);
        if (d > 1e-3) {
          const speed =
            (b.pace === 'RUN' ? b.def.runSpeed : b.def.walkSpeed) * (mods?.speedFactor ?? 1);
          let ux = dx / d;
          let uz = dz / d;
          // Light it avoids stops it at the edge (the campfire rule): it never steps in.
          if (b.def.light.kind === 'AVOID') {
            const ahead = { x: p.x + ux, y: p.y + b.def.body.height * CHEST_HEIGHT, z: p.z + uz };
            if (light.sourceLevelAt(ahead, eid) >= b.def.light.threshold) {
              ux = 0;
              uz = 0;
              b.blocked = true;
            }
          }
          // Nor a step into the fire's keep-out (#52).
          const step = Math.max(0.3, speed * deps.dt);
          if (out && insideKeepOut(out, p.x + ux * step, p.z + uz * step)) {
            ux = 0;
            uz = 0;
            b.blocked = true;
          }
          // A crew member (#465) goes round its leader, never into them: a player's body is not on
          // the AI's grid, and they often stand between it and what it runs at.
          if (b.leader !== null && (ux !== 0 || uz !== 0)) {
            const round = roundLeader(b, p, ux, uz);
            ux = round.x;
            uz = round.z;
          }
          vx = ux * speed;
          vz = uz * speed;
          if (ux !== 0 || uz !== 0) heading = Math.atan2(-ux, -uz);
          // Stuck: barely moved for a while although trying. Path again (round what holds it).
          if (Math.hypot(p.x - b.stuckAt.x, p.z - b.stuckAt.z) >= config.stuckDistance) {
            b.stuckAt = { x: p.x, z: p.z };
            b.stuckSince = tick;
            b.stuckTimes = 0;
          } else if (speed > 0 && tick - b.stuckSince >= ticksIn(config.stuckSeconds)) {
            b.stuckSince = tick;
            b.stuckTimes++;
            b.path = [];
            b.pathGoal = null;
            requestPath(b);
          }
        }
      } else {
        b.stuckAt = { x: p.x, z: p.z };
        b.stuckSince = tick;
        b.stuckTimes = 0;
      }
      // Make room for each other, unless held (stunned, watched, staggered, down).
      const held =
        b.watched ||
        b.state === 'STUNNED' ||
        combat?.action === 'DEFEATED' ||
        (mods?.speedFactor ?? 1) === 0;
      if (!held) {
        const push = separation(eid, p);
        if (push.x !== 0 || push.z !== 0) {
          const nx = vx + push.x;
          const nz = vz + push.z;
          // Never shoved into light it avoids.
          const n = Math.hypot(nx, nz);
          const into =
            b.def.light.kind === 'AVOID' &&
            n > 1e-3 &&
            light.sourceLevelAt(
              {
                x: p.x + nx / n,
                y: p.y + b.def.body.height * CHEST_HEIGHT,
                z: p.z + nz / n,
              },
              eid,
            ) >= b.def.light.threshold;
          // Nor into the fire's keep-out (#52).
          const intoFire =
            out !== null && insideKeepOut(out, p.x + nx * deps.dt * 2, p.z + nz * deps.dt * 2);
          if (!into && !intoFire) {
            vx = nx;
            vz = nz;
          }
        }
      }
      const own = combatMotion(b.watched, mods);
      if (own) {
        vx = own.x;
        vz = own.z;
      }
      Velocity.x[eid] = vx;
      Velocity.z[eid] = vz;

      // Turn: to what it faces, else the way it walks.
      const want = b.face ? aimYaw(b, p) : heading;
      const rate = turnRate(b, combat);
      if (want !== null && rate > 0) {
        const yaw = Transform.yaw[eid] as number;
        let delta = want - yaw;
        delta = Math.atan2(Math.sin(delta), Math.cos(delta));
        const step = rate * deps.dt;
        Transform.yaw[eid] = yaw + Math.max(-step, Math.min(step, delta));
      }
      // Movement in its own frame (the combat core aims a dodge with it).
      const yaw = Transform.yaw[eid] as number;
      const speed = Math.hypot(vx, vz);
      if (speed > 1e-6) {
        const fx = -Math.sin(yaw);
        const fz = -Math.cos(yaw);
        CombatControl.moveY[eid] = (vx * fx + vz * fz) / speed;
        CombatControl.moveX[eid] = (vx * -fz + vz * fx) / speed;
      } else {
        CombatControl.moveX[eid] = 0;
        CombatControl.moveY[eid] = 0;
      }
    }
  }

  const runtime: AiRuntime = {
    provoked(eid) {
      const b = brains.get(eid);
      return b !== undefined && provoked(b, view);
    },
    provoke(eid, by) {
      const b = brains.get(eid);
      if (b && b.def.ai.temperament === 'GUARDED') provoke(b, by, tickNow);
    },
    calm(eid) {
      const b = brains.get(eid);
      if (b) b.provokedUntil = Math.min(b.provokedUntil, tickNow);
    },
    setHome(eid, x, z) {
      const b = brains.get(eid);
      if (!b) return;
      b.home = { x, z };
      b.returning = true;
      enter(b, 'PATROL');
    },
    lead(eid, leader, follow) {
      const b = brains.get(eid);
      if (!b) return;
      b.leader = leader;
      b.follow = leader === null ? null : follow;
      const p = leader === null ? null : at(leader);
      if (p) b.home = { x: p.x, z: p.z };
      b.returning = false;
      enter(b, leader === null ? 'IDLE' : 'FOLLOW');
    },
    leaderOf(eid) {
      return brains.get(eid)?.leader ?? null;
    },
    alertTo(eid) {
      const b = brains.get(eid);
      if (!b) return [];
      const out: number[] = [];
      for (const [foe, a] of b.awareness) {
        if (a >= config.alertAwareness && isTargetable(c, foe) && view.isThreat(b, foe)) {
          out.push(foe);
        }
      }
      return out.sort((x, y) => x - y);
    },
    expose(eid, on) {
      if (on) exposed.add(eid);
      else exposed.delete(eid);
    },
    adopt(eid, def, home) {
      const p = at(eid) ?? { x: home.x, y: 0, z: home.z };
      const b: Brain = {
        eid,
        def,
        home: { ...home },
        state: def.flight ? 'PERCH' : 'IDLE',
        enteredAt: tickNow,
        until: tickNow,
        target: null,
        lastKnown: null,
        lastKnownAt: -1,
        seenAt: Number.NEGATIVE_INFINITY,
        awareness: new Map(),
        heardUpTo: noises.latest,
        goal: null,
        pace: 'STOP',
        path: [],
        pathGoal: null,
        pathAt: -1,
        pathQueued: false,
        pathFails: 0,
        failedGoal: null,
        pathRetryAt: -1,
        blocked: false,
        stuckAt: { x: p.x, z: p.z },
        stuckSince: tickNow,
        stuckTimes: 0,
        face: null,
        returning: false,
        called: false,
        buttons: 0,
        attackReadyAt: tickNow,
        attacking: false,
        stunReadyAt: tickNow,
        lit: 0,
        watched: false,
        fleeFrom: null,
        fleeTry: 0,
        fleeAgainAt: 0,
        fleeCheckAt: 0,
        fleeCheckAway: 0,
        provokedBy: null,
        provokedUntil: -1,
        carrying: null,
        robbedAt: null,
        raid: null,
        raidReadyAt: tickNow,
        sneakLineAt: tickNow,
        wasWatched: false,
        healthWas: Health.current[eid] ?? 0,
        leader: null,
        follow: null,
        tauntedBy: null,
        shriekReadyAt: tickNow,
        swarmSlot: null,
        swarmUntil: 0,
        prowlDir: eid % 2 === 0 ? 1 : -1,
        perch: null,
        flyTo: null,
        flySpeed: 0,
        diveReadyAt: 0,
        diveUntil: 0,
        struck: false,
      };
      brains.set(eid, b);
      // A stalker needs to know who looks at it (#45).
      if (def.ai.movesOnlyWhenUnseen) {
        deps.observation.watch(eid, {
          range: config.playerViewRange,
          height: def.body.height * CHEST_HEIGHT,
          radius: def.body.radius,
          top: def.body.height * (1 - CHEST_HEIGHT),
        });
      }
      enter(b, 'IDLE');
    },
    enemyIds() {
      return [...brains.values()]
        .map((b) => ({ entity: b.eid, enemyId: b.def.id }))
        .sort((a, b) => a.entity - b.entity);
    },
    forget(eid) {
      // A thief taken out of the world still carrying (#50: despawned at dawn or out of sight)
      // leaves the item where it stood.
      const b = brains.get(eid);
      const p = at(eid);
      if (b && p) dropCarried(b, p, null);
      brains.delete(eid);
      exposed.delete(eid);
      deps.observation.forget(eid);
      // Gone from the world: nothing goes on after it, or after whatever is given its id next
      // (#465: a dismissed crew member's id goes at once to the wild one in its place).
      for (const o of brains.values()) {
        o.awareness.delete(eid);
        if (o.tauntedBy === eid) o.tauntedBy = null;
        if (o.provokedBy === eid) o.provokedBy = null;
        if (o.leader === eid) o.leader = null;
        if (o.target === eid) {
          o.target = null;
          o.lastKnown = null;
        }
      }
    },
    has: (eid) => brains.has(eid),
    immunity(eid) {
      const b = brains.get(eid);
      if (!b || b.def.light.kind !== 'VULNERABLE_ONLY_IN') return undefined;
      return b.lit >= b.def.light.threshold ? undefined : 'UNLIT';
    },
    attackTurnRate(eid) {
      const b = brains.get(eid);
      return b ? (b.def.ai.attackTurnRateDegrees * Math.PI) / 180 : undefined;
    },
    enemies: () => [...brains.keys()].sort((a, b) => a - b),
    emitNoise(x, y, z, radius, source) {
      noises.emit({ x, y, z, radius, source, tick: tickNow });
    },
    useSpawner(fn) {
      spawners.push(fn);
    },
    watched: (p) => deps.observation.pointObserved(p, config.playerViewRange),
    think,
    move,
    view(eid) {
      const b = brains.get(eid);
      if (!b) return undefined;
      return {
        enemyId: b.def.id,
        state: b.state,
        target: b.target,
        awareness: Object.fromEntries(b.awareness),
        lastKnown: b.lastKnown,
        goal: b.goal,
        path: [...b.path],
        lit: b.lit,
        watched: b.watched,
        disguised:
          b.def.disguise !== undefined &&
          !b.attacking &&
          !deps.statuses.any(b.eid, b.def.disguise.droppedBy),
        carrying: b.carrying,
      };
    },
    grid,
    counters,
  };
  return runtime;
}
