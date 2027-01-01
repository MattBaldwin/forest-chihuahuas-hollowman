import {
  SERVER_TICK_HZ,
  type BuildingState,
  type BuildingTaskProgress,
  type InteractionRefusal,
  type Phase,
  type SimEvent,
  type StalkerState,
  type StalkerWarningLevel,
} from '@fch/protocol';
import {
  BuildingTaskType,
  BuildingType,
  EnemyType,
  type BuildingDef,
  type BuildingTaskDef,
  type ContentRegistry,
  type EnemyDef,
} from '@fch/content';
import type { Rng } from '@fch/shared';
import type { AiDirective, Pace } from '../ai/brain';
import type { EventBus } from '../events';
import type { IntentHandlers, IntentOutcome } from '../intents';
import type { BeginResult, InteractionProvider } from '../interaction/interaction';
import type { InventoryActions } from '../inventory/actions';
import type { LootRoller } from '../loot/roll';

/*
 * Buildings to explore (#485, part A: the rules). Each building has one task; starting it wakes
 * its stalker, which comes in, walks the rooms, hears running and the task's noise, searches,
 * leaves and comes back until the task is done. Players hide (enter, peek, leave); being caught
 * is the same path as dying. Done, the chest gives each player one roll a day.
 *
 * Everything comes from the building's data (rooms, doorways, hiding places, task, chest, who
 * stalks it); no content id is known here. The stalker is an ordinary enemy body whose AI is
 * `DIRECTED` by this controller: perception, paths and steering stay the AI's.
 *
 * The rule that matters most: nobody is caught without a warning (`STALKER_WARNING`) at least
 * the stalker's `warnSeconds` before.
 */

/** A building placed in the world: which one, where its origin stands, and its turn (radians). */
export interface BuildingSite {
  building: string;
  x: number;
  z: number;
  yaw?: number;
}

interface Point {
  x: number;
  z: number;
}

export interface BuildingsDeps {
  readonly events: EventBus;
  readonly tick: () => number;
  readonly content: ContentRegistry;
  readonly sites: readonly BuildingSite[];
  /** The building rules' own stream (stalker choices, item spots). */
  readonly rng: Rng;
  /** The chest's own stream (the game's loot seed). */
  readonly lootRng: Rng;
  readonly roller: LootRoller;
  readonly inventory: InventoryActions;
  /** Connected players in the game. */
  readonly players: () => Iterable<number>;
  readonly playerIdOf: (eid: number) => string | undefined;
  /** Where a body stands, or null. */
  readonly positionOf: (eid: number) => { x: number; y: number; z: number } | null;
  /** Whether a player is sprinting now (running is heard). */
  readonly sprinting: (eid: number) => boolean;
  /** Stand a player at a point (into a hiding place). */
  readonly place: (eid: number, at: Point) => void;
  readonly groundAt: (x: number, z: number) => number;
  readonly spawnEnemy: (enemyId: string, at: Point, yaw: number) => number;
  readonly despawn: (eid: number) => void;
  /** Send the AI of `eid` somewhere, or hand it back (null). */
  readonly direct: (eid: number, directive: AiDirective | null) => void;
  /** The tick the AI of `stalker` last saw `eid`, or undefined. */
  readonly sightedAt: (stalker: number, eid: number) => number | undefined;
  readonly emitNoise: (at: Point, radius: number, source: number) => void;
  /** The channel `eid` is in, if any. */
  readonly channelOf: (eid: number) => { kind: string; id: number } | undefined;
  /** Caught: the same path as dying (pack where they are, wake by the fire), now. */
  readonly respawnCaught: (eid: number) => void;
  readonly day: () => number;
  readonly phase: () => Phase;
}

/** What a building is doing, for tests, tools and adapters. */
export interface BuildingView {
  building: string;
  state: BuildingState;
  stalker: StalkerState;
  /** The stalker's entity while it is in the world, else null. */
  stalkerEid: number | null;
  task: BuildingTaskProgress;
  /** Players inside. */
  inside: number[];
  /** The task's items still lying where the building put them (world item entities). */
  items: number[];
  /** Players in its hiding places. */
  hiddenPlayers: number[];
}

export interface Buildings {
  readonly providers: readonly InteractionProvider[];
  readonly intents: IntentHandlers;
  /** Once a tick, after the AI has thought and before channels advance. */
  update(): void;
  /** Whether `eid` is in a hiding place (hidden from every enemy's senses). */
  isHidden(eid: number): boolean;
  /** Whether a player is peeking out of their hiding place. */
  isPeeking(eid: number): boolean;
  /** Which building `eid` is inside, or null. */
  insideOf(eid: number): number | null;
  view(id: number): BuildingView | undefined;
  /** Every building as a `full` `BUILDING_CHANGED`, and every hidden player (for join). */
  sync(): SimEvent[];
  /** A player is leaving the sim. */
  forget(eid: number): void;
}

/** How far from a hiding place the stalker stands to look at it, metres. */
const LOOK_FROM = 1.0;
/** Within this of its goal, it has arrived, metres. */
const ARRIVE = 0.7;
/** A player this far from their hiding place has walked out of it, metres. */
const LEFT_HIDE = 0.25;
/** Sighted within this many seconds counts as "it sees you" (perception is not every tick). */
const SEEN_RECENT_S = 0.4;
/** A player stays "near" until this much beyond the near radius, metres. */
const NEAR_SLACK = 1.5;
/** Seconds to get into a hiding place. */
const HIDE_SECONDS = 0.5;
/** A hiding place id is the building's id × this + the place's index. */
export const HIDE_ID_STRIDE = 256;

type Mode =
  | { kind: 'AWAY'; untilTick: number | null }
  | { kind: 'ARRIVING'; untilTick: number }
  | { kind: 'ROAM'; goal: Point }
  | {
      kind: 'SEARCH';
      at: Point;
      untilTick: number;
      hide: number | null;
      stopping: boolean;
      /** Drawn to where someone hides (its second search of a visit on): it lingers there. */
      linger: boolean;
    }
  | { kind: 'LEAN'; hide: number; untilTick: number }
  | { kind: 'CHASE'; target: number; last: Point }
  | { kind: 'LEAVE' };

interface Site {
  readonly id: number;
  readonly def: BuildingDef;
  readonly task: BuildingTaskDef;
  readonly stalkerDef: EnemyDef;
  readonly rules: NonNullable<EnemyDef['stalker']>;
  readonly x: number;
  readonly z: number;
  readonly cos: number;
  readonly sin: number;
  state: BuildingState;
  placed: number;
  held: number;
  /** Whole seconds of the hold last announced. */
  heldShown: number;
  mode: Mode;
  stalker: number | null;
  /** The tick someone inside was last seen or heard (it leaves after a while without). */
  engagedTick: number;
  /** Rooms searched this visit (its first search is plain; later ones can linger). */
  searches: number;
  /** Ticks it has been inside over this hunt (late in the hunt it comes back sooner). */
  insideTicks: number;
  /** Stretches of the hold done (each announced once). */
  stagesDone: number;
  leaveAfterTicks: number;
  /** Per player: the tick of their first warning this visit of the stalker. */
  warned: Map<number, number>;
  /** Per player: whether they were near it last tick (a `NEAR` warning on coming near). */
  near: Set<number>;
  inside: Set<number>;
  /** World items of the task lying about (spawned by this building). */
  items: number[];
  /** Per player id: the day they last opened the chest. */
  opened: Map<string, number>;
  /** The day the building was last reset. */
  day: number;
  /** Where its last step sounded. */
  stepFrom: Point | null;
  /** The next tick its held task makes a noise. */
  noiseTick: number;
}

interface Hidden {
  building: number;
  spot: number;
  at: Point;
  peeking: boolean;
}

const refuse = (reason: InteractionRefusal): BeginResult => ({ ok: false, reason });
const ticks = (seconds: number) => Math.max(1, Math.round(seconds * SERVER_TICK_HZ));
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);

/**
 * How far a hold's noise carries `held` seconds in: it rises through each stretch, from
 * `noiseStartShare` of its radius to all of it, and drops back when the next stretch starts.
 */
export function holdNoiseRadius(hold: NonNullable<BuildingTaskDef['hold']>, held: number): number {
  const len = hold.seconds / hold.stages;
  const stage = Math.min(hold.stages - 1, Math.floor(held / len + 1e-9));
  const into = Math.min(1, Math.max(0, (held - stage * len) / len));
  return hold.noiseRadius * (hold.noiseStartShare + (1 - hold.noiseStartShare) * into);
}

export function createBuildings(deps: BuildingsDeps): Buildings {
  const { events, content, rng } = deps;
  const dt = 1 / SERVER_TICK_HZ;
  const sites: Site[] = deps.sites.map((s, id) => {
    const def = content.get(BuildingType, s.building);
    if (!def) throw new Error(`createBuildings: no building "${s.building}"`);
    const task = content.get(BuildingTaskType, def.task);
    const stalkerDef = content.get(EnemyType, def.stalker);
    if (!task || !stalkerDef?.stalker) {
      throw new Error(`createBuildings: "${def.id}" needs a task and an enemy with stalker rules`);
    }
    const yaw = s.yaw ?? 0;
    return {
      id,
      def,
      task,
      stalkerDef,
      rules: stalkerDef.stalker,
      x: s.x,
      z: s.z,
      cos: Math.cos(yaw),
      sin: Math.sin(yaw),
      state: 'QUIET',
      placed: 0,
      held: 0,
      heldShown: 0,
      mode: { kind: 'AWAY', untilTick: null },
      stalker: null,
      engagedTick: 0,
      searches: 0,
      insideTicks: 0,
      stagesDone: 0,
      leaveAfterTicks: 0,
      warned: new Map(),
      near: new Set(),
      inside: new Set(),
      items: [],
      opened: new Map(),
      day: deps.day(),
      stepFrom: null,
      noiseTick: 0,
    };
  });
  const hidden = new Map<number, Hidden>();
  /** Per player: their socket channel's work (which item they are setting, or the hold). */
  const socketWork = new Map<number, { site: number; item: string | null; stageEnd?: number }>();
  const holdNoise = (s: Site) => (s.task.hold ? holdNoiseRadius(s.task.hold, s.held) : 0);
  const insideOf = new Map<number, number>();

  // --- frames ------------------------------------------------------------------------------

  const toWorld = (s: Site, p: Point): Point => ({
    x: s.x + p.x * s.cos + p.z * s.sin,
    z: s.z - p.x * s.sin + p.z * s.cos,
  });
  const toLocal = (s: Site, p: Point): Point => {
    const dx = p.x - s.x;
    const dz = p.z - s.z;
    return { x: dx * s.cos - dz * s.sin, z: dx * s.sin + dz * s.cos };
  };
  /** The room a world point is in, or null outside. */
  const roomAt = (s: Site, p: Point): string | null => {
    const l = toLocal(s, p);
    for (const r of s.def.rooms) {
      if (Math.abs(l.x - r.x) <= r.hx && Math.abs(l.z - r.z) <= r.hz) return r.id;
    }
    return null;
  };
  const hideAt = (s: Site, i: number): Point => toWorld(s, s.def.hides[i] as Point);
  /** Where the stalker stands to look at hiding place `i`: towards its room's centre. */
  const lookFrom = (s: Site, i: number): Point => {
    const h = s.def.hides[i];
    if (!h) return toWorld(s, s.def.outside);
    const r = s.def.rooms.find((room) => room.id === h.room);
    const c = r ?? h;
    const d = Math.hypot(c.x - h.x, c.z - h.z);
    const k = d > 1e-6 ? Math.min(LOOK_FROM, d) / d : 0;
    return toWorld(s, { x: h.x + (c.x - h.x) * k, z: h.z + (c.z - h.z) * k });
  };
  const at = (eid: number): Point | null => {
    const p = deps.positionOf(eid);
    return p ? { x: p.x, z: p.z } : null;
  };

  // --- events ------------------------------------------------------------------------------

  const progress = (s: Site): BuildingTaskProgress => ({
    placed: s.placed,
    placeCount: s.task.place.length,
    held: Math.min(s.held, s.task.hold?.seconds ?? 0),
    holdSeconds: s.task.hold?.seconds ?? 0,
    done: s.state === 'DONE',
  });
  const changedEvent = (s: Site, full = false): SimEvent => ({
    type: 'BUILDING_CHANGED',
    tick: deps.tick(),
    buildingId: s.id,
    state: s.state,
    stalker: s.mode.kind,
    task: progress(s),
    ...(full ? { full: true } : {}),
  });
  const changed = (s: Site) => events.emit(changedEvent(s));
  const hideEvent = (eid: number, building: number, spot: number | null, peeking: boolean) =>
    events.emit({
      type: 'HIDE_CHANGED',
      tick: deps.tick(),
      entityId: eid,
      buildingId: building,
      spotId: spot,
      peeking,
    });

  function warn(s: Site, eid: number, level: StalkerWarningLevel): void {
    if (!s.warned.has(eid)) s.warned.set(eid, deps.tick());
    const from = s.stalker !== null ? at(s.stalker) : null;
    const p = from ?? toWorld(s, s.def.outside);
    const who = deps.playerIdOf(eid);
    events.emit({
      type: 'STALKER_WARNING',
      tick: deps.tick(),
      ...(who === undefined ? {} : { audience: who }),
      buildingId: s.id,
      entityId: s.stalker ?? 0,
      level,
      x: p.x,
      z: p.z,
    });
  }

  /** Whether `eid` has had the warning the catch needs. */
  const warnedEnough = (s: Site, eid: number): boolean => {
    const t = s.warned.get(eid);
    return t !== undefined && deps.tick() - t >= ticks(s.rules.warnSeconds);
  };

  // --- the task's items --------------------------------------------------------------------

  function layItems(s: Site): void {
    for (const w of s.items) if (deps.inventory.isWorldItem(w)) deps.inventory.despawn(w);
    s.items = [];
    const spots = rng.shuffle(s.def.itemSpots);
    s.task.place.forEach((item, i) => {
      const spot = spots.length > 0 ? spots[i % spots.length] : undefined;
      if (!spot) return;
      const p = toWorld(s, spot);
      s.items.push(
        deps.inventory.spawnAt({ x: p.x, y: deps.groundAt(p.x, p.z), z: p.z, yaw: 0 }, item, 1),
      );
    });
  }
  for (const s of sites) layItems(s);

  // --- the stalker -------------------------------------------------------------------------

  function directTo(s: Site, goal: Point | null, pace: Pace, face: Point | null = null): void {
    if (s.stalker === null) return;
    deps.direct(s.stalker, { goal, pace, face });
  }

  function wake(s: Site): void {
    s.mode = { kind: 'AWAY', untilTick: deps.tick() + ticks(s.rules.wakeAfterSeconds) };
  }

  /** Heard outside: everyone inside is warned, and it comes in after `arriveSeconds`. */
  function arrive(s: Site): void {
    const door = toWorld(s, s.def.outside);
    s.stalker = deps.spawnEnemy(s.stalkerDef.id, door, 0);
    s.stepFrom = door;
    s.mode = { kind: 'ARRIVING', untilTick: deps.tick() + ticks(s.rules.arriveSeconds) };
    s.searches = 0;
    directTo(s, null, 'STOP');
    for (const p of s.inside) warn(s, p, 'HEARD');
    changed(s);
  }

  function roam(s: Site): void {
    const here = s.stalker !== null ? at(s.stalker) : null;
    const current = here ? roomAt(s, here) : null;
    const rooms = s.def.rooms.filter((r) => r.id !== current);
    // From its second search of a visit on, it is drawn to where someone hides.
    const hiding = s.def.rooms.filter(
      (r) =>
        r.id !== current && s.def.hides.some((h, i) => h.room === r.id && occupant(s, i) !== null),
    );
    const drawn = s.searches > 0 && hiding.length > 0 && rng.next() < s.rules.lingerShare;
    const room = drawn ? rng.pick(hiding) : rooms.length > 0 ? rng.pick(rooms) : s.def.rooms[0];
    if (!room) return;
    const goal = toWorld(s, room);
    s.mode = { kind: 'ROAM', goal };
    directTo(s, goal, 'WALK');
  }

  function search(s: Site, point: Point, pace: Pace = 'WALK'): void {
    const room = roomAt(s, point);
    const hides = s.def.hides.map((h, i) => ({ h, i })).filter(({ h }) => h.room === room);
    // From its second search of a visit on, it is drawn to where someone hides in this room.
    const taken = hides.filter(({ i }) => occupant(s, i) !== null);
    const linger = s.searches > 0 && taken.length > 0;
    s.searches += 1;
    const stop = linger || (hides.length > 0 && rng.next() < s.rules.stopAtHideShare);
    const hide = linger ? rng.pick(taken).i : stop ? rng.pick(hides).i : null;
    s.mode = {
      kind: 'SEARCH',
      at: hide === null ? point : lookFrom(s, hide),
      untilTick: Number.POSITIVE_INFINITY,
      hide,
      stopping: false,
      linger,
    };
    directTo(s, s.mode.at, pace);
  }

  function leave(s: Site): void {
    s.mode = { kind: 'LEAVE' };
    directTo(s, toWorld(s, s.def.outside), 'WALK');
    changed(s);
  }

  function goneAway(s: Site): void {
    if (s.stalker !== null) deps.despawn(s.stalker);
    s.stalker = null;
    s.warned.clear();
    s.near.clear();
    // Late in the hunt it comes back sooner.
    const late = s.insideTicks >= ticks(s.rules.lateAfterSeconds);
    const range = late ? s.rules.lateReturnAfter : s.rules.returnAfter;
    const back = s.state === 'HUNTED' ? deps.tick() + ticks(rng.float(range[0], range[1])) : null;
    s.mode = { kind: 'AWAY', untilTick: back };
    changed(s);
  }

  function chase(s: Site, target: number, last: Point): void {
    const was = s.mode.kind;
    s.mode = { kind: 'CHASE', target, last };
    directTo(s, last, 'RUN');
    if (was !== 'CHASE') changed(s);
  }

  function caught(s: Site, eid: number): void {
    const h = hidden.get(eid);
    if (h) unhide(eid);
    events.emit({
      type: 'PLAYER_CAUGHT',
      tick: deps.tick(),
      entityId: eid,
      stalkerId: s.stalker ?? 0,
      buildingId: s.id,
    });
    deps.respawnCaught(eid);
    s.inside.delete(eid);
    insideOf.delete(eid);
    s.warned.delete(eid);
    s.near.delete(eid);
  }

  /** The player inside it sees now (not hidden), nearest first, or null. */
  function seenNow(s: Site, from: Point): number | null {
    if (s.stalker === null) return null;
    let best: number | null = null;
    let bestD = Number.POSITIVE_INFINITY;
    for (const p of s.inside) {
      if (hidden.has(p)) continue;
      const t = deps.sightedAt(s.stalker, p);
      if (t === undefined || deps.tick() - t > ticks(SEEN_RECENT_S)) continue;
      const pp = at(p);
      if (!pp) continue;
      const d = dist(pp, from);
      if (d < bestD) {
        best = p;
        bestD = d;
      }
    }
    return best;
  }

  /** What it hears inside now: the held task, or a player running (`running`). Null: nothing. */
  function heard(s: Site, from: Point): { at: Point; running: boolean } | null {
    const hold = s.task.hold;
    if (hold && holding(s) && dist(toWorld(s, s.def.socket), from) <= holdNoise(s)) {
      return { at: toWorld(s, s.def.socket), running: false };
    }
    for (const p of s.inside) {
      if (hidden.has(p) || !deps.sprinting(p)) continue;
      const pp = at(p);
      if (pp && dist(pp, from) <= s.rules.hearRadius) return { at: pp, running: true };
    }
    return null;
  }

  const holding = (s: Site): boolean =>
    [...s.inside].some(
      (p) =>
        socketWork.get(p)?.site === s.id &&
        socketWork.get(p)?.item === null &&
        deps.channelOf(p)?.kind === 'TASK_SOCKET',
    );

  function steps(s: Site, here: Point): void {
    if (!s.stepFrom) s.stepFrom = here;
    if (dist(here, s.stepFrom) < s.rules.stepMetres) return;
    s.stepFrom = here;
    events.emit({
      type: 'STALKER_STEP',
      tick: deps.tick(),
      buildingId: s.id,
      entityId: s.stalker ?? 0,
      x: here.x,
      z: here.z,
      running: s.mode.kind === 'CHASE',
    });
  }

  function think(s: Site): void {
    const now = deps.tick();
    const mode = s.mode;
    if (mode.kind === 'AWAY') {
      if (
        mode.untilTick !== null &&
        now >= mode.untilTick &&
        s.state === 'HUNTED' &&
        s.inside.size > 0
      ) {
        arrive(s);
      }
      return;
    }
    if (mode.kind === 'ARRIVING') {
      // The task got done while it was on its way: it turns back.
      if (s.state === 'DONE') {
        goneAway(s);
        return;
      }
      if (now >= mode.untilTick) {
        s.engagedTick = now;
        s.leaveAfterTicks = ticks(rng.float(s.rules.leaveAfter[0], s.rules.leaveAfter[1]));
        roam(s);
        changed(s);
      }
      return;
    }
    if (s.stalker === null) return;
    const here = at(s.stalker);
    if (!here) return;
    s.insideTicks += 1;
    steps(s, here);
    // Warnings on coming near.
    for (const p of s.inside) {
      const pp = at(p);
      // Near within its radius; no longer near only well beyond it (one warning, not a flicker).
      const d = pp === null ? Number.POSITIVE_INFINITY : dist(pp, here);
      if (d <= s.rules.nearRadius && !s.near.has(p)) {
        warn(s, p, 'NEAR');
        s.near.add(p);
      } else if (d > s.rules.nearRadius + NEAR_SLACK) s.near.delete(p);
    }
    if (mode.kind === 'LEAVE') {
      if (dist(here, toWorld(s, s.def.outside)) <= ARRIVE) goneAway(s);
      return;
    }
    if (s.state === 'DONE' && mode.kind !== 'CHASE') {
      leave(s);
      return;
    }
    // Sight beats everything but a lean: it chases whoever it sees.
    const seen = mode.kind === 'LEAN' ? null : seenNow(s, here);
    if (seen !== null) {
      s.engagedTick = now;
      const sp = at(seen);
      if (sp) chase(s, seen, sp);
    }
    const m = s.mode;
    switch (m.kind) {
      case 'CHASE': {
        const tp = at(m.target);
        const inside = s.inside.has(m.target);
        if (!tp || !inside) {
          search(s, m.last);
          changed(s);
          return;
        }
        const sighted = deps.sightedAt(s.stalker, m.target);
        if (
          hidden.has(m.target) ||
          sighted === undefined ||
          now - sighted > ticks(s.rules.loseAfterSeconds)
        ) {
          search(s, m.last);
          changed(s);
          return;
        }
        if (now - sighted <= ticks(SEEN_RECENT_S)) m.last = tp;
        directTo(s, m.last, 'RUN');
        if (dist(tp, here) <= s.rules.catchRange && warnedEnough(s, m.target)) {
          // It has what it came for: it goes, and comes back later (no waiting at the door).
          caught(s, m.target);
          leave(s);
        }
        return;
      }
      case 'LEAN': {
        const who = occupant(s, m.hide);
        if (who === null || !hidden.get(who)?.peeking) {
          // They stopped peeking in time (or left): it moves on.
          roam(s);
          changed(s);
          return;
        }
        if (now >= m.untilTick && warnedEnough(s, who)) {
          caught(s, who);
          leave(s);
        }
        return;
      }
      case 'ROAM':
      case 'SEARCH': {
        const noise = heard(s, here);
        if (noise && (m.kind === 'ROAM' || dist(noise.at, m.at) > ARRIVE * 2)) {
          s.engagedTick = now;
          // Running is heard for what it is: it comes at a run (#485: run and it hears you).
          search(s, noise.at, noise.running && s.rules.runsToRunning ? 'RUN' : 'WALK');
          changed(s);
          return;
        }
        if (now - s.engagedTick >= s.leaveAfterTicks) {
          leave(s);
          return;
        }
        if (m.kind === 'ROAM') {
          if (dist(here, m.goal) <= ARRIVE) search(s, m.goal);
          return;
        }
        if (!m.stopping && dist(here, m.at) <= ARRIVE) {
          m.stopping = true;
          const stay =
            m.hide === null
              ? s.rules.searchSeconds
              : m.linger
                ? rng.float(s.rules.lingerSeconds[0], s.rules.lingerSeconds[1])
                : s.rules.stopSeconds;
          m.untilTick = now + ticks(stay);
          directTo(s, null, 'STOP', m.hide === null ? null : hideAt(s, m.hide));
          if (m.linger && m.hide !== null) {
            const h = hideAt(s, m.hide);
            events.emit({
              type: 'STALKER_LINGER',
              tick: now,
              buildingId: s.id,
              entityId: s.stalker,
              spotId: m.hide,
              x: h.x,
              z: h.z,
              seconds: stay,
            });
          }
          changed(s);
        }
        if (m.stopping && m.hide !== null) {
          const who = occupant(s, m.hide);
          if (who !== null && hidden.get(who)?.peeking) {
            s.engagedTick = now;
            s.mode = { kind: 'LEAN', hide: m.hide, untilTick: now + ticks(s.rules.leanSeconds) };
            const h = hideAt(s, m.hide);
            directTo(s, null, 'STOP', h);
            // The moment it turns to the peeker, heard (#485: a short look costs a scare).
            events.emit({
              type: 'STALKER_LEAN',
              tick: now,
              buildingId: s.id,
              entityId: s.stalker,
              spotId: m.hide,
              x: h.x,
              z: h.z,
              seconds: s.rules.leanSeconds,
            });
            changed(s);
            return;
          }
        }
        if (m.stopping && now >= m.untilTick) {
          roam(s);
          changed(s);
        }
        return;
      }
      default:
        return;
    }
  }

  // --- hiding ------------------------------------------------------------------------------

  function occupant(s: Site, spot: number): number | null {
    for (const [eid, h] of hidden) if (h.building === s.id && h.spot === spot) return eid;
    return null;
  }

  function unhide(eid: number): void {
    const h = hidden.get(eid);
    if (!h) return;
    hidden.delete(eid);
    hideEvent(eid, h.building, null, false);
  }

  const splitHide = (id: number) => ({
    site: sites[Math.floor(id / HIDE_ID_STRIDE)],
    spot: id % HIDE_ID_STRIDE,
  });

  /** Whether the stalker of `s` sees `eid` now (no hiding under its eyes). */
  const seenBy = (s: Site, eid: number): boolean => {
    if (s.stalker === null) return false;
    const t = deps.sightedAt(s.stalker, eid);
    return t !== undefined && deps.tick() - t <= ticks(SEEN_RECENT_S);
  };

  const hideProvider: InteractionProvider = {
    kind: 'HIDING_SPOT',
    locate(id) {
      const { site, spot } = splitHide(id);
      if (!site || !site.def.hides[spot]) return null;
      const p = hideAt(site, spot);
      return { x: p.x, y: deps.groundAt(p.x, p.z), z: p.z, radius: 0.5 };
    },
    begin(eid, id) {
      const { site, spot } = splitHide(id);
      if (!site || !site.def.hides[spot]) return refuse('NO_TARGET');
      if (hidden.has(eid)) return refuse('BUSY');
      if (occupant(site, spot) !== null) return refuse('IN_USE');
      if (seenBy(site, eid)) return refuse('SEEN');
      return { ok: true, seconds: HIDE_SECONDS };
    },
    blocked: () => null,
    complete(eid, id) {
      const { site, spot } = splitHide(id);
      if (!site || occupant(site, spot) !== null) return;
      // Slipping in under its eyes does not work: it saw where you went.
      if (seenBy(site, eid)) return;
      const p = hideAt(site, spot);
      deps.place(eid, p);
      hidden.set(eid, { building: site.id, spot, at: p, peeking: false });
      hideEvent(eid, site.id, spot, false);
    },
  };

  // --- the task ----------------------------------------------------------------------------

  /** The item `eid` can set next, or null. */
  function nextItem(s: Site, eid: number): string | null {
    const left = s.task.place.slice(s.placed);
    if (left.length === 0) return null;
    const inv = deps.inventory.get(eid);
    const has = (item: string) => (inv?.slots ?? []).some((slot) => slot?.itemId === item);
    if (s.task.kind === 'SET_IN_ORDER') return has(left[0] as string) ? (left[0] as string) : null;
    return left.find(has) ?? null;
  }

  function startHunt(s: Site): void {
    if (s.state === 'HUNTED' || s.state === 'DONE') return;
    s.state = 'HUNTED';
    wake(s);
    changed(s);
  }

  function finish(s: Site): void {
    s.state = 'DONE';
    changed(s);
  }

  const taskDone = (s: Site): boolean =>
    s.placed >= s.task.place.length && s.held >= (s.task.hold?.seconds ?? 0) - 1e-6;

  const socketProvider: InteractionProvider = {
    kind: 'TASK_SOCKET',
    locate(id) {
      const s = sites[id];
      if (!s) return null;
      const p = toWorld(s, s.def.socket);
      return { x: p.x, y: deps.groundAt(p.x, p.z), z: p.z, radius: 0.5 };
    },
    begin(eid, id) {
      const s = sites[id];
      if (!s) return refuse('NO_TARGET');
      if (s.state === 'DONE') return refuse('LOCKED');
      if (hidden.has(eid)) return refuse('BUSY');
      const item = nextItem(s, eid);
      if (item) {
        socketWork.set(eid, { site: s.id, item });
        startHunt(s);
        return { ok: true, seconds: s.task.placeSeconds };
      }
      if (s.placed < s.task.place.length) return refuse('NOTHING_TO_PLACE');
      const hold = s.task.hold;
      if (!hold) return refuse('LOCKED');
      // A channel never runs past the end of its stretch: the stretch ends in a clunk.
      const stageEnd = Math.min(hold.seconds, (s.stagesDone + 1) * (hold.seconds / hold.stages));
      socketWork.set(eid, { site: s.id, item: null, stageEnd });
      startHunt(s);
      const left = Math.max(dt, stageEnd - s.held);
      return { ok: true, seconds: Math.min(hold.stretchSeconds, left) };
    },
    blocked: (id) => (sites[id]?.state === 'DONE' ? 'LOCKED' : null),
    complete(eid, id) {
      const s = sites[id];
      const work = socketWork.get(eid);
      socketWork.delete(eid);
      if (!s || !work || work.site !== id) return;
      if (work.item !== null) {
        if (s.placed >= s.task.place.length) return;
        if (!deps.inventory.take(eid, [{ itemId: work.item, count: 1 }], 'REMOVED')) return;
        s.placed += 1;
        changed(s);
      }
      if (taskDone(s)) finish(s);
    },
  };

  /** The hold advances while someone's channel on the socket is a hold. */
  function advanceHold(s: Site): void {
    const hold = s.task.hold;
    if (!hold || s.state !== 'HUNTED' || !holding(s)) return;
    const work = [...s.inside]
      .map((p) => socketWork.get(p))
      .find((w) => w?.site === s.id && w.item === null);
    const cap = Math.min(hold.seconds, work?.stageEnd ?? hold.seconds);
    s.held = Math.min(cap, s.held + dt);
    const now = deps.tick();
    // The end of a stretch: a clunk and a light coming on.
    const len = hold.seconds / hold.stages;
    while (s.stagesDone < hold.stages && s.held >= (s.stagesDone + 1) * len - 1e-6) {
      s.stagesDone += 1;
      const p = toWorld(s, s.def.socket);
      events.emit({
        type: 'BUILDING_TASK_STAGE',
        tick: now,
        buildingId: s.id,
        stage: s.stagesDone,
        stages: hold.stages,
        x: p.x,
        z: p.z,
      });
    }
    if (now >= s.noiseTick) {
      s.noiseTick = now + ticks(hold.noiseEverySeconds);
      const p = toWorld(s, s.def.socket);
      for (const who of s.inside) {
        if (socketWork.get(who)?.site === s.id) {
          deps.emitNoise(p, holdNoise(s), who);
          break;
        }
      }
    }
    // Its noise draws it back sooner: each second held cuts a share of the wait left.
    if (s.mode.kind === 'AWAY' && s.mode.untilTick !== null) {
      const left = Math.max(0, s.mode.untilTick - now);
      s.mode.untilTick -= left * s.rules.drawnBackPerHeldSecond * dt;
    }
    const whole = Math.floor(s.held);
    if (whole !== s.heldShown) {
      s.heldShown = whole;
      changed(s);
    }
    if (taskDone(s)) finish(s);
  }

  // --- the chest ---------------------------------------------------------------------------

  const chestProvider: InteractionProvider = {
    kind: 'BUILDING_CHEST',
    locate(id) {
      const s = sites[id];
      if (!s) return null;
      const p = toWorld(s, s.def.chest);
      return { x: p.x, y: deps.groundAt(p.x, p.z), z: p.z, radius: 0.5 };
    },
    begin(eid, id) {
      const s = sites[id];
      if (!s) return refuse('NO_TARGET');
      const who = deps.playerIdOf(eid);
      if (who === undefined) return refuse('NOT_IN_GAME');
      if (s.state !== 'DONE' || s.opened.get(who) === deps.day()) return refuse('LOCKED');
      return { ok: true, seconds: s.def.chest.openSeconds };
    },
    blocked: () => null,
    complete(eid, id) {
      const s = sites[id];
      const who = deps.playerIdOf(eid);
      if (!s || who === undefined || s.opened.get(who) === deps.day()) return;
      s.opened.set(who, deps.day());
      const drops = deps.roller.roll(
        s.def.chest.table,
        { ring: 1, phase: deps.phase(), inLight: true, mark: 0, fixedOdds: s.def.chest.fixedOdds },
        deps.lootRng,
      );
      const p = toWorld(s, s.def.chest);
      drops.forEach((d, i) => {
        const a = (i / Math.max(1, drops.length)) * Math.PI * 2;
        const x = p.x + Math.cos(a) * 0.6;
        const z = p.z + Math.sin(a) * 0.6;
        deps.inventory.spawnAt({ x, y: deps.groundAt(x, z), z, yaw: a }, d.itemId, d.count);
      });
      events.emit({
        type: 'BUILDING_CHEST_OPENED',
        tick: deps.tick(),
        audience: who,
        entityId: eid,
        buildingId: s.id,
        items: drops.map((d) => ({ itemId: d.itemId, count: d.count })),
      });
    },
  };

  // --- who is inside, and the day ----------------------------------------------------------

  function track(): void {
    const present = new Set<number>();
    for (const eid of deps.players()) {
      present.add(eid);
      const p = at(eid);
      let now: number | null = null;
      if (p) for (const s of sites) if (roomAt(s, p) !== null) now = s.id;
      const was = insideOf.get(eid) ?? null;
      if (now === was) continue;
      if (was !== null) {
        const s = sites[was] as Site;
        s.inside.delete(eid);
        s.near.delete(eid);
        events.emit({
          type: 'BUILDING_ENTERED',
          tick: deps.tick(),
          entityId: eid,
          buildingId: was,
          inside: false,
          crewWait: toWorld(s, s.def.crewWait),
        });
        insideOf.delete(eid);
      }
      if (now !== null) {
        const s = sites[now] as Site;
        s.inside.add(eid);
        insideOf.set(eid, now);
        events.emit({
          type: 'BUILDING_ENTERED',
          tick: deps.tick(),
          entityId: eid,
          buildingId: now,
          inside: true,
          crewWait: toWorld(s, s.def.crewWait),
        });
        // Coming in while it is about: its steps are heard at once.
        if (s.mode.kind !== 'AWAY') warn(s, eid, 'HEARD');
      }
    }
    for (const [eid, b] of insideOf) {
      if (present.has(eid)) continue;
      sites[b]?.inside.delete(eid);
      insideOf.delete(eid);
    }
  }

  function dawn(s: Site): void {
    const day = deps.day();
    if (day === s.day || s.inside.size > 0) return;
    s.day = day;
    if (s.stalker !== null) deps.despawn(s.stalker);
    s.stalker = null;
    s.state = 'QUIET';
    s.placed = 0;
    s.held = 0;
    s.heldShown = 0;
    s.stagesDone = 0;
    s.insideTicks = 0;
    s.mode = { kind: 'AWAY', untilTick: null };
    s.warned.clear();
    s.near.clear();
    layItems(s);
    changed(s);
  }

  function settle(s: Site): void {
    if (s.state === 'HUNTED' || s.state === 'DONE') return;
    const next: BuildingState = s.inside.size > 0 ? 'ASLEEP' : 'QUIET';
    if (next !== s.state) {
      s.state = next;
      changed(s);
    }
  }

  // --- intents -----------------------------------------------------------------------------

  const intents: IntentHandlers = {
    HIDE_PEEK(eid, intent): IntentOutcome {
      if (typeof intent.peek !== 'boolean') return { ok: false, reason: 'INVALID_INTENT' };
      const h = hidden.get(eid);
      if (!h) return { ok: false, reason: 'NO_TARGET' };
      if (h.peeking !== intent.peek) {
        h.peeking = intent.peek;
        hideEvent(eid, h.building, h.spot, h.peeking);
      }
      return { ok: true };
    },
    HIDE_LEAVE(eid): IntentOutcome {
      if (!hidden.has(eid)) return { ok: false, reason: 'NO_TARGET' };
      unhide(eid);
      return { ok: true };
    },
  };

  return {
    providers: [hideProvider, socketProvider, chestProvider],
    intents,
    update() {
      track();
      for (const [eid, h] of hidden) {
        const p = at(eid);
        if (!p || dist(p, h.at) > LEFT_HIDE) unhide(eid);
      }
      for (const s of sites) {
        dawn(s);
        settle(s);
        advanceHold(s);
        think(s);
      }
    },
    isHidden: (eid) => hidden.has(eid),
    isPeeking: (eid) => hidden.get(eid)?.peeking ?? false,
    insideOf: (eid) => insideOf.get(eid) ?? null,
    view(id) {
      const s = sites[id];
      if (!s) return undefined;
      return {
        building: s.def.id,
        state: s.state,
        stalker: s.mode.kind,
        stalkerEid: s.stalker,
        task: progress(s),
        inside: [...s.inside].sort((a, b) => a - b),
        items: s.items.filter((w) => deps.inventory.isWorldItem(w)),
        hiddenPlayers: [...hidden]
          .filter(([, h]) => h.building === s.id)
          .map(([eid]) => eid)
          .sort((a, b) => a - b),
      };
    },
    sync() {
      const out: SimEvent[] = sites.map((s) => changedEvent(s, true));
      for (const [eid, h] of hidden) {
        out.push({
          type: 'HIDE_CHANGED',
          tick: deps.tick(),
          entityId: eid,
          buildingId: h.building,
          spotId: h.spot,
          peeking: h.peeking,
        });
      }
      return out;
    },
    forget(eid) {
      hidden.delete(eid);
      socketWork.delete(eid);
      const b = insideOf.get(eid);
      if (b !== undefined) sites[b]?.inside.delete(eid);
      insideOf.delete(eid);
      for (const s of sites) {
        s.warned.delete(eid);
        s.near.delete(eid);
      }
    },
  };
}
