import type { CrewTactic, EnemyDef } from '@fch/content';
import type { Rng } from '@fch/shared';
import type { AiConfig } from './config';
import type { LookoutRules } from './lookout';
import { heldOff } from './firelight';
import type { PathPoint } from './nav/path';
import type { CrewFight } from './crew-fight';

/** The states an enemy can be in (#44). */
export const AI_STATES = [
  'IDLE',
  'PATROL',
  'INVESTIGATE',
  'CHASE',
  'ATTACK',
  'FLEE',
  'STUNNED',
  /** A thief (#50) goes to a cache and takes one item. */
  'STEAL',
  /** A thief with an item runs for the dark, and is gone. */
  'ESCAPE',
  // Fliers (#47): on a perch, dropping on someone, climbing back.
  'PERCH',
  'DIVE',
  'RETREAT',
  /** A crew member (#465) keeps beside the player it belongs to. */
  'FOLLOW',
  /** A beam on it (#486): it flinches aside for a moment, then comes on. */
  'FLINCH',
  /** Lying in wait for one player (#491, a staged scare). */
  'WAIT',
] as const;

/** The states a flier (`def.flight`) may be in; it is never in another. */
export const FLIER_STATES: ReadonlySet<AiStateName> = new Set(['PERCH', 'DIVE', 'RETREAT']);

/** A point in the world, metres. */
export interface FlyPoint {
  x: number;
  y: number;
  z: number;
}
export type AiStateName = (typeof AI_STATES)[number];

/** How fast it wants to go. */
export type Pace = 'STOP' | 'WALK' | 'RUN';

/** One enemy's mind: everything the AI keeps about it between ticks. */
/** A crew member's command from its owner (#465), as the AI keeps it. */
export interface CrewOrder {
  /** Where it keeps to, or null (it goes with its owner). */
  readonly anchor: { x: number; z: number } | null;
  /** How far from `anchor` it takes on a foe, metres. */
  readonly radius: number;
  /** The foe it was sent at, or null. */
  readonly target: number | null;
  /**
   * Guarding (#465): the camp fire's safe ground. Its owner on it, it keeps their pace; off it, it
   * bites as it can. Absent: it keeps their pace while they are near its foe (`PACED_WITHIN`).
   */
  readonly camp?: { readonly x: number; readonly z: number; readonly radius: number } | null;
}

/**
 * A commanded member (#465) keeps its owner's pace (bites in the openings he makes, with the
 * self-opening) while he is within this of its foe, metres; farther off it bites as it can. An
 * order is never the way round the pace.
 */
export const PACED_WITHIN = 10;

export interface Brain {
  readonly eid: number;
  readonly def: EnemyDef;
  /**
   * Where it spawned: patrols circle it, the leash measures from it. Moved only by
   * `AiRuntime.setHome` (#64: a wild chihuahua leading a player).
   */
  home: PathPoint;
  state: AiStateName;
  /** Tick the current state began. */
  enteredAt: number;
  /** Tick a timed state (idle pause, search, stun) ends. */
  until: number;

  /** The target it is after, or null. */
  target: number | null;
  /** Where the target (or a noise worth a look) was last known, and when. */
  lastKnown: PathPoint | null;
  lastKnownAt: number;
  /** Tick the target was last seen (not just heard). */
  seenAt: number;
  /** Awareness of each noticed fighter, 0–1. */
  readonly awareness: Map<number, number>;
  /** Noises after this one (`NoiseField.latest` when it last listened) are still unheard. */
  heardUpTo: number;

  /** Where it is going and how fast. */
  goal: PathPoint | null;
  pace: Pace;
  /** Waypoints to the goal (empty: straight there). */
  path: PathPoint[];
  /** The goal the path was found for, and when. */
  pathGoal: PathPoint | null;
  pathAt: number;
  /** Waiting for a path search. */
  pathQueued: boolean;
  /** Searches in a row that could not reach the goal, the goal they failed for, and the backoff. */
  pathFails: number;
  failedGoal: PathPoint | null;
  pathRetryAt: number;
  /** The goal cannot be reached (light it avoids, or no way): states choose something else. */
  blocked: boolean;
  /** Stuck check: where it was, and when. */
  stuckAt: PathPoint;
  stuckSince: number;
  /** How many times in a row it was found stuck there, a new path each time and none of them out. */
  stuckTimes: number;

  /** Where to face when it is not walking (a target, a noise); null: face the way it walks. */
  face: PathPoint | null;
  /**
   * The most it moves at this tick, m/s, below its pace's own speed; unset: its pace's speed. A
   * crew member (#465) keeps its leader's speed this way rather than running past its place.
   */
  speedCap?: number;
  /**
   * Gave up a chase at its leash and is walking home: it notices nothing until it is back near
   * home, so the player it left cannot lead it off its leash again on the way.
   */
  returning: boolean;
  /**
   * Called to a chase by another of its kind (#46): it comes, but does not call others in turn
   * until it has calmed down (idle or patrolling) again.
   */
  called: boolean;
  /** Buttons to hold this tick (attacks: one tick). */
  buttons: number;
  /** Earliest tick for its next attack. */
  attackReadyAt: number;
  /** Whether it was in an attack last tick (its end starts the cooldown). */
  attacking: boolean;
  /** Whom it has a place at to strike, until when unless it does, and when it last had one (#372). */
  turn: number | null;
  turnUntil: number;
  turnAt: number;
  /** It was struck while it waited its turn. */
  answers: boolean;
  /** Sent away for good (#394): it heeds no one on its way, unless it is struck. */
  leaving: boolean;
  /** Struck from inside the camp fire's light, it keeps further out of it until this tick (#394). */
  waryUntil: number;
  /** The last tick a blow held it, staggered or pushed back: it runs up again from there (#310). */
  heldAt: number;
  /**
   * Lying in wait (#491, a staged scare), or null: for whom, when it sets off, and when it was
   * first seen by them and screamed (ticks).
   */
  lying?: {
    scareId: string;
    player: number;
    within: number;
    whenLit: boolean;
    beatMs: number;
    setOffAt: number | null;
    seenAt: number | null;
    screamAt: number | null;
    /** The trunk it keeps between itself and them while it waits, or null (in the open). */
    cover: { x: number; z: number; r: number } | null;
    /** #505: it sets off only once in their picture this long (degrees either side, ms), or null. */
    picture: { halfAngle: number; holdMs: number } | null;
    /** Since when it has been in their picture without a break (ticks), or null. */
    inPictureSince: number | null;
    /** #505: its first blow no sooner than this after the first warning, ms (0: the day's or night's). */
    fairMs: number;
  } | null;
  /** How far it has gone forward in the current attack, metres (#369). */
  lunged: number;
  /** The tick that attack began: another one starts from nothing, however the last one ended. */
  lungeOf: number;
  /** Where its target stood last tick while it attacks (how fast that moves), or null. */
  targetWas: PathPoint | null;
  /** Earliest tick light may stun it again. */
  stunReadyAt: number;
  /** Light from sources at it, 0–1 (last perception). */
  lit: number;
  /** A player is looking at it (the stalker rule freezes it). */
  watched: boolean;
  /** What it flees from: a threat's position, or the light's brightest side. */
  fleeFrom: PathPoint | null;
  /** Which way of the fan round "straight away" its flight tries now (#393), from 0. */
  fleeTry: number;
  /** Cornered, it does not flee again before this tick (#393). */
  fleeAgainAt: number;
  /** Where it flinches to out of a beam, and not again before this tick (#486). */
  flinchTo?: PathPoint | null;
  flinchAgainAt?: number;
  /** Turned to a crew's owner (#486: `foesOnOwnerAtLeast`): no taunt takes it before this tick. */
  onOwnerUntil?: number;
  /** When its flight is next checked for ground gained, and how far from the threat it was (#393). */
  fleeCheckAt: number;
  fleeCheckAway: number;
  /** A `GUARDED` one fights this foe (it hit it, or ignored a warning) until `provokedUntil`. */
  provokedBy: number | null;
  provokedUntil: number;
  /** Earliest tick a shrieker (#49) may shriek again. */
  shriekReadyAt: number;
  /** A swarmer's place round its target this chase, radians from +X, or null once given up (#49). */
  swarmSlot: number | null;
  /** The tick a swarmer gives its place up and goes straight in, reached or not (#49). */
  swarmUntil: number;
  /**
   * It was called to its home by the night (#51): it hurries there from afar, and heeds whoever it
   * meets once inside its leash, not only when it has arrived.
   */
  summoned: boolean;
  /** Laying siege to a burning camp fire: where it last got to and when, and its next look. */
  besieging: boolean;
  siegeFrom: PathPoint | null;
  siegeSince: number;
  siegeLook: number;
  /** Kept off someone by the fire: when it last had to turn back, and when it next thinks again. */
  turnedAt: number;
  prowlAgain: number;
  /** Its place in the row before the fire, as a bearing from it, and when it looks for it again. */
  prowlAt: number;
  placeAgain: number;
  /** Which way it prowls round the camp fire's edge when its target is inside (#52): 1 or −1. */
  prowlDir: number;
  /**
   * Struck from inside the fire's light by `by` within its reach (#482): it may strike that one
   * back, in the light or not, until `until` (ticks).
   */
  strikeBack?: { by: number; until: number } | null;
  /** Waiting out of the light, it darts in to the very edge until this tick (#482: a feint). */
  feintUntil?: number;
  /** Laying siege: the nearest foe it could strike, wherever they are (#482), and its place
   * round the fire from that foe's bearing, radians (it keeps near them). */
  siegeNear?: PathPoint | null;
  /** Whom it is rushing now (#482: it screamed as it began), or null. */
  rushing?: number | null;
  /** It waits for the forest to fall quiet before it rushes (#482). */
  rushWaits?: boolean;
  /**
   * The player a rush out of the dark is on (#482): it keeps them its target until its first blow
   * at them is over (`struck`), or, once they are back in the light, for `FOLLOWS_HOME` more
   * (`home`: from when), pacing at the edge in their sight.
   */
  rushOn?: {
    eid: number;
    struck: boolean;
    ended: boolean;
    home: number | null;
  } | null;
  /** The player its rush is spent on (its first blow over): no new one at them till they are back in the light. */
  rushSpent?: number | null;
  /** Called to a camp (#51): where, so a hunt out into the dark can go back to it (#482, `hunt.ts`). */
  campHome?: { x: number; z: number } | null;
  /** The player out of the light it hunts (#482), and when it next looks where they are now. */
  hunting?: number | null;
  huntLook?: number;
  siegeSlot?: number;
  /** Barred on its way to that place, it prowls as it will until this tick. */
  slotAgain?: number;
  /** A flier (#47): the perch it sits on or makes for, or null. */
  perch: FlyPoint | null;
  /** A flier: where it flies straight to, and how fast (m/s); null: it holds still. */
  flyTo: FlyPoint | null;
  flySpeed: number;
  /** A flier: no dive before this tick; a dive gives up at `diveUntil`; it has struck this dive. */
  diveReadyAt: number;
  diveUntil: number;
  struck: boolean;

  /** A thief (#50): the item it carries off, or null. */
  carrying: string | null;
  /** Where it robbed what it carries: it is gone only once `escapeDistance` from here. */
  robbedAt: PathPoint | null;
  /** The cache it is raiding, or null. */
  raid: number | null;
  /** Earliest tick it may set out on a raid (after a failed one). */
  raidReadyAt: number;
  /** Earliest tick for its next `SNEAK` line. */
  sneakLineAt: number;
  /** Whether it was held by being watched last tick (it says a `SNEAK` line as it moves on). */
  wasWatched: boolean;
  /** Its health last tick (a blow makes a thief drop what it carries). */
  healthWas: number;
  /**
   * A crew member (#465): the player it belongs to, and how near it keeps. Its home goes with
   * them (so its leash is measured from them). Null for everything else.
   */
  leader: number | null;
  follow: CrewFollow | null;
  /** Radians its look is turned from its facing (#465, the lookout). */
  look: number;
  /** What its lookout has glanced at, and how sure it is (perception.ts `glance`): growl only. */
  glanced: Map<number, number>;
  /** A crew member taunting it (#465: a `GUARDIAN` near it): it goes for that one first. */
  tauntedBy: number | null;
  /** A crew member's foes it is free to fight (#465): its owner's fight, or its own, has begun. */
  joined: Set<number>;
  /** The foe out in the dark it stands guard against at the light's edge, growling (#482). */
  edgeWatch?: number | null;
  /** Foes that struck it (#465): a taunting member holds them, unless it must defend itself. */
  struckBy: Set<number>;
  /** A crew member's place in a fight (#481: crew-fight.ts). */
  crewFight?: CrewFight;
  /**
   * Its owner's command (#465), when it is not simply following: it keeps to `anchor` (its place
   * when told to hold, or by the camp fire) and fights only foes within `radius` of it, or goes
   * for `target`. Null: it follows.
   */
  order?: CrewOrder | null;
  /** When this crew member last bit (#465: the crew takes its bites in turn). */
  lastBiteAt?: number;
  /**
   * A crew member drew this foe off its owner (#465: it sprang at the foe that struck them): the
   * foe goes for it, as for a taunt, till `until`.
   */
  drawnBy?: { eid: number; until: number; off?: number } | null;
  /**
   * The crew owner it keeps to (#465): the one foe left on him while the rest fight his dogs. No
   * taunt or draw takes it off him while it is fit.
   */
  keptOn?: number | null;
  /** The crew member that last bit it, and when (#481): it turns on it now and then. */
  bitten?: { by: number; at: number } | null;
  /** The crew member its blow now under way is aimed at, instead of its target (#481). */
  swipingAt?: number | null;
  /** It may turn on a crew member again from this tick. */
  swipeAgainAt?: number;
  /** A taunted foe: since when each taunter's taunt has held it, ticks (#465). */
  tauntSince: Map<number, number>;
  /** A crew member's: since which tick each foe has stood within its `standOff` of its owner. */
  nearOwnerSince: Map<number, number>;
}

/** How near a crew member keeps to its leader (the preset's `crew.inWorld`), metres. */
export interface CrewFollow {
  /** It keeps within this, and walks back once further. */
  readonly radius: number;
  /** Further than this, it runs. */
  readonly runBeyond: number;
  /** Its place round its leader, radians from straight behind them (members spread out). */
  readonly slot: number;
  /** How it fights: its role's tactic (`crew.inWorld.roles`). */
  readonly tactic: CrewTactic;
  /** How it keeps a lookout over its owner's back, or null for none. */
  readonly lookout: LookoutRules | null;
}

/** A store a thief raids (#50: the camp stash). */
export interface AiCache {
  readonly id: number;
  /** Its centre on the ground. */
  readonly at: { x: number; y: number; z: number };
  readonly radius: number;
}

/** What a state may read and do (`runtime.ts` builds it each tick). */
export interface AiView {
  /** Whether player `player` sees enemy `eid` now (#491; only enemies the sim watches). */
  seenBy(eid: number, player: number): boolean;
  /** Whether `player` sees `eid` within `halfAngle` degrees either side of their look (#505). */
  inPicture(eid: number, player: number, halfAngle: number): boolean;
  /** `b` screams at `target` now, leading (#491: a scare bursts). */
  scream(b: Brain, target: number): void;
  /** `b`'s scare bursts at `player`, `distance` metres off (#491). */
  burst(b: Brain, player: number, distance: number): void;
  /** Whether it is night. */
  night(): boolean;
  readonly tick: number;
  readonly config: AiConfig;
  readonly rng: Rng;
  /** Ticks in `seconds`. */
  ticks(seconds: number): number;
  /** Where an entity stands (feet), or null if it is gone. */
  position(eid: number): { x: number; y: number; z: number } | null;
  /** Which way a player looks (yaw, radians), or null for anyone else. */
  looks(eid: number): number | null;
  /** Which way an entity faces, radians (0 when it is gone). */
  yaw(eid: number): number;
  /** How fast an entity moves over the ground, m/s (x, z), or null when it is gone. */
  velocity?(eid: number): { x: number; z: number } | null;
  /** Whether it may still be chased (#42's downed rules decide, through `isTargetable`). */
  targetable(eid: number): boolean;
  /** Its health as a share of its maximum. */
  healthShare(eid: number): number;
  /** From `a`'s centre to `b`'s body (its hit capsule), metres; 0 when inside it. */
  toBody(a: number, b: number): number;
  /** How close a target's body must be for this enemy to swing at it (its weapon and content). */
  attackReach(b: Brain): number;
  /** Whether this enemy may stand at `point`: ground it walks or wades, out of light it avoids. */
  walkable(b: Brain, point: PathPoint): boolean;
  /** A random walkable point within `radius` of `around` for this enemy, or null. */
  walkablePointNear(b: Brain, around: PathPoint, radius: number): PathPoint | null;
  /** Whether the fighter is free to start an attack (not attacking, staggered or down). */
  free(eid: number): boolean;
  /**
   * A flier's perch (#47): the nearest free perch with its `perchTag` within `perchRadius` of
   * home, other than `avoid`; with none, a point `hoverHeight` above home.
   */
  perchFor(b: Brain, avoid?: FlyPoint | null): FlyPoint;
  /** Whether `point` is in light it shuns (an `AVOID` creature, at or past its threshold). */
  shuns(b: Brain, point: FlyPoint): boolean;
  /** Whether light from sources at chest height over `point` is more than `b` puts up with. */
  tooBright(b: Brain, point: PathPoint): boolean;
  /** Whether another enemy stands in `b`'s way from `from` towards `to`, a step or two ahead. */
  taken(b: Brain, from: PathPoint, to: PathPoint): boolean;
  /**
   * `b`'s place in the row of those kept off `target` by the camp fire at `out` (#52), by their
   * angle round it from `towards`: its number from one end, and how many there are.
   */
  inRow(
    b: Brain,
    target: number,
    out: { x: number; z: number; r: number },
    towards: number,
  ): { at: number; of: number };
  /** Whether it may begin a strike at `target` now: fewer are at it than it allows (#372). */
  mayStrike(b: Brain, target: number): boolean;
  /** Which way round `target` leads away from the attacker nearest beside `b`, at `angle` (1 or -1). */
  crowdedFrom(b: Brain, target: number, angle: number): 1 | -1;
  /**
   * The camp fire's keep-out for `b` (#52): its safe zone grown by `b`'s body, or null (the fire
   * is out, there is none, or `b` does not fear fire). Nothing that fears fire stands inside it.
   */
  keepOut(b: Brain): { x: number; z: number; r: number } | null;
  /**
   * At night, whether `p` is in the camp fire's light (its safe zone, #482); null by day, or with
   * no fire lit, when the light makes no difference to the crew.
   */
  firelit?(p: { x: number; z: number }): boolean | null;
  /**
   * Whether `eid`'s blow now at `target` is the first blow of this step-out's rush at them (#482):
   * the first to ask, within a step-out, is.
   */
  opensRush?(target: number, eid: number): boolean;
  /** The camp fire's light at night (#482), or null by day or with none: its centre and reach. */
  nightLight?(): { x: number; z: number; r: number } | null;
  /** Whether `b`'s target stands in the safe ground of a burning fire `b` fears (#394). */
  sheltered(b: Brain): boolean;
  /** A flier drops at `target` (#47): tells everyone (`ENEMY_DIVED`, scare-eligible). */
  announceDive(b: Brain, target: number): void;
  /** Caches a thief could take something from now (not empty), in id order (#50). */
  raidable(): readonly AiCache[];
  /**
   * A thief at `cache` takes one item: the first of its `prefers` there, else the first the cache
   * holds. Announces it (`ENEMY_STOLE`, a `STEAL` line). Returns the item, or null if none.
   */
  steal(b: Brain, cache: AiCache): string | null;
  /**
   * The darkest walkable spot (least light from sources) at least `distance` from `from`, of a
   * few tried in its direction away; null if none could be found.
   */
  hideout(b: Brain, from: PathPoint, distance: number): PathPoint | null;
  /** A thief that reached its hideout is gone with what it carries (`ENEMY_ESCAPED`). */
  depart(b: Brain): void;
  /** The camp fire's ring of stones, lit or not (#465: the crew keeps off it), or null. */
  fireRing?(): { x: number; z: number; radius: number } | null;
  /** Whether `foe` is winding up or striking an attack at `target` (#465), or has just begun one. */
  strikingAt?(foe: number, target: number): boolean;
  /** Seconds until `foe`'s blow at `target` can land (its wind-up left), or null if it is not striking at it (#481). */
  blowLandsIn?(foe: number, target: number): number | null;
  /**
   * Whether a crew member of `leader` may bite now (#465: the crew keeps its owner's pace), and
   * how often it feints while it may not, per second. Absent: always, at its usual rate.
   */
  crewPace?(
    leader: number,
    fought?: boolean,
  ): { bites: boolean; openedAt: number; feintsPerSecond: number };
  /** A crew member of `leader` bit on its opening `openedAt`: that opening is used up (#465). */
  spendCrewPace?(leader: number, openedAt: number): void;
  /** The crew members of `leader` in a fight now (CHASE or ATTACK), by entity (#465). */
  crewFighting?(leader: number): readonly Brain[];
  /** Whether nothing fixed stands between two points (trunks, tents, rocks): a straight ray (#481). */
  clearBetween?(
    a: { x: number; y: number; z: number },
    b: { x: number; y: number; z: number },
  ): boolean;
  /** A crew member that bit `b` lately and is within its reach, or null (#481). */
  pest?(b: Brain): number | null;
  /** Foes going for `eid` (#465): those chasing or striking it, by id. */
  attackersOf(eid: number): readonly number[];
  /** Whether `b` may take `eid` on at all: of another side, and not one enemies leave be. */
  isThreat(b: Brain, eid: number): boolean;
}

/** From a thief's centre to the edge of `cache`, metres (0 inside it). */
export function toCache(v: AiView, b: Brain, cache: AiCache): number {
  const p = v.position(b.eid);
  if (!p) return Number.POSITIVE_INFINITY;
  return Math.max(0, Math.hypot(p.x - cache.at.x, p.z - cache.at.z) - cache.radius);
}

/** A point on the near edge of `cache`, where a thief stands to reach in. */
export function cacheEdge(v: AiView, b: Brain, cache: AiCache): PathPoint {
  const p = v.position(b.eid) ?? cache.at;
  const dx = p.x - cache.at.x;
  const dz = p.z - cache.at.z;
  const len = Math.hypot(dx, dz);
  const r = cache.radius + b.def.body.radius;
  if (len < 1e-3) return { x: cache.at.x + r, z: cache.at.z };
  return { x: cache.at.x + (dx / len) * r, z: cache.at.z + (dz / len) * r };
}

/** A state of the machine: what it does each tick, and what it turns into. */
export interface AiState {
  readonly name: AiStateName;
  /** Called on entering the state. */
  enter?(b: Brain, v: AiView): void;
  /** Called every tick in the state (after perception); returns the next state, if any. */
  tick(b: Brain, v: AiView): AiStateName | undefined;
}

/**
 * Point the enemy at a goal. A goal within half a metre of the last one is the same goal (a chase
 * updates it every tick): it keeps its path and whether it was found blocked. The steering
 * refreshes the path once the goal has drifted further (`runtime.ts`).
 */
export function goTo(b: Brain, goal: PathPoint | null, pace: Pace): void {
  const same = goal && b.goal && Math.hypot(goal.x - b.goal.x, goal.z - b.goal.z) < 0.5;
  if (!same) b.blocked = false;
  b.goal = goal;
  b.pace = goal ? pace : 'STOP';
  if (!goal) {
    b.path = [];
    b.pathGoal = null;
  }
}

/** One called to camp by the night that could not get to what drew it lets it be this long, seconds. */
const LETS_BE_SECONDS = 4;

/** Whether it stands within the arrive distance of its goal (or has none). */
export function arrived(b: Brain, v: AiView): boolean {
  const p = v.position(b.eid);
  if (!p || !b.goal) return true;
  return Math.hypot(p.x - b.goal.x, p.z - b.goal.z) <= v.config.arriveDistance;
}

/** The fighter it is most aware of, with that awareness, ignoring ones it may not chase. */
/**
 * Whether a point is inside its leash (from home). What lies beyond, it would only chase to the
 * leash and give up, again and again, so it pays it no attention.
 */
export function withinLeash(b: Brain, at: { x: number; z: number } | null | undefined): boolean {
  return !!at && Math.hypot(at.x - b.home.x, at.z - b.home.z) <= leashOf(b);
}

/**
 * How far a crew member sent at a foe goes after it, from its owner, metres (#465): past that it
 * gives the foe up and comes back (he would lose it from view and mind).
 */
export const COMMANDED_LEASH = 20;

/** How far from home it goes after anything: a crew member's role says (#465), else its own. */
export function leashOf(b: Brain): number {
  // Hunting a player out in the dark (#482, `hunt.ts`): no leash; the hunt says when it is over.
  if ((b.hunting ?? null) !== null && !b.leaving) return Infinity;
  // Commanded (#465): sent at a foe, it goes as far as `COMMANDED_LEASH`; keeping to a place,
  // as far as the ground it keeps, a stride beyond.
  const order = b.order ?? null;
  if (order?.target != null) return COMMANDED_LEASH;
  const engage = b.follow?.tactic.engageRadius ?? b.def.ai.leashRadius;
  return order?.anchor ? Math.max(engage, order.radius + 1) : engage;
}

export function mostAware(b: Brain, v: AiView): { eid: number; awareness: number } | null {
  let best: { eid: number; awareness: number } | null = null;
  // Taunted (#465): the taunter first, while it is there to go for.
  const t = b.tauntedBy;
  if (t !== null && v.targetable(t) && withinLeash(b, v.position(t))) {
    return { eid: t, awareness: Math.max(b.awareness.get(t) ?? 0, v.config.alertAwareness) };
  }
  for (const [eid, a] of b.awareness) {
    if (!v.targetable(eid) || !withinLeash(b, v.position(eid))) continue;
    if (!best || a > best.awareness || (a === best.awareness && eid < best.eid)) {
      best = { eid, awareness: a };
    }
  }
  return best;
}

/**
 * A `GUARDED` one (#64) holds its ground: it turns to watch whatever it is aware of, and fights only
 * the foe that provoked it, while that lasts.
 */
function guarded(
  b: Brain,
  v: AiView,
  top: { eid: number; awareness: number } | null,
): AiStateName | undefined {
  if (provoked(b, v) && b.provokedBy !== null) {
    b.target = b.provokedBy;
    return 'CHASE';
  }
  const watch = top && top.awareness >= v.config.suspiciousAwareness ? v.position(top.eid) : null;
  b.face = watch ? { x: watch.x, z: watch.z } : null;
  return undefined;
}

/**
 * Whether a `GUARDED` one is still provoked by a foe it can fight. (Hurt to where it flees, the
 * runtime keeps it fleeing, provoked or not: a wild chihuahua yields, #64.)
 */
export function provoked(b: Brain, v: AiView): boolean {
  return b.provokedBy !== null && v.tick < b.provokedUntil && v.targetable(b.provokedBy);
}

/**
 * The calm states' shared check: what has its attention now. A thief with a cache to raid goes
 * for it; a hunter alert to someone gives chase; anything it is suspicious of, it goes to look at.
 */
export function noticed(b: Brain, v: AiView): AiStateName | undefined {
  if (b.leaving) return undefined;
  // A thief (#50) carrying something gets away with it, whatever turned it aside on the way
  // (light, a fright, a stun) and whatever is left in the cache.
  if (b.carrying !== null && b.def.ai.thief) return 'ESCAPE';
  // A thief goes for a cache with something in it before anything else.
  if (b.def.ai.thief && !b.returning && v.tick >= b.raidReadyAt && v.raidable().length > 0) {
    return 'STEAL';
  }
  const top = mostAware(b, v);
  if (b.def.ai.temperament === 'GUARDED') return guarded(b, v, top);
  if (top && top.awareness >= v.config.alertAwareness && b.def.ai.temperament === 'HUNTER') {
    b.target = top.eid;
    return 'CHASE';
  }
  // Something by a burning camp fire is looked at from the edge, not again and again from here (#52).
  const seen = top ? v.position(top.eid) : null;
  if (
    top &&
    top.awareness >= v.config.suspiciousAwareness &&
    !(seen !== null && heldOff(b, v, seen)) &&
    !(b.summoned && v.tick - b.turnedAt < v.ticks(LETS_BE_SECONDS))
  ) {
    b.target = top.eid;
    return 'INVESTIGATE';
  }
  if (
    b.lastKnown &&
    withinLeash(b, b.lastKnown) &&
    !heldOff(b, v, b.lastKnown) &&
    v.tick - b.lastKnownAt <= v.ticks(b.def.perception.memorySeconds)
  ) {
    // A noise with no maker (a lure) is worth a look too.
    if (b.target === null) return 'INVESTIGATE';
  }
  return undefined;
}
