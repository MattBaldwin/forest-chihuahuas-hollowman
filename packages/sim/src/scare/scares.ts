import type { ScareDef } from '@fch/content';
import type { Phase } from '@fch/protocol';
import type { Rng } from '@fch/shared';
import { VIEW_BACK } from '../ai/states/wait';

/**
 * Staged scares (#491): a real enemy put where a player will come on it, lying in wait
 * (`ai/states/wait.ts`), that bursts out and runs at them. This decides when, which and where;
 * the AI does the rest. Written to be taken over by the Scare Director (#76): `tick` is its whole
 * say, and everything it reads comes through `ScareDeps`.
 *
 * Paced per player: none in the first `FIRST_CALM_SECONDS` of a game, none until the player has
 * had `CALM_SECONDS` of calm (no fight, not hurt below `HURT_BELOW`, not at the lit fire), then
 * `GAP_SECONDS` apart, never the same scare twice in a row while there are `FEW` or more to
 * choose from (with fewer, the last may come again after a while, from other cover).
 *
 * Where: never in a player's view when it is put there, never closer than `NEAREST` to anyone,
 * never in firelight, on ground it can stand on.
 */

/**
 * A new game's first, no sooner than this (#505: 2 to 4 minutes in, as the zone spawner's own
 * grace; measured on the playable's place), s.
 */
export const FIRST_CALM_SECONDS = 150;
export const CALM_SECONDS = 90;
export const GAP_SECONDS: readonly [number, number] = [180, 360];
export const HURT_BELOW = 0.3;
/** Never put nearer a player than this, metres. */
export const NEAREST = 5;
/** Tries at a place before it waits `RETRY_SECONDS` and tries again. */
const TRIES = 24;
export const RETRY_SECONDS = 10;
/** One waiting this long, or this far behind its player, is given up (taken away unseen), s / m. */
const GIVE_UP_SECONDS = 240;
const GIVE_UP_METRES = 90;
/**
 * One that must be in its player's picture to set off (#505), once they have gone past it (it lies
 * this far off their look, degrees), is taken away unseen, to be put ahead of them again after
 * `RETRY_SECONDS`.
 */
const PASSED_DEGREES = 90;
/**
 * While fewer than `FEW` scares can be chosen, the last one may come again (the supervisor, #505),
 * but no sooner than `AGAIN_AFTER_SECONDS` after it, and from cover at least `AGAIN_APART` m from
 * the last one's.
 */
export const FEW = 3;
export const AGAIN_AFTER_SECONDS = 300;
export const AGAIN_APART = 25;
/**
 * A scare that is a game's first of its enemy (`firstOnly`) holds that enemy back from every other
 * spawn (the zone spawner) until it has sprung or this long into the game (the supervisor, #505:
 * the first Hollowed a new player meets by day is the first one), s.
 */
export const FIRST_HOLD_SECONDS = 240;
/** After this many tries in a row that found no place for it, the next scare gets its turn (#505). */
export const FAILS_BEFORE_NEXT = 2;
/**
 * The first of its kind keeps its turn longer (#505): it must stand hidden yet in their picture,
 * which a small place often has no room for at once; another Hollowed coming first would take its
 * place for good.
 */
export const FIRST_FAILS_BEFORE_NEXT = 6;
/** Room between a trunk and the body behind it, metres. */
const BEHIND_GAP = 0.1;
/**
 * How much wider than the body a trunk must be to hide it, metres of radius: the player sees from
 * their eyes and from camera places up to 0.6 m to either side behind them (observation), so a
 * trunk only as wide as the body shows its edges. Measured (#491): 0.1 more is seen seconds early.
 */
export const COVER_MARGIN = 0.2;
/**
 * Rocks and props as cover (#505): anything at least this wide as seen from any side, and this high
 * above the ground, whatever it is (the sight check still decides whether it hides the body), m.
 */
export const COVER_MIN_WIDTH = 0.8;
export const COVER_MIN_HEIGHT = 1.3;

export interface ScarePlayer {
  readonly eid: number;
  readonly x: number;
  readonly z: number;
  /** Which way they look (yaw 0 looks along -Z). */
  readonly yaw: number;
  /** Health, 0 to 1. */
  readonly health: number;
  /** A fight is on: an enemy is at them. */
  readonly fighting: boolean;
  /** At the lit camp fire. */
  readonly atFire: boolean;
}

export interface ScareDeps {
  readonly rng: Rng;
  readonly hz: number;
  readonly scares: readonly ScareDef[];
  /**
   * What it may hide behind: trunks (`r`, their radius) and, with `w`, other solid things (rocks,
   * props): `r` is then the radius round them it stands outside, `w` their narrowest width.
   */
  readonly trunks: readonly { x: number; z: number; r: number; w?: number }[];
  players(): readonly ScarePlayer[];
  phase(): Phase;
  /** The body of enemy `enemyId`, metres. */
  body(enemyId: string): { radius: number; height: number };
  /** Whether any player sees any part of a body of `enemyId` standing at `x, z` now. */
  seen(x: number, z: number, enemyId: string): boolean;
  /** Whether an enemy can stand at `x, z` (ground, no wall, no deep water). */
  standable(x: number, z: number): boolean;
  /**
   * Whether enemy `enemyId` can walk from (x, z) to (toX, toZ) on the nav grid (#505: never a
   * place it cannot come from). Always, if absent.
   */
  reachable?(x: number, z: number, toX: number, toZ: number, enemyId: string): boolean;
  /** Whether `x, z` is in a camp fire's light. */
  inFirelight(x: number, z: number): boolean;
  /** Whether an enemy of this kind has come into this game yet. */
  everSpawned(enemyId: string): boolean;
  /** The day of the game, from 1 (#505: the first one is open on day 1 only). Absent: day 1. */
  day?(): number;
  /** Which enemy `eid` is, or null. */
  kindOf(eid: number): string | null;
  /** Where enemy `eid` stands, or null. */
  position(eid: number): { x: number; z: number } | null;
  /** Whether `eid` still waits (lies in wait, up). */
  waiting(eid: number): boolean;
  spawn(enemyId: string, x: number, z: number, yaw: number): number | null;
  lieInWait(
    eid: number,
    def: ScareDef,
    player: number,
    cover: { x: number; z: number; r: number } | null,
  ): void;
  /** Take away one that waited for nothing (only when nobody sees it). */
  remove(eid: number): void;
  started(scareId: string, eid: number, player: number, at: { x: number; z: number }): void;
}

interface Pace {
  calmSince: number;
  nextAt: number;
  lastId: string | null;
  /** When the last one was put in wait, and the cover it hid behind. */
  lastAt: number;
  lastCover: { x: number; z: number } | null;
  /** Tries in a row that found no place, by scare. */
  fails: Map<string, number>;
  /** The one waiting, and the last one before it (it counts for nothing if it is given up). */
  waiting: {
    eid: number;
    since: number;
    before: string | null;
    beforeAt: number;
    beforeCover: { x: number; z: number } | null;
  } | null;
}

export interface Scares {
  tick(t: number): void;
  /** Scare `scareId`'s enemy burst out. */
  burst(scareId: string): void;
  /** Whether enemy `enemyId` is held back from other spawns now (a first one still to come). */
  holds(enemyId: string): boolean;
}

export function createScares(deps: ScareDeps): Scares {
  const paces = new Map<number, Pace>();
  const secs = (s: number) => Math.round(s * deps.hz);
  /** Kinds of enemy a scare has burst out with: a first of its kind holds them back no longer. */
  const sprung = new Set<string>();
  /** Scares that have run (burst) at least once. */
  const ran = new Set<string>();
  let now = 0;

  function pick(player: ScarePlayer, pace: Pace, t: number): ScareDef | null {
    const phase = deps.phase();
    const open = deps.scares.filter(
      // The first one: open on day 1 until it has run once, even when another came first (#505:
      // on a road "Behind you" often does), with the normal gap between them.
      (s) =>
        s.phases.includes(phase) && !(s.firstOnly && (ran.has(s.id) || (deps.day?.() ?? 1) > 1)),
    );
    // Too few to keep from repeating: the last may come again, once enough time has gone by.
    const again = open.length < FEW && t - pace.lastAt >= secs(AGAIN_AFTER_SECONDS);
    const allowed = open.filter((s) => s.id !== pace.lastId || again);
    // One that failed to find a place twice running lets the others have their turn.
    const fresh = allowed.filter(
      (s) =>
        (pace.fails.get(s.id) ?? 0) < (s.firstOnly ? FIRST_FAILS_BEFORE_NEXT : FAILS_BEFORE_NEXT),
    );
    const can = fresh.length > 0 ? fresh : allowed;
    if (fresh.length === 0) pace.fails.clear();
    // The first of its kind, while it can still be the first, comes before any other.
    const firsts = can.filter((s) => s.firstOnly);
    if (firsts.length > 0) return firsts[0]!;
    const total = can.reduce((n, s) => n + s.weight, 0);
    if (total <= 0) return null;
    let roll = deps.rng.next() * total;
    for (const s of can) {
      roll -= s.weight;
      if (roll < 0) return s;
    }
    return can[can.length - 1] ?? null;
  }

  function fair(x: number, z: number, enemyId: string, players: readonly ScarePlayer[]): boolean {
    if (!deps.standable(x, z) || deps.inFirelight(x, z) || deps.seen(x, z, enemyId)) return false;
    if (!players.every((p) => Math.hypot(p.x - x, p.z - z) >= NEAREST)) return false;
    return !deps.reachable || players.some((p) => deps.reachable!(x, z, p.x, p.z, enemyId));
  }

  function place(
    def: ScareDef,
    p: ScarePlayer,
    players: readonly ScarePlayer[],
    pace: Pace,
  ): { x: number; z: number; yaw: number; cover?: { x: number; z: number; r: number } } | null {
    const fx = -Math.sin(p.yaw);
    const fz = -Math.cos(p.yaw);
    const between = ([a, b]: readonly [number, number]) => a + deps.rng.next() * (b - a);
    if (def.waits === 'IN_THE_OPEN') {
      for (let i = 0; i < TRIES; i++) {
        let x: number;
        let z: number;
        if (def.spread !== undefined) {
          const d = between(def.ahead);
          const off = ((deps.rng.next() * 2 - 1) * def.spread * Math.PI) / 180;
          const [c, s] = [Math.cos(off), Math.sin(off)];
          x = p.x + (fx * c - fz * s) * d;
          z = p.z + (fz * c + fx * s) * d;
        } else {
          const ahead = between(def.ahead);
          const aside = between(def.aside) * (deps.rng.next() < 0.5 ? -1 : 1);
          x = p.x + fx * ahead - fz * aside;
          z = p.z + fz * ahead + fx * aside;
        }
        // Its back to them: it looks the way they would come on it.
        if (fair(x, z, def.enemy, players))
          return { x, z, yaw: Math.atan2(-(x - p.x), -(z - p.z)) };
      }
      return null;
    }
    // BEHIND_COVER: a trunk beside the way ahead wide enough to hide it; it stands close on its
    // far side from them.
    const body = deps.body(def.enemy).radius;
    const last = def.id === pace.lastId ? pace.lastCover : null;
    const trunks = deps.trunks.filter((t) => {
      if (t.w === undefined ? t.r < body + COVER_MARGIN : t.w < COVER_MIN_WIDTH) return false;
      if (last && Math.hypot(t.x - last.x, t.z - last.z) < AGAIN_APART) return false;
      const dx = t.x - p.x;
      const dz = t.z - p.z;
      const ahead = dx * fx + dz * fz;
      const aside = Math.abs(dx * -fz + dz * fx);
      return (
        ahead >= def.ahead[0] &&
        ahead <= def.ahead[1] &&
        aside >= def.aside[0] &&
        aside <= def.aside[1]
      );
    });
    for (let i = 0; i < Math.min(TRIES, trunks.length); i++) {
      const t = trunks[Math.floor(deps.rng.next() * trunks.length)]!;
      // Away from the middle of where they see from (as `WAIT` keeps it), not from their feet.
      const dx = t.x - (p.x - fx * VIEW_BACK);
      const dz = t.z - (p.z - fz * VIEW_BACK);
      const d = Math.hypot(dx, dz);
      const off = t.r + body + BEHIND_GAP;
      const x = t.x + (dx / d) * off;
      const z = t.z + (dz / d) * off;
      if (fair(x, z, def.enemy, players)) return { x, z, yaw: Math.atan2(dx, dz), cover: t };
    }
    return null;
  }

  return {
    burst(scareId) {
      const def = deps.scares.find((s) => s.id === scareId);
      if (def) sprung.add(def.enemy);
      ran.add(scareId);
    },
    holds(enemyId) {
      if (now >= secs(FIRST_HOLD_SECONDS) || sprung.has(enemyId)) return false;
      return deps.scares.some((s) => s.firstOnly && s.enemy === enemyId);
    },
    tick(t) {
      now = t;
      if (t % deps.hz !== 0) return;
      const players = deps.players();
      for (const p of players) {
        let pace = paces.get(p.eid);
        if (!pace) {
          pace = {
            calmSince: t,
            nextAt: secs(FIRST_CALM_SECONDS),
            lastId: null,
            lastAt: -Infinity,
            lastCover: null,
            fails: new Map(),
            waiting: null,
          };
          paces.set(p.eid, pace);
        }
        // One still waiting for them: nothing new; one left far behind or long forgotten goes.
        if (pace.waiting) {
          const w = pace.waiting;
          if (!deps.waiting(w.eid)) {
            pace.waiting = null;
          } else {
            continue;
          }
        }
        if (p.fighting || p.health < HURT_BELOW) {
          pace.calmSince = t;
          continue;
        }
        // Never at the fire, but passing by it is no fight: it does not start the calm over (#505:
        // on a small place round the camp, a walk crosses its light again and again).
        if (p.atFire) continue;
        if (t < pace.nextAt || t - pace.calmSince < secs(CALM_SECONDS)) continue;
        const def = pick(p, pace, t);
        if (!def) continue;
        const at = place(def, p, players, pace);
        if (!at) {
          pace.fails.set(def.id, (pace.fails.get(def.id) ?? 0) + 1);
          pace.nextAt = t + secs(RETRY_SECONDS);
          continue;
        }
        pace.fails.delete(def.id);
        const eid = deps.spawn(def.enemy, at.x, at.z, at.yaw);
        if (eid === null) {
          pace.nextAt = t + secs(RETRY_SECONDS);
          continue;
        }
        deps.lieInWait(eid, def, p.eid, at.cover ?? null);
        deps.started(def.id, eid, p.eid, { x: at.x, z: at.z });
        pace.waiting = {
          eid,
          since: t,
          before: pace.lastId,
          beforeAt: pace.lastAt,
          beforeCover: pace.lastCover,
        };
        pace.lastId = def.id;
        pace.lastAt = t;
        pace.lastCover = at.cover ? { x: at.cover.x, z: at.cover.z } : null;
        const [a, b] = GAP_SECONDS;
        pace.nextAt = t + secs(a + deps.rng.next() * (b - a));
      }
      // Ones that waited for nothing: too long, or their player went far off. Taken unseen.
      for (const [player, pace] of paces) {
        const w = pace.waiting;
        if (!w || !deps.waiting(w.eid)) continue;
        const at = deps.position(w.eid);
        const p = players.find((q) => q.eid === player);
        const far = !p || !at || Math.hypot(p.x - at.x, p.z - at.z) > GIVE_UP_METRES;
        const kind = deps.kindOf(w.eid);
        const unseen = !at || !kind || !deps.seen(at.x, at.z, kind);
        const def = deps.scares.find((d) => d.id === pace.lastId);
        const passed =
          def?.picture !== undefined &&
          p !== undefined &&
          at !== null &&
          offLook(p, at) > (PASSED_DEGREES * Math.PI) / 180;
        if (passed && unseen) pace.nextAt = t + secs(RETRY_SECONDS);
        if ((far || passed || t - w.since > secs(GIVE_UP_SECONDS)) && unseen) {
          deps.remove(w.eid);
          // Never seen, never sprung: as if it had not been.
          pace.lastId = w.before;
          pace.lastAt = w.beforeAt;
          pace.lastCover = w.beforeCover;
          pace.waiting = null;
        }
      }
    },
  };
}

/** How far `at` lies off where `p` looks, radians (0: straight ahead, pi: straight behind). */
function offLook(p: { x: number; z: number; yaw: number }, at: { x: number; z: number }): number {
  const dx = at.x - p.x;
  const dz = at.z - p.z;
  const d = Math.hypot(dx, dz) || 1;
  const cos = (dx * -Math.sin(p.yaw) + dz * -Math.cos(p.yaw)) / d;
  return Math.acos(Math.max(-1, Math.min(1, cos)));
}
