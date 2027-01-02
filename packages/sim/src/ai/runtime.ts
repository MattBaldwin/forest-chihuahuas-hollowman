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
import type { LightBeam, LightLineCheck, LightShape } from '../light/lights';
import type { PhysicsWorld } from '../physics/physics-world';
import type { StaticPrimitive } from '../physics/static-world';
import type { SimWorld } from '../systems/types';
import {
  FLIER_STATES,
  goTo,
  mostAware,
  provoked,
  withinLeash,
  type AiCache,
  type AiStateName,
  type AiView,
  type Brain,
  type CrewFollow,
  type CrewOrder,
  type FlyPoint,
} from './brain';
import type { AiConfig } from './config';
import { NavGrid, type GroundQueries } from './nav/grid';
import { FootprintIndex } from './nav/obstacles';
import { crossesKeepOut, findPath, insideKeepOut, type KeepOut, type PathPoint } from './nav/path';
import { fireBars, type FireZone } from '../camp/campfire';
import { NoiseField } from './noise';
import type { Observation } from '../observation/observation';
import { combatPhase, type MoveModifiers, type ResolvedAttack } from '../combat/combat';
import type { Statuses } from '../status/status';
import { lookAt } from './lookout';
import { lungeSpeed } from './lunge';
import { runUpSpeed } from './run-up';
import { pressAt } from './press';
import { takeTurns, type TurnRules } from './turns';
import { CHEST_HEIGHT, glance, perceive, type Candidate, type Senses } from './perception';
import { AI_STATE_TABLE } from './states';
import { hostile, isTargetable } from './targets';
import { lightBetween } from './firelight';
import { huntOutOfTheLight } from './hunt';
import { createRushStage, lightReach, outOfLight, rushOutOfTheLight } from './rush';
import { createRushVoices } from './rush-voice';

/** Light queries the AI needs (#32). */
export interface AiLight {
  levelAt(p: { x: number; y: number; z: number }, exclude?: number, clear?: LightLineCheck): number;
  sourceLevelAt(
    p: { x: number; y: number; z: number },
    exclude?: number,
    clear?: LightLineCheck,
    only?: LightShape,
  ): number;
  /** The brightest beam on a point (#486); absent: none is ever. */
  beamAt?(p: { x: number; y: number; z: number }, exclude?: number): LightBeam | null;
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
  /** An opening used up by a bite (#465: `AiView.spendCrewPace`). */
  readonly spendCrewPace?: (leader: number, openedAt: number) => void;
  /** Whether a crew member of `leader` may bite now, and its feint rate (#465: `AiView.crewPace`). */
  readonly crewPace?: (
    leader: number,
    fought?: boolean,
  ) => {
    bites: boolean;
    openedAt: number;
    feintsPerSecond: number;
  };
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
  /** The camp fire's ring of stones (#465: the crew keeps off it), or null with no fire. */
  readonly fireRing?: () => FireZone | null;
  /** A foe after a crew member whose owner is within this, metres, goes for the owner (#465). */
  readonly foesPreferOwnerWithin?: number;
  /** Of the foes after one owner and their crew, at least this share go for the owner (#486). */
  readonly foesOnOwnerAtLeast?: number;
  /** How many who fear the camp fire may strike at once at someone at (x, z) by it, or null (#394). */
  readonly fireStrikers?: (x: number, z: number) => number | null;
  /** The static colliders' primitives: trunks, logs, blockers, camp props (#280). */
  readonly primitives: readonly StaticPrimitive[];
  readonly rng: Rng;
  readonly config: AiConfig;
  /** Fixed timestep, seconds. */
  readonly dt: number;
  readonly phase: () => Phase;
  /** A staged scare's enemy burst out at `player` (#491). */
  readonly scareBurst?: (eid: number, scareId: string, player: number, distance: number) => void;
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
  /** Sent off (`sendAway`) and still on its way out: it heeds no one unless struck (#400). */
  leaving: boolean;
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
   * Call an enemy to (x, z), its home from now on (#51: the night's wave comes to camp). Unlike
   * `setHome` it heeds whoever it meets on the way once inside its leash. If the camp fire keeps it
   * from there, it lays siege: to the edge of the light, and round it (`firelight.ts`).
   */
  summon(eid: number, x: number, z: number): void;
  /**
   * Make `eid` a crew member of the player `leader` (#465): its home goes with them, and it keeps
   * beside them (`FOLLOW`). Null lets it go (it stands where it is).
   */
  lead(eid: number, leader: number | null, follow: CrewFollow | null): void;
  /**
   * A crew member's command (#465): keep to a place and fight only near it, or go for a foe.
   * Null: follow its leader again.
   */
  order(eid: number, order: CrewOrder | null): void;
  /** Whether the crew may take `eid` on (#465): not a type left alone (`ignoredByEnemies`). */
  crewMayFight(eid: number): boolean;
  /** The player a crew member belongs to, or null (#465). */
  leaderOf(eid: number): number | null;
  /** The foes `eid` is alert to now and may go for (#465: what a `SCOUT` shows), by id. */
  alertTo(eid: number): number[];
  /**
   * The foes a crew member's lookout has glanced at long enough to be sure of (#465): not perceived,
   * so it does not fight them; its growl may warn of them.
   */
  glimpsed(eid: number): number[];
  /** The foe a crew member stands guard against at the light's edge, growling, or null (#482). */
  edgeWatch(eid: number): number | null;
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
  /**
   * Whether it strikes nobody who stands at (x, z): the safe ground of a fire it fears (#394).
   * `target`, when given: who stands there; one who struck it from inside a moment ago is not
   * spared (#482).
   */
  spares(eid: number, x: number, z: number, target?: number): boolean;
  /** How fast an AI enemy may turn during an attack's wind-up, radians per second (#310). */
  attackTurnRate(eid: number): number | undefined;
  /** Every AI enemy, in id order. */
  enemies(): number[];
  /** Send it off to (x, z) for good (#394): it heeds no one, unless it is struck on the way. */
  sendAway(eid: number, x: number, z: number): void;
  /** Put enemy `eid` to lie in wait for `player` (#491, a staged scare: `states/wait.ts`). */
  lieInWait(
    eid: number,
    wait: {
      scareId: string;
      player: number;
      within: number;
      whenLit: boolean;
      beatMs: number;
      cover?: { x: number; z: number; r: number } | null;
      /** #505: it sets off only while in their picture (degrees either side, held this long). */
      picture?: { halfAngle: number; holdMs: number } | null;
      /** #505: its first blow no sooner than this after the first warning, ms. */
      fairMs?: number;
    },
  ): void;
  /** Whether it is on its way out (`sendAway`). */
  leaving(eid: number): boolean;
  /**
   * The hunters who have nobody but player `eid` to go for (#394): those after them, or with
   * `within`, all that near to them (m), whether they know of them or not.
   */
  after(eid: number, within?: number): number[];
  /** Whether enemies let player `eid` be now (`letBe`). */
  atPeace(eid: number): boolean;
  /** Enemies neither see nor hear player `eid` until `untilTick`, or until they strike (#394). */
  letBe(eid: number, untilTick: number): void;
  /** When the last peace any player has now ends, a tick (#482); null if nobody is at peace. */
  peaceEnds(): number | null;
  /** A noise enemies can hear (#44): lures (#41) and anything else that makes one. */
  emitNoise(x: number, y: number, z: number, radius: number, source: number | null): void;
  /**
   * Run `spawner` at the start of every `think` (the zone and phase spawner, #44; chihuahua
   * encounters, #64). Each one given runs, in the order given.
   */
  useSpawner(spawner: (tick: number) => void): void;
  /**
   * Whether a player looks at the point, or at any part of a body there when `radius` or `top` is
   * given (the stalker rule's test; the spawner and the scares use it too).
   */
  watched(at: { x: number; y: number; z: number; radius?: number; top?: number }): boolean;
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
/** A person's height (m): enemies up to this keep `separationGap`, taller ones more. */
const PERSON = 1.8;
/** Whom it fights it lets have this much air between their bodies, metres (#372) ... */
const FOE_GAP = 0.7;
/** ... and stands this far inside its own reach at the most: a blow still lands from there. */
const FOE_REACH = 0.08;
/** It steps back to that no faster than this, m/s, and takes it up over this much of the way, metres. */
const FOE_BACK = 0.9;
const FOE_EASE = 0.15;
/** A goal the fire keeps it from is moved this far outside the fire's keep-out, metres (#52). */
const FIRE_EDGE = 0.25;
/** Struck by someone the fire keeps it from, it keeps further out for this long, seconds (#394). */
const WARY_SECONDS = 6;
/** Struck from inside the light within its reach, it may strike back this long, seconds (#482). */
const STRIKES_BACK_SECONDS = 3;
/** Their body's depth counted in that reach, metres. */
const TARGET_REACH = 0.4;
/** A goal that moved this far since a failed search is a new goal: no backoff, metres. */
const RETRY_MOVED = 2;

/**
 * How fast an enemy's body may turn now, radians per second (#310): its own rate; slower while
 * an attack winds up (it tracks the target); not at all from the strike to the attack's end, or
 * while staggered or down (it commits, so the client never sees it snap round mid-swing).
 */
export function turnRate(
  b: { def: { ai: { turnRateDegrees: number; attackTurnRateDegrees: number } } },
  combat:
    | { action: string; elapsed: number; attack?: { windup: number; turnMax?: number } | null }
    | undefined,
): number {
  if (!combat || combat.action === 'NONE' || combat.action === 'BLOCK') {
    return b.def.ai.turnRateDegrees * DEG;
  }
  if (ATTACKS.has(combat.action) && combat.attack && combat.elapsed < combat.attack.windup) {
    return Math.min(b.def.ai.attackTurnRateDegrees * DEG, combat.attack.turnMax ?? Infinity);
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

/** Attackers within this of their target count as round it (m), and ones this far off the ring get a turn (#372). */
const PRESSED_ROUND = 5;
const TURN_NEAR = 1;
/** Bitten by a crew member this lately, a foe may turn on it (#481), seconds. */
const PEST_SECONDS = 3;
/**
 * Its owner struck, the nearest ready crew member springs at the foe that struck them and draws it
 * off for this long, seconds; once in `DEFENDS_EVERY_SECONDS` for the whole crew (#465: defence,
 * no damage).
 */
const DRAWS_FOR_SECONDS = 2;
const DEFENDS_EVERY_SECONDS = 4;
/** How near the struck owner a member must be to spring to it, metres. */
const DEFENDS_WITHIN = 8;
/**
 * Foes go for the player first (#465): a crew member draws a foe off its owner only once the foe
 * has landed `DEFENDS_AFTER_BLOWS` on them within `DEFENDS_BLOWS_WITHIN_SECONDS`, with its owner
 * below `DEFENDS_BELOW_HEALTH` of their health, and never while a taunt holds the foe or within
 * `DEFENDS_AFTER_TAUNT_SECONDS` of one running out.
 */
const DEFENDS_AFTER_BLOWS = 2;
const DEFENDS_BLOWS_WITHIN_SECONDS = 6;
const DEFENDS_AFTER_TAUNT_SECONDS = 4;
/** And only while its owner is in trouble: below this share of their health. */
const DEFENDS_BELOW_HEALTH = 0.5;
/**
 * A crew's owner is never left alone in the fight (#465): after this long with no foe on him (within
 * `ON_HIM` of him, or going for him) while foes fight his crew, the nearest fit one of them turns on
 * him, and keeps to him while it is fit.
 */
const KEEP_ONE_AFTER_SECONDS = 1;
const ON_HIM = 4;
/** A foe drawn off him by a dog's defence is let go once it is this far from him, metres (#465). */
const DRAWN_NO_FARTHER = 4;
/** Another this near ahead is in its way (m), and one this far out from the fire is not in the row (#51). */
const IN_THE_WAY = 2.2;
const IN_ROW = 6;

/** One turned to a crew's owner (#486) keeps to them at least this long, seconds. */
const ON_OWNER_SECONDS = 4;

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
  // They scream as they rush (#482): their own stream, so the AI's own draws stay as they were.
  const voices = createRushVoices({
    rng: rng.fork('rush-voices'),
    ticks: ticksIn,
    able: (eid) => {
      const action = Combat.state[eid]?.action;
      return Combat.state[eid] !== undefined && action !== 'STAGGER' && action !== 'DEFEATED';
    },
    position: (eid) => view.position(eid),
    running: (eid, target) => {
      const b = brains.get(eid);
      if (!b || target === null || b.rushing !== target) return false;
      // Striking, or its turn to; else with a metre or more still to run before it would stop to
      // press round them.
      return (
        b.state === 'ATTACK' ||
        b.turn === target ||
        view.toBody(eid, target) > pressAt(b, view) + 0.35 + 1
      );
    },
    scream: (eid, position, answer, targetId) =>
      deps.events.emit({
        type: 'RUSH_STARTED',
        tick: tickNow,
        entityId: eid,
        enemyId: brains.get(eid)?.def.id ?? '',
        position,
        answer,
        targetId,
      }),
  });
  // The first rush of a step-out out of the light waits for the forest to fall quiet (#482).
  const rushStage = createRushStage(ticksIn, (target, seconds) =>
    deps.events.emit({ type: 'RUSH_HUSHED', tick: tickNow, entityId: target, seconds }),
  );
  /** Players enemies let be, and until when (#394). */
  const peace = new Map<number, number>();
  const letBe = (eid: number) => {
    const until = peace.get(eid);
    return until !== undefined && tickNow < until;
  };
  const loud = (noise: Parameters<typeof noises.emit>[0]) => {
    if (noise.source === null || !letBe(noise.source)) noises.emit(noise);
  };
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
    if (p) loud({ ...p, radius: config.noise.attack, source: e.entityId, tick: e.tick });
  });
  /** When each owner's crew last sprang to their defence (#465). */
  const defendedAt = new Map<number, number>();
  /** Since when each crew's owner has had no foe on him in a fight (#465: `keepOneOn`). */
  const lullSince = new Map<number, number>();
  /** The ticks of the blows each foe landed lately, by owner: `${foe}:${owner}`. */
  const blowsOn = new Map<string, number[]>();
  deps.events.on('ENTITY_DAMAGED', (e) => {
    if (!e.blocked && e.amount > 0) defend(e.entityId, e.sourceId, e.tick);
  });
  /**
   * An owner struck by a foe (#465): the nearest ready member of their crew springs at it and
   * draws it off for `DRAWS_FOR_SECONDS`, at most once in `DEFENDS_EVERY_SECONDS` for the crew.
   */
  function defend(owner: number, foe: number | null, tick: number): void {
    if (foe === null || !hostile(c, owner, foe)) return;
    const f = brains.get(foe);
    const there = at(owner);
    // A rush out of the dark keeps to the player it is on till its first blow (#482).
    // Nor the one foe kept on them (it is the fight they must face).
    if (!f || !there || f.leader !== null || f.rushOn || (f.keptOn ?? null) === owner) return;
    // Its blows on them lately: the first is theirs to take.
    const key = `${foe}:${owner}`;
    const blows = (blowsOn.get(key) ?? []).filter(
      (t) => tick - t < ticksIn(DEFENDS_BLOWS_WITHIN_SECONDS),
    );
    blows.push(tick);
    blowsOn.set(key, blows);
    if (blows.length < DEFENDS_AFTER_BLOWS) return;
    // They are in trouble: a dog jumps in.
    const hp = Health.current[owner];
    const max = Health.max[owner];
    if (hp === undefined || !max || hp >= DEFENDS_BELOW_HEALTH * max) return;
    // Held by a taunt, or lately let go by one: the taunt has its say.
    if (f.tauntedBy !== null) return;
    for (const [t, since] of f.tauntSince) {
      const seconds = brains.get(t)?.follow?.tactic.taunt?.seconds ?? 0;
      if (tick <= since + ticksIn(seconds + DEFENDS_AFTER_TAUNT_SECONDS)) return;
    }
    const last = defendedAt.get(owner);
    if (last !== undefined && tick - last < ticksIn(DEFENDS_EVERY_SECONDS)) return;
    let best: Brain | null = null;
    let near = DEFENDS_WITHIN;
    for (const o of brains.values()) {
      if (o.leader !== owner || !o.follow || o.attacking) continue;
      if (!isTargetable(c, o.eid) || Combat.state[o.eid]?.action !== 'NONE') continue;
      const p = at(o.eid);
      if (!p) continue;
      const d = Math.hypot(p.x - there.x, p.z - there.z);
      if (d < near || (d === near && best !== null && o.eid < best.eid)) {
        near = d;
        best = o;
      }
    }
    if (!best) return;
    defendedAt.set(owner, tick);
    blowsOn.delete(key);
    f.drawnBy = { eid: best.eid, until: tick + ticksIn(DRAWS_FOR_SECONDS), off: owner };
    // It springs at the foe: a feint in, not a bite (the bites keep their turns).
    best.target = foe;
    best.awareness.set(foe, Math.max(best.awareness.get(foe) ?? 0, config.alertAwareness));
    best.joined.add(foe);
    if (best.crewFight) {
      best.crewFight.step = 'FEINT';
      best.crewFight.until = tick + ticksIn(DRAWS_FOR_SECONDS / 2);
    }
    if (best.state !== 'CHASE' && best.state !== 'ATTACK') enter(best, 'CHASE');
  }
  /**
   * Nobody is left alone while his crew fights (#465): for each crew's owner in a fight, after
   * `KEEP_ONE_AFTER_SECONDS` with no foe on him, the nearest fit foe in it turns on him and keeps
   * to him (`keptOn`) while it is fit and he is up.
   */
  function keepOneOn(tick: number): void {
    const crews = new Map<number, Set<number>>();
    for (const o of brains.values()) {
      if (o.leader === null) continue;
      let s = crews.get(o.leader);
      if (!s) crews.set(o.leader, (s = new Set()));
      s.add(o.eid);
    }
    for (const b of brains.values()) {
      const k = b.keptOn ?? null;
      if (k !== null && (!crews.has(k) || !isTargetable(c, k) || !fitFor(b, k))) b.keptOn = null;
    }
    for (const [owner, crew] of crews) {
      const there = at(owner);
      if (!there || !isTargetable(c, owner)) {
        lullSince.delete(owner);
        continue;
      }
      let onHim = false;
      let kept: Brain | null = null;
      let pick: Brain | null = null;
      let pickAt = Number.POSITIVE_INFINITY;
      for (const b of brains.values()) {
        if (b.leader !== null) continue;
        if ((b.keptOn ?? null) === owner) kept = b;
        const t = b.target;
        const fighting = b.state === 'CHASE' || b.state === 'ATTACK';
        if (!fighting || t === null || (t !== owner && !crew.has(t))) continue;
        const p = at(b.eid);
        if (!p) continue;
        const d = Math.hypot(p.x - there.x, p.z - there.z);
        if (d <= ON_HIM || t === owner) onHim = true;
        if (fitFor(b, owner) && (d < pickAt || (d === pickAt && pick && b.eid < pick.eid))) {
          pick = b;
          pickAt = d;
        }
      }
      if (kept) {
        holdOn(kept, owner);
        lullSince.delete(owner);
        continue;
      }
      if (onHim || !pick) {
        lullSince.delete(owner);
        continue;
      }
      const since = lullSince.get(owner) ?? tick;
      lullSince.set(owner, since);
      if (tick - since < ticksIn(KEEP_ONE_AFTER_SECONDS)) continue;
      lullSince.delete(owner);
      pick.keptOn = owner;
      holdOn(pick, owner);
    }
  }

  /** Whether foe `b` may be the one kept on `owner`: up, hostile, fighting, not running or held. */
  function fitFor(b: Brain, owner: number): boolean {
    if (b.leader !== null || b.def.ai.temperament === 'GUARDED' || b.leaving) return false;
    if (!isTargetable(c, b.eid) || !hostile(c, b.eid, owner)) return false;
    if (b.state === 'FLEE' || b.state === 'RETREAT' || b.state === 'STUNNED') return false;
    if (b.state === 'WAIT') return false;
    if (b.def.ai.fleeBelowHealth > 0 && view.healthShare(b.eid) <= b.def.ai.fleeBelowHealth)
      return false;
    // A rush out of the dark is already on the player it is on (#482).
    return !b.rushOn;
  }

  /** The kept one goes for him: it knows where he is, whoever held it. */
  function holdOn(b: Brain, owner: number): void {
    const there = at(owner);
    if (!there) return;
    b.tauntedBy = null;
    b.drawnBy = null;
    b.awareness.set(owner, Math.max(b.awareness.get(owner) ?? 0, config.alertAwareness));
    b.lastKnown = { x: there.x, z: there.z };
    b.lastKnownAt = tickNow;
    b.seenAt = tickNow;
    if (b.target !== owner) {
      b.target = owner;
      if (b.state !== 'CHASE' && b.state !== 'ATTACK') enter(b, 'CHASE');
    }
  }

  deps.events.on('ENTITY_DAMAGED', (e) => {
    // Whoever strikes first has no more peace.
    if (e.sourceId !== null && e.sourceId !== e.entityId) peace.delete(e.sourceId);
    const p = at(e.entityId);
    const from = e.sourceId === null ? null : at(e.sourceId);
    const struck =
      from && e.sourceId !== null && hostile(c, e.entityId, e.sourceId)
        ? { eid: e.entityId, x: from.x, z: from.z }
        : undefined;
    if (p) {
      const noise = { ...p, radius: config.noise.hit, source: e.sourceId, tick: e.tick };
      noises.emit(struck ? { ...noise, struck } : noise);
    }
    // A blow provokes a `GUARDED` one at once (#64): no warning for a hit.
    const b = brains.get(e.entityId);
    // On its way out it turns on whoever strikes it (#394).
    if (b?.leaving && struck && p) {
      b.leaving = false;
      b.returning = false;
      b.home = { x: p.x, z: p.z };
    }
    // Struck while it waits its turn, it answers; an attack that was blocked is over (#372).
    if (b && b.turn === null && e.sourceId === b.target) b.answers = true;
    // Struck from inside the light by someone it can reach from the edge, it may strike back for
    // a moment (#482): the edge of the light is no free kill. Out of its reach, it gives ground.
    const rim = b && from ? keepOut(b) : null;
    if (
      b &&
      from &&
      rim &&
      e.sourceId !== null &&
      insideKeepOut(rim, from.x, from.z) &&
      rim.r - Math.hypot(from.x - rim.x, from.z - rim.z) <= view.attackReach(b) + TARGET_REACH
    ) {
      b.strikeBack = { by: e.sourceId, until: e.tick + ticksIn(STRIKES_BACK_SECONDS) };
      b.awareness.set(
        e.sourceId,
        Math.max(b.awareness.get(e.sourceId) ?? 0, config.alertAwareness),
      );
      b.seenAt = e.tick;
      b.lastKnown = { x: from.x, z: from.z };
      b.lastKnownAt = e.tick;
      b.answers = true;
      rush(b, e.sourceId);
    } else if (b && from && insideKeepOut(keepOut(b), from.x, from.z)) {
      // Struck by someone the fire keeps it from, it gives ground (#394).
      b.waryUntil = e.tick + ticksIn(WARY_SECONDS);
      b.prowlAgain = e.tick;
    }
    // Bitten by a crew member, it minds it for a while (#481: it turns on it now and then).
    if (b && e.sourceId !== null && brains.get(e.sourceId)?.follow)
      b.bitten = { by: e.sourceId, at: e.tick };
    // A crew member joins a fight once its owner, or it, has struck or been struck (#465).
    if (e.sourceId !== null && e.sourceId !== e.entityId) {
      for (const o of brains.values()) {
        if (!o.follow) continue;
        if (o.leader === e.sourceId || o.eid === e.sourceId) o.joined.add(e.entityId);
        if (o.leader === e.entityId) o.joined.add(e.sourceId);
        // Struck itself: in at once, but a taunting one holds (see follow's `free`).
        if (o.eid === e.entityId) {
          o.struckBy.add(e.sourceId);
          if (!o.follow.tactic.taunt) o.joined.add(e.sourceId);
        }
      }
    }
    const by = e.sourceId === null ? undefined : brains.get(e.sourceId);
    if (by && e.blocked) {
      by.turn = null;
      by.turnAt = e.tick;
    }
    if (b && e.sourceId !== null && b.def.ai.temperament === 'GUARDED') {
      provoke(b, e.sourceId, e.tick);
    }
  });

  /** Whether `b` is in the wind-up or strike of an attack at `target`, or has just begun one. */
  function striking(b: Brain, target: number): boolean {
    if (b.target !== target && b.swipingAt !== target) return false;
    if (b.buttons !== 0 || (CombatControl.buttons[b.eid] ?? 0) !== 0) return true;
    const combat = Combat.state[b.eid];
    if (!combat || !ATTACKS.has(combat.action) || !combat.attack) return false;
    return combat.elapsed < combat.attack.windup + combat.attack.active;
  }

  /** How many may strike `b`'s target at once by the camp fire it fears (#394), or null. */
  const byTheFire = (b: Brain): number | null => {
    const at = b.def.fearsFire && b.target !== null ? view.position(b.target) : null;
    return at ? (deps.fireStrikers?.(at.x, at.z) ?? null) : null;
  };

  /** Whether `b`'s target stands in the safe ground of a burning fire `b` fears. */
  const sheltered = (b: Brain): boolean => {
    // Whoever struck it from inside the light it may answer a moment (#482).
    if (b.strikeBack && b.strikeBack.by === b.target && tickNow < b.strikeBack.until) return false;
    const at = b.def.fearsFire && b.target !== null ? view.position(b.target) : null;
    return !!at && spares(b, at.x, at.z);
  };

  /** Whether (x, z) is in the safe ground of a burning fire `b` fears: it strikes nobody there (#394). */
  const spares = (b: Brain, x: number, z: number): boolean => {
    const zone = b.def.fearsFire ? (deps.fireZone?.() ?? null) : null;
    return !!zone && Math.hypot(x - zone.x, z - zone.z) <= zone.radius;
  };

  const turns: TurnRules<Brain> = {
    get tick() {
      return tickNow;
    },
    patience: ticksIn(config.turnPatienceSeconds),
    places: (b) => Math.min(b.def.ai.attackersAtOnce, byTheFire(b) ?? Infinity),
    // By a fire just gone out, one at a time, even if struck.
    most: (b) => (byTheFire(b) === null ? Infinity : 1),
    able(b) {
      if (b.def.flight || (b.state !== 'CHASE' && b.state !== 'ATTACK')) return false;
      if (b.watched && !b.def.ai.strikesWhileHeld) return false;
      // Nobody in the light is struck (#394).
      if (!b.attacking && sheltered(b)) return false;
      const action = Combat.state[b.eid]?.action;
      return action !== 'STAGGER' && action !== 'DEFEATED';
    },
    busy: (b) => b.attacking || tickNow < b.attackReadyAt - ticksIn(config.turnHandoverSeconds),
    near: (b) => b.target !== null && view.toBody(b.eid, b.target) <= pressAt(b, view) + TURN_NEAR,
  };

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
    sourceLevelAt: (p, exclude, _clear, only) => deps.light.sourceLevelAt(p, exclude, clear, only),
    beamAt: (p, exclude) => deps.light.beamAt?.(p, exclude) ?? null,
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
    seenBy: (eid, player) => deps.observation.observedBy(eid).has(player),
    inPicture: (eid, player, halfAngle) => deps.observation.sees(player, eid, halfAngle),
    scream(b, target) {
      b.rushing = target;
      voices.started(b.eid, target, tickNow, true);
    },
    burst(b, player, distance) {
      // It knows where they are: it has watched them come.
      const there = at(player);
      if (there) {
        b.awareness.set(player, Math.max(b.awareness.get(player) ?? 0, config.alertAwareness));
        b.lastKnown = { x: there.x, z: there.z };
        b.lastKnownAt = tickNow;
        b.seenAt = tickNow;
      }
      const w = b.lying;
      if (w) deps.scareBurst?.(b.eid, w.scareId, player, distance);
      if (!b.def.ai.movesOnlyWhenUnseen) deps.observation.forget(b.eid);
    },
    night: () => deps.phase() === 'NIGHT',
    looks: (eid) =>
      c.Player.playerId[eid] === undefined ? null : (c.Look.yaw[eid] ?? Transform.yaw[eid] ?? null),
    yaw: (eid) => (Transform.yaw[eid] as number | undefined) ?? 0,
    velocity: (eid) =>
      Velocity.x[eid] === undefined
        ? null
        : { x: Velocity.x[eid] as number, z: (Velocity.z[eid] as number | undefined) ?? 0 },
    targetable: (eid) => isTargetable(c, eid) && !letBe(eid),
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
    mayStrike(b, target) {
      let n = 0;
      for (const o of brains.values()) if (o !== b && striking(o, target)) n++;
      return n < Math.min(b.def.ai.attackersAtOnce, b.def.ai.blowsAtOnce);
    },
    crowdedFrom(b, target, angle) {
      const there = at(target);
      let nearest = Infinity;
      let way: 1 | -1 = b.eid % 2 ? 1 : -1;
      for (const o of brains.values()) {
        const p = at(o.eid);
        if (o === b || o.target !== target || !p || !there) continue;
        if (Combat.state[o.eid]?.action === 'DEFEATED') continue;
        if (Math.hypot(p.x - there.x, p.z - there.z) > PRESSED_ROUND) continue;
        const by = angle - Math.atan2(p.z - there.z, p.x - there.x);
        const gap = Math.atan2(Math.sin(by), Math.cos(by));
        if (Math.abs(gap) >= nearest) continue;
        nearest = Math.abs(gap);
        way = gap > 0 || (gap === 0 && b.eid < o.eid) ? 1 : -1;
      }
      return way;
    },
    walkable(b, p) {
      if (!grid.walkableAt(p.x, p.z, b.def.ai.maxWadeDepth)) return false;
      if (insideKeepOut(keepOut(b), p.x, p.z)) return false;
      if (b.def.light.kind !== 'AVOID') return true;
      return (
        light.sourceLevelAt(
          { x: p.x, y: groundY(p.x, p.z) + 1, z: p.z },
          undefined,
          undefined,
          shunned(b),
        ) < b.def.light.threshold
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
      return light.sourceLevelAt(point, b.eid, undefined, shunned(b)) >= b.def.light.threshold;
    },
    tooBright: (b, p) =>
      view.shuns(b, { x: p.x, y: groundY(p.x, p.z) + b.def.body.height * CHEST_HEIGHT, z: p.z }),
    taken(b, from, to) {
      const dx = to.x - from.x;
      const dz = to.z - from.z;
      const d = Math.hypot(dx, dz) || 1;
      for (const o of brains.values()) {
        const p = o === b || o.def.flight ? null : at(o.eid);
        if (!p || Combat.state[o.eid]?.action === 'DEFEATED') continue;
        const ahead = ((p.x - from.x) * dx + (p.z - from.z) * dz) / d;
        const aside = Math.abs((p.x - from.x) * dz - (p.z - from.z) * dx) / d;
        if (ahead > 0 && ahead < IN_THE_WAY && aside < IN_THE_WAY / 2) return true;
      }
      return false;
    },
    inRow(b, target, out, towards) {
      const angleOf = (p: { x: number; z: number }) => {
        const off = Math.atan2(p.z - out.z, p.x - out.x) - towards;
        return Math.atan2(Math.sin(off), Math.cos(off));
      };
      const me = at(b.eid);
      const mine = me ? angleOf(me) : 0;
      let before = 0;
      let of = 1;
      for (const o of brains.values()) {
        if (o === b || o.target !== target || o.def.flight || o.state !== 'CHASE') continue;
        const p = at(o.eid);
        if (!p || Combat.state[o.eid]?.action === 'DEFEATED' || !keepOut(o)) continue;
        if (Math.hypot(p.x - out.x, p.z - out.z) > out.r + IN_ROW) continue;
        const theirs = angleOf(p);
        of++;
        if (theirs < mine || (theirs === mine && o.eid < b.eid)) before++;
      }
      return { at: before, of };
    },
    keepOut: (b) => keepOut(b),
    nightLight: () => nightLight(),
    opensRush: (target, eid) => rushStage.opens(target, eid),
    firelit(p) {
      const l = nightLight();
      return l ? Math.hypot(p.x - l.x, p.z - l.z) < l.r : null;
    },
    fireRing: () => deps.fireRing?.() ?? null,
    strikingAt(foe, target) {
      const f = brains.get(foe);
      return !!f && striking(f, target);
    },
    clearBetween: (a, p) => clear(a.x, a.y, a.z, p.x, p.y, p.z),
    crewPace: deps.crewPace,
    spendCrewPace: deps.spendCrewPace,
    crewFighting(leader) {
      const out: Brain[] = [];
      for (const o of brains.values()) {
        if (o.leader === leader && (o.state === 'CHASE' || o.state === 'ATTACK')) out.push(o);
      }
      return out;
    },
    blowLandsIn(foe, target) {
      const f = brains.get(foe);
      if (!f || !striking(f, target)) return null;
      const combat = Combat.state[foe];
      if (!combat || !ATTACKS.has(combat.action) || !combat.attack) return 1;
      return Math.max(0, combat.attack.windup - combat.elapsed) * deps.dt;
    },
    pest(b) {
      const bit = b.bitten;
      if (!bit || tickNow - bit.at > ticksIn(PEST_SECONDS) || !view.targetable(bit.by)) return null;
      return view.toBody(b.eid, bit.by) <= view.attackReach(b) ? bit.by : null;
    },
    sheltered,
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
      const fire = keepOut(b);
      for (let i = 0; i < 8; i++) {
        const angle = rng.next() * 2 * Math.PI;
        const r = radius * Math.sqrt(rng.next());
        const x = around.x + Math.cos(angle) * r;
        const z = around.z + Math.sin(angle) * r;
        if (!grid.walkableAt(x, z, b.def.ai.maxWadeDepth)) continue;
        if (insideKeepOut(fire, x, z)) continue;
        if (
          avoid !== null &&
          light.sourceLevelAt({ x, y: groundY(x, z) + 1, z }, undefined, undefined, shunned(b)) >=
            avoid
        )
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
        const level = light.sourceLevelAt(
          { x: spot.x, y: groundY(spot.x, spot.z) + 1, z: spot.z },
          undefined,
          undefined,
          shunned(b),
        );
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

  /** Each leader's following lookouts, kept from tick to tick (`lookouts`). */
  const crews = new Map<number, Brain[]>();
  /**
   * The lookout (#465, lookout.ts): each crew's following members, in a fixed order, take turns to
   * turn their look; any other member looks where it faces. The client is told as a look starts.
   */
  function lookouts(tick: number): void {
    for (const crew of crews.values()) crew.length = 0;
    let any = false;
    for (const b of brains.values()) {
      b.look = 0;
      if (b.leader === null || !b.follow?.lookout || b.state !== 'FOLLOW') continue;
      const crew = crews.get(b.leader);
      if (crew) crew.push(b);
      else crews.set(b.leader, [b]);
      any = true;
    }
    if (!any) return;
    for (const crew of crews.values()) {
      if (crew.length > 1) crew.sort((x, y) => x.eid - y.eid);
      crew.forEach((b, i) => {
        const rules = b.follow!.lookout!;
        const { look, starts } = lookAt(rules, 1 / deps.dt, tick, i, crew.length);
        b.look = look;
        if (look !== 0 && starts) {
          deps.events.emit({
            type: 'CREW_LOOKED',
            tick,
            entityId: b.eid,
            look,
            seconds: rules.holdSeconds,
          });
        }
      });
    }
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
      if (o === b || o.leaving || Combat.faction[o.eid] !== Combat.faction[b.eid]) continue;
      if (o.state === 'CHASE' || o.state === 'ATTACK' || o.state === 'STUNNED') continue;
      if (o.state === 'WAIT') continue;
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
      if (!isTargetable(c, eid) || letBe(eid)) continue;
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

  /** Sends `b` running after `target` (#482: out of the light). */
  function rush(b: Brain, target: number): void {
    b.target = target;
    if (b.state !== 'CHASE' && b.state !== 'ATTACK') enter(b, 'CHASE');
  }

  /** Sprinting players make noise every tick they sprint. */
  function sprintNoises(tick: number): void {
    for (const eid of query(world, [c.Player, c.Mover, Transform])) {
      if (c.Mover.mode[eid] !== 'SPRINT' || c.Player.connected[eid] !== true) continue;
      const p = at(eid) as { x: number; y: number; z: number };
      loud({ ...p, radius: config.noise.sprint, source: eid, tick });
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
      const level = light.sourceLevelAt({ x, y, z }, b.eid, undefined, shunned(b));
      if (level > bestLevel) {
        bestLevel = level;
        best = { x, z };
      }
    }
    return best;
  }

  /** The shape of light `b` keeps out of (#486): all-round light only, if beams only make it flinch. */
  const shunned = (b: Brain): LightShape | undefined =>
    b.def.light.kind === 'AVOID' && b.def.light.beams ? 'ALL_ROUND' : undefined;

  /**
   * A beam on one that flinches from beams (#486): a step aside, out of the beam's way, on the
   * side of it it already is (so a pack splits round it), at most once per `againMs`.
   */
  function flinchFrom(b: Brain, p: { x: number; y: number; z: number }): AiStateName | undefined {
    const response = b.def.light;
    if (response.kind !== 'AVOID' || !response.beams || b.leaving) return undefined;
    if (b.state === 'FLINCH' || tickNow < (b.flinchAgainAt ?? 0)) return undefined;
    // A bite begun goes through: the beam does not break it off (nor its pose, #310).
    if (b.state === 'ATTACK' || (Combat.state[b.eid]?.action ?? 'NONE') !== 'NONE')
      return undefined;
    const chest = { x: p.x, y: p.y + b.def.body.height * CHEST_HEIGHT, z: p.z };
    const beam = light.beamAt?.(chest, b.eid) ?? null;
    if (!beam || beam.level < response.threshold) return undefined;
    // From the fire's safe ground the beam is nothing to it: it waits out there anyway (#394).
    if (b.def.fearsFire && spares(b, beam.x, beam.z)) return undefined;
    // Across the beam, to the side it is on (by its id when square in it).
    const rx = p.x - beam.x;
    const rz = p.z - beam.z;
    let side = Math.sign(beam.aimX * rz - beam.aimZ * rx);
    if (side === 0) side = b.eid % 2 === 0 ? 1 : -1;
    const nx = -beam.aimZ * side;
    const nz = beam.aimX * side;
    const away = ((response.beams.flinchMs / 1000) * b.def.runSpeed) / 2;
    const to = { x: p.x + nx * away, z: p.z + nz * away };
    b.flinchTo = grid.walkableAt(to.x, to.z, b.def.ai.maxWadeDepth) ? to : null;
    // The one holding the beam has given themselves away: it knows them, and comes on after.
    if (view.targetable(beam.eid)) {
      b.awareness.set(beam.eid, Math.max(b.awareness.get(beam.eid) ?? 0, config.alertAwareness));
      if (b.target === null) b.target = beam.eid;
      if (b.target === beam.eid) {
        b.seenAt = tickNow;
        b.lastKnown = { x: beam.x, z: beam.z };
      }
    }
    b.until = tickNow + ticksIn(response.beams.flinchMs / 1000);
    b.flinchAgainAt = b.until + ticksIn(response.beams.againMs / 1000);
    return 'FLINCH';
  }

  /** Light first: it overrides what the enemy was doing. */
  function answerLight(b: Brain, p: { x: number; y: number; z: number }): AiStateName | undefined {
    const response = b.def.light;
    if (response.kind === 'NONE') return undefined;
    b.lit = light.sourceLevelAt(
      { x: p.x, y: p.y + b.def.body.height * CHEST_HEIGHT, z: p.z },
      b.eid,
      undefined,
      shunned(b),
    );
    // Lying in wait (#491), light sets it off (`WAIT`'s `whenLit`) rather than stunning it or
    // turning it away: its own answer to light counts again once it has burst out.
    if (b.state === 'WAIT') return undefined;
    switch (response.kind) {
      case 'STUNNED_BY':
        // One sent away is not held where it is (#394).
        if (b.leaving) return undefined;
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
        return flinchFrom(b, p);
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
    taunters: readonly { eid: number; x: number; z: number; radius: number; seconds: number }[],
  ): void {
    b.tauntedBy = null;
    if (b.leader !== null || b.def.ai.temperament === 'GUARDED') return;
    // One lying in wait (#491) heeds no taunt: it waits for the one it waits for.
    if (b.state === 'WAIT') return;
    // The one kept on a crew's owner: no taunt or draw takes it off him.
    if ((b.keptOn ?? null) !== null) {
      b.drawnBy = null;
      return;
    }
    // Turned to the owner so that enough go for them (#486): a taunt does not take it back.
    if (tickNow < (b.onOwnerUntil ?? 0)) return;
    let best = Number.POSITIVE_INFINITY;
    for (const t of taunters) {
      if (!hostile(c, b.eid, t.eid)) continue;
      const d = Math.hypot(t.x - p.x, t.z - p.z);
      // Each taunt holds it so long; out of reach, it is forgotten.
      if (d > t.radius) {
        b.tauntSince.delete(t.eid);
        continue;
      }
      const since = b.tauntSince.get(t.eid) ?? tickNow;
      b.tauntSince.set(t.eid, since);
      if (tickNow - since > ticksIn(t.seconds)) continue;
      if (d < best) {
        best = d;
        b.tauntedBy = t.eid;
      }
    }
    // Drawn off its target by a crew member defending its owner (#465): that member, for a while.
    const drawn = b.drawnBy;
    const from = drawn?.off === undefined ? null : at(drawn.off);
    const near = !from || Math.hypot(from.x - p.x, from.z - p.z) <= DRAWN_NO_FARTHER;
    if (drawn && tickNow < drawn.until && isTargetable(c, drawn.eid) && near)
      b.tauntedBy = drawn.eid;
    else b.drawnBy = null;
    const t = b.tauntedBy;
    if (t === null) return;
    // A rush out of the dark keeps to the player it is on till its first blow (#482).
    if (b.rushOn) return;
    b.awareness.set(t, Math.max(b.awareness.get(t) ?? 0, config.alertAwareness));
    if (b.target !== null && b.target !== t && (b.state === 'CHASE' || b.state === 'ATTACK')) {
      b.target = t;
    }
    // A taunt is a call it cannot miss: it knows where the taunter is, seen or not. (Without this,
    // one drawn to a member it never saw had nowhere to go: harmless while the crew always went
    // in, a standstill once a member holds back, #465.)
    if (b.target === t) {
      const there = at(t) as { x: number; z: number };
      b.lastKnown = { x: there.x, z: there.z };
      b.lastKnownAt = tickNow;
      b.seenAt = tickNow;
    }
  }

  /**
   * A foe after a crew member (#465) goes for its owner instead while the owner is within
   * `foesPreferOwnerWithin` of it: the owner is in the fight first, the crew supports. Not one
   * taunted (the taunter wins), not a `GUARDED` one, never a crew member itself.
   */
  function ownerFirst(b: Brain, p: { x: number; z: number }): void {
    const within = deps.foesPreferOwnerWithin ?? 0;
    const t = b.target;
    if (within <= 0 || t === null || b.leader !== null || b.tauntedBy !== null) return;
    if (b.def.ai.temperament === 'GUARDED') return;
    const owner = brains.get(t)?.leader ?? null;
    if (owner === null || !isTargetable(c, owner) || !hostile(c, b.eid, owner)) return;
    const there = at(owner);
    if (!there || Math.hypot(there.x - p.x, there.z - p.z) > within) return;
    b.target = owner;
    b.awareness.set(owner, Math.max(b.awareness.get(owner) ?? 0, config.alertAwareness));
    b.lastKnown = { x: there.x, z: there.z };
    b.lastKnownAt = tickNow;
    b.seenAt = tickNow;
  }

  /**
   * Of two or more foes of a swarming kind (a pack) after one owner and their crew (#486), at least
   * `foesOnOwnerAtLeast` go for the
   * owner: the crew supports, it does not take the whole fight. Those after the crew nearest the
   * owner turn to the owner first, taunted or not (for a while no taunt takes them back); not one
   * in its attack, not a `GUARDED` one.
   */
  function onOwner(): void {
    const share = deps.foesOnOwnerAtLeast ?? 0;
    if (share <= 0) return;
    const by = new Map<number, { onOwner: number; onCrew: Brain[] }>();
    for (const b of brains.values()) {
      const t = b.target;
      if (t === null || b.leader !== null || b.def.ai.temperament === 'GUARDED') continue;
      if (Combat.state[b.eid]?.action === 'DEFEATED') continue;
      // Packs only: a kind that swarms. Turning lone fighters such as the Hollowed onto the owner
      // let the crew bite them unopposed, and its share of the fight went up, not down.
      if (!b.def.ai.swarm) continue;
      const lead = brains.get(t)?.leader ?? null;
      const owner = lead ?? t;
      if (!hostile(c, b.eid, owner)) continue;
      let g = by.get(owner);
      if (!g) by.set(owner, (g = { onOwner: 0, onCrew: [] }));
      if (lead === null) g.onOwner++;
      else g.onCrew.push(b);
    }
    for (const [owner, g] of by) {
      if (g.onCrew.length === 0 || !isTargetable(c, owner)) continue;
      const there = at(owner);
      if (!there) continue;
      // A fight of one foe is the crew's to take (a taunt, #465); two or more are a pack.
      const total = g.onOwner + g.onCrew.length;
      if (total < 2) continue;
      const needed = Math.ceil(share * total);
      const free = g.onCrew
        .filter((b) => b.state !== 'ATTACK')
        .map((b) => {
          const p = at(b.eid);
          return { b, d: p ? Math.hypot(p.x - there.x, p.z - there.z) : Infinity };
        })
        .sort((a, z) => a.d - z.d || a.b.eid - z.b.eid);
      let on = g.onOwner;
      for (const { b } of free) {
        if (on >= needed) break;
        b.target = owner;
        b.tauntedBy = null;
        b.onOwnerUntil = tickNow + ticksIn(ON_OWNER_SECONDS);
        b.awareness.set(owner, Math.max(b.awareness.get(owner) ?? 0, config.alertAwareness));
        b.lastKnown = { x: there.x, z: there.z };
        b.lastKnownAt = tickNow;
        b.seenAt = tickNow;
        on++;
      }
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
    // Its owner back in the light at night (#482): it breaks off a foe out in the dark and keeps
    // by them.
    const lead = b.leader !== null ? at(b.leader) : null;
    if (
      there &&
      lead &&
      b.follow?.tactic.staysInLight &&
      view.firelit!(lead) === true &&
      view.firelit!(there) === false
    ) {
      b.target = null;
      enter(b, 'FOLLOW');
      return;
    }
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

    // Out in the dark anywhere, tonight's wave hunts them (#482) ...
    huntOutOfTheLight(
      brains.values(),
      view,
      fighters,
      (b, eid) => view.isThreat(b, eid),
      config.alertAwareness,
      rush,
      (b) => enter(b, 'PATROL'),
    );
    // ... and out of the fire's light, they come at once (#482).
    rushOutOfTheLight(
      brains.values(),
      view,
      fighters,
      (b, eid) => view.isThreat(b, eid),
      config.alertAwareness,
      rush,
      rushStage,
    );
    for (const b of brains.values()) CombatControl.buttons[b.eid] = 0;
    takeTurns(brains.values(), turns);
    lookouts(tick);
    keepOneOn(tick);
    // Crew members taunting (#465: a `GUARDIAN`): where they stand, and how far it reaches.
    const taunters: { eid: number; x: number; z: number; radius: number; seconds: number }[] = [];
    for (const b of brains.values()) {
      const taunt = b.follow?.tactic.taunt;
      const p = taunt ? at(b.eid) : null;
      if (taunt && p && isTargetable(c, b.eid)) {
        taunters.push({ eid: b.eid, x: p.x, z: p.z, radius: taunt.radius, seconds: taunt.seconds });
      }
    }

    onOwner();
    for (const b of brains.values()) {
      const p = at(b.eid);
      if (!p) continue;
      // A crew member's home is wherever its leader is (#465): its leash goes with them; told to
      // keep somewhere, it is there.
      const lead = b.leader === null ? null : at(b.leader);
      const anchor = b.order?.anchor ?? null;
      if (anchor) b.home = { x: anchor.x, z: anchor.z };
      else if (lead) b.home = { x: lead.x, z: lead.z };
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
        // The lookout's glance (#465): only the growl reads it.
        if (b.follow?.lookout && (b.look !== 0 || b.glanced.size > 0))
          glance(
            b.def,
            { ...p, yaw: (Transform.yaw[b.eid] as number) + b.look },
            senses,
            b.glanced,
            b.look !== 0,
          );
        taunted(b, p, taunters);
        ownerFirst(b, p);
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
      // The forest falls quiet before the first rush of a step-out (#482): it waits where it stands.
      if (b.rushWaits) {
        goTo(b, null, 'STOP');
        b.buttons = 0;
      }
      // Inside the camp fire's keep-out it starts no blow (#52): it is there only because the fire
      // grew over it, and it strikes no one from there.
      const fire = keepOut(b);
      CombatControl.buttons[b.eid] = fire && insideKeepOut(fire, p.x, p.z) ? 0 : b.buttons;
      b.buttons = 0;
      CombatControl.yaw[b.eid] = aimYaw(b, p);
    }

    // Who has set off to rush someone screams (#482): after them, able to reach them (out of the
    // light of a fire it fears), and running at them now (or already striking), never one that
    // is about to wait. The one that leads a step-out's rush always does. One hunting them from
    // far off screams at the rush, within its `rushOutOfLight` of them, not along the way.
    for (const b of brains.values()) {
      const there =
        b.def.sounds?.rush !== undefined &&
        b.target !== null &&
        (b.state === 'ATTACK' || (b.state === 'CHASE' && b.pace === 'RUN' && b.goal !== null))
          ? view.position(b.target)
          : null;
      const from = there && view.position(b.eid);
      const reach = b.def.ai.rushOutOfLight;
      // ... with a clear run at them: no fire's light it keeps from between (it goes round that).
      const near =
        reach <= 0 ||
        (!!from &&
          !!there &&
          Math.hypot(there.x - from.x, there.z - from.z) <= reach &&
          !(b.def.fearsFire && lightBetween(b, view, from, there, lightReach(b))));
      const rushing =
        there !== null && near && !b.rushWaits && (!b.def.fearsFire || outOfLight(b, view, there));
      if (rushing && b.rushing !== b.target) {
        const lead = b.rushOn?.eid === b.target && rushStage.leads(b.target!, b.eid);
        voices.started(b.eid, b.target, tick, lead);
      }
      b.rushing = rushing ? b.target : null;
    }
    voices.tick(tick);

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

  /**
   * The push away from enemies closer than the gap, as a velocity. One in the middle of a blow is
   * not moved off its target for the last quarter of it: the others make the room. `fights`: it has
   * a place at its target (#372), where they all come together, and is held off more firmly. Along the
   * fire's edge that would stop one who walks.
   */
  function separation(
    eid: number,
    p: { x: number; z: number },
    striking: boolean,
    fights: boolean,
  ): { x: number; z: number } {
    const tall = Math.max(1, (Hitbox.height[eid] ?? 0) / PERSON);
    const gap = config.separationGap * tall * (striking ? 0.75 : 1);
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
          const want = r + (Hitbox.radius[other] ?? 0) + gap;
          const d2 = dx * dx + dz * dz;
          if (d2 >= want * want) continue;
          const d = Math.sqrt(d2);
          // Exactly on top of each other: part by entity id, the same on every run.
          const ux = d > 1e-4 ? dx / d : eid < other ? 1 : -1;
          const uz = d > 1e-4 ? dz / d : 0;
          const share = fights ? Math.min(1, (2 * (want - d)) / gap) : (want - d) / want;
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
   * The step back from whom it fights when they stand too near, as a velocity (#372): a body pressed
   * into the player's hides itself behind them, and every blow either strikes. By where they stand, not
   * by how hard they push: one who follows it still gets to it.
   */
  function givesRoom(b: Brain, p: { x: number; z: number }): { x: number; z: number } | null {
    const to = b.target === null ? null : at(b.target);
    if (!to || (b.state !== 'ATTACK' && b.state !== 'CHASE')) return null;
    const dx = p.x - to.x;
    const dz = p.z - to.z;
    const theirs = Hitbox.radius[b.target as number] ?? 0;
    const want =
      theirs +
      Math.min((Hitbox.radius[b.eid] ?? 0) + FOE_GAP, Math.max(0, view.attackReach(b) - FOE_REACH));
    const d = Math.hypot(dx, dz);
    if (d >= want || d < 1e-4) return null;
    const speed = FOE_BACK * Math.min(1, (want - d) / FOE_EASE);
    return { x: (dx / d) * speed, z: (dz / d) * speed };
  }

  /**
   * The velocity its attack carries it forward at (#369), or null when it does not: along the way
   * its body faces, never into light it avoids, water it does not wade, or a drop.
   */
  function lunge(
    b: Brain,
    p: { x: number; y: number; z: number },
    combat: { action: string; elapsed: number; attack?: ResolvedAttack | null } | undefined,
  ): { x: number; z: number } | null {
    const attack = combat && ATTACKS.has(combat.action) ? combat.attack : null;
    const to = b.target === null ? null : at(b.target);
    if (!combat || !attack?.lungeMax || !to) {
      b.targetWas = null;
      return null;
    }
    const began = tickNow - combat.elapsed;
    if (began !== b.lungeOf) {
      b.lungeOf = began;
      b.lunged = 0;
    }
    const was = b.targetWas ?? to;
    b.targetWas = { x: to.x, z: to.z };
    const yaw = Transform.yaw[b.eid] as number;
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    const speed = lungeSpeed(
      attack,
      combat.elapsed,
      b.lunged,
      {
        ahead: (to.x - p.x) * fx + (to.z - p.z) * fz,
        away: ((to.x - was.x) * fx + (to.z - was.z) * fz) / deps.dt,
        want:
          Math.min(view.attackReach(b), attack.lungeTo ?? Infinity) +
          (Hitbox.radius[b.target as number] ?? 0),
      },
      b.def.runSpeed,
    );
    if (speed <= 0) return null;
    // Short of the camp fire's safe zone (#52), whoever it is after.
    const step = speed * deps.dt;
    const zone = deps.fireZone?.() ?? null;
    if (fireBars(zone, b.def.fearsFire, p.x + fx * step, p.z + fz * step, b.def.body.radius))
      return null;
    const ahead = step + (Hitbox.radius[b.eid] ?? 0);
    const x = p.x + fx * ahead;
    const z = p.z + fz * ahead;
    if (!grid.lineClear(p.x, p.z, x, z, b.def.ai.maxWadeDepth)) return null;
    if (b.def.light.kind === 'AVOID') {
      const chest = { x, y: p.y + b.def.body.height * CHEST_HEIGHT, z };
      if (light.sourceLevelAt(chest, b.eid, undefined, shunned(b)) >= b.def.light.threshold)
        return null;
    }
    b.lunged += step;
    return { x: fx * speed, z: fz * speed };
  }

  /**
   * Pull a swing `eid` has under way, wind-up or strike, before it lands (#52: nothing strikes
   * from inside the fire's keep-out, nor at anyone in the safe ground). Its recovery, if any, is skipped too; nothing else changes.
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
  /** The camp fire's light at night (#482: the crew keeps in it with its owner), or null. */
  function nightLight(): KeepOut | null {
    if (deps.phase() !== 'NIGHT') return null;
    const zone = deps.fireZone?.() ?? null;
    return zone && zone.radius > 0 ? { x: zone.x, z: zone.z, r: zone.radius } : null;
  }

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
      if (combat?.action === 'STAGGER' || Combat.push[eid]) b.heldAt = tick;

      // The campfire rule (#52): inside the fire's keep-out, the shortest way out, whatever it
      // was doing; a goal inside is moved to the edge, and the state hears it was blocked.
      const out = keepOut(b);
      const inside = out !== null && insideKeepOut(out, p.x, p.z);
      // Nor lands one it had started: the swing is pulled before any blow is dealt this tick.
      // Nor one at somebody who has got to the safe ground meanwhile (#394).
      if (inside || (attacking && sheltered(b))) pullBlow(eid);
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
          const speed = Math.min(
            (b.pace === 'RUN' ? runUpSpeed(b.def, (tick - b.heldAt) * deps.dt) : b.def.walkSpeed) *
              (mods?.speedFactor ?? 1),
            b.speedCap ?? Number.POSITIVE_INFINITY,
          );
          let ux = dx / d;
          let uz = dz / d;
          // Light it avoids stops it at the edge (the campfire rule): it never steps in.
          if (b.def.light.kind === 'AVOID') {
            const ahead = { x: p.x + ux, y: p.y + b.def.body.height * CHEST_HEIGHT, z: p.z + uz };
            if (light.sourceLevelAt(ahead, eid, undefined, shunned(b)) >= b.def.light.threshold) {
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
      if (!b.watched && b.state !== 'STUNNED') {
        const go = lunge(b, p, combat);
        if (go) {
          vx = go.x;
          vz = go.z;
        }
      }
      // Make room for each other, unless held (stunned, watched, staggered, down).
      const held =
        b.watched ||
        b.state === 'STUNNED' ||
        combat?.action === 'DEFEATED' ||
        (mods?.speedFactor ?? 1) === 0;
      if (!held) {
        const striking = combat?.action === 'LIGHT_ATTACK' || combat?.action === 'HEAVY_ATTACK';
        // Held off firmly at a place at its target (#372), and as one of a crew (#465): they run
        // at their leader's pace round them, and a soft push would let them run through each other.
        const push = separation(eid, p, striking, b.turn !== null || b.state === 'FOLLOW');
        // (Not in the blow itself: that is measured from where it stands.)
        const blow = striking && combatPhase(combat) !== 'RECOVERY';
        const back = blow ? null : givesRoom(b, p);
        if (back) {
          // (On its way in it stops there: the step back is not taken off its run.)
          const into = Math.min(0, (vx * back.x + vz * back.z) / (back.x ** 2 + back.z ** 2));
          push.x += back.x * (1 - into);
          push.z += back.z * (1 - into);
        }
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
              undefined,
              shunned(b),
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
      b.summoned = false;
      b.returning = true;
      enter(b, 'PATROL');
    },
    summon(eid, x, z) {
      const b = brains.get(eid);
      // One sent away for good is not called back.
      if (!b || b.leaving) return;
      b.home = { x, z };
      b.campHome = { x, z };
      b.hunting = null;
      b.summoned = true;
      b.returning = true;
      enter(b, 'PATROL');
    },
    lieInWait(eid, w) {
      const b = brains.get(eid);
      if (!b) return;
      b.lying = {
        ...w,
        cover: w.cover ?? null,
        picture: w.picture ?? null,
        fairMs: w.fairMs ?? 0,
        inPictureSince: null,
        setOffAt: null,
        seenAt: null,
        screamAt: null,
      };
      // Who looks at it decides when it may run (fairness): a stalker is watched already.
      if (!b.def.ai.movesOnlyWhenUnseen) {
        deps.observation.watch(eid, {
          range: config.playerViewRange,
          height: b.def.body.height * CHEST_HEIGHT,
          radius: b.def.body.radius,
          top: b.def.body.height * (1 - CHEST_HEIGHT),
        });
      }
      enter(b, 'WAIT');
    },
    sendAway(eid, x, z) {
      const b = brains.get(eid);
      if (!b) return;
      b.target = null;
      // Off for good (#400): no hunt or rush out of the dark goes on (#482).
      b.hunting = null;
      b.rushOn = null;
      b.lastKnown = null;
      b.awareness.clear();
      b.leaving = true;
      runtime.setHome(eid, x, z);
    },
    leaving: (eid) => brains.get(eid)?.leaving === true,
    after(eid, within) {
      const out: number[] = [];
      const there = at(eid);
      for (const b of brains.values()) {
        if (b.def.ai.temperament !== 'HUNTER' || b.leaving) continue;
        if (within === undefined) {
          if (b.target !== eid && (b.awareness.get(eid) ?? 0) < config.alertAwareness) continue;
        } else {
          const p = at(b.eid);
          if (!p || !there || Math.hypot(p.x - there.x, p.z - there.z) > within) continue;
        }
        const other = mostAware(b, view);
        if (other && other.eid !== eid && other.awareness >= config.alertAwareness) continue;
        out.push(b.eid);
      }
      return out;
    },
    atPeace: (eid) => letBe(eid),
    letBe(eid, untilTick) {
      if (untilTick > tickNow) peace.set(eid, untilTick);
      else peace.delete(eid);
    },
    peaceEnds() {
      let end: number | null = null;
      for (const until of peace.values())
        if (until > tickNow && (end === null || until > end)) end = until;
      return end;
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
    crewMayFight(eid) {
      return brains.get(eid)?.def.ai.ignoredByEnemies !== true;
    },
    order(eid, order) {
      const b = brains.get(eid);
      if (!b || b.leader === null) return;
      b.order = order;
      const foe = order?.target ?? null;
      if (foe !== null && isTargetable(c, foe)) {
        // Sent at a foe: it knows where it is, and goes.
        b.awareness.set(foe, Math.max(b.awareness.get(foe) ?? 0, config.alertAwareness));
        b.joined.add(foe);
        b.target = foe;
        if (b.state !== 'CHASE' && b.state !== 'ATTACK') enter(b, 'CHASE');
        return;
      }
      // Told to keep somewhere else, it leaves a fight it was in there.
      if (order?.anchor && (b.state === 'CHASE' || b.state === 'ATTACK')) {
        const t = b.target === null ? null : at(b.target);
        const a = order.anchor;
        if (!t || Math.hypot(t.x - a.x, t.z - a.z) > order.radius) {
          b.target = null;
          enter(b, 'FOLLOW');
        }
      }
    },
    glimpsed(eid) {
      const b = brains.get(eid);
      if (!b) return [];
      const out: number[] = [];
      for (const [foe, a] of b.glanced) {
        if (a >= config.alertAwareness && isTargetable(c, foe) && view.isThreat(b, foe)) {
          out.push(foe);
        }
      }
      return out.sort((x, y) => x - y);
    },
    edgeWatch(eid) {
      return brains.get(eid)?.edgeWatch ?? null;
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
        turn: null,
        turnUntil: -1,
        turnAt: -1,
        answers: false,
        waryUntil: 0,
        leaving: false,
        heldAt: -Infinity,
        lunged: 0,
        lungeOf: -1,
        targetWas: null,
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
        look: 0,
        glanced: new Map(),
        tauntedBy: null,
        joined: new Set(),
        struckBy: new Set(),
        tauntSince: new Map(),
        nearOwnerSince: new Map(),
        shriekReadyAt: tickNow,
        swarmSlot: null,
        swarmUntil: 0,
        summoned: false,
        besieging: false,
        siegeFrom: null,
        siegeSince: tickNow,
        siegeLook: tickNow,
        turnedAt: -1000,
        prowlAgain: tickNow,
        prowlAt: 0,
        placeAgain: tickNow,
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
    spares(eid, x, z, target) {
      const b = brains.get(eid);
      if (b === undefined) return false;
      const back = b.strikeBack;
      if (back && target === back.by && tickNow < back.until) return false;
      return spares(b, x, z);
    },
    attackTurnRate(eid) {
      const b = brains.get(eid);
      if (!b) return undefined;
      const own = b.def.ai.attackTurnRateDegrees * DEG;
      return Math.min(own, Combat.state[eid]?.attack?.turnMax ?? Infinity);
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
        leaving: b.leaving,
      };
    },
    grid,
    counters,
  };
  return runtime;
}
