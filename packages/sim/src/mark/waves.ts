import type { EnemyDef, EnemyTableDef, MarkRulesDef } from '@fch/content';
import type { MarkTonight } from './mark';
import type { Phase } from '@fch/protocol';
import type { Rng } from '@fch/shared';
import { pickEnemy } from '../ai/spawner';
import { wayOut } from '../ai/way-out';

/**
 * The night's wave (#51): what the day's Mark brings to camp. At nightfall the room's total Mark
 * becomes a queue of enemies, mostly of the kinds the players angered (so they know who comes),
 * filled up from the enemy tables of the zones the Mark was earned in. They spawn out of sight
 * and beyond every light, never near a player out in the forest, a few at a time up to a cap
 * sized for a phone, and walk to camp. At dawn the survivors leave, unseen.
 */

/**
 * How many come for a room total of `total` Mark among `players` players: `perMark × total`,
 * scaled by `players^(exponent − 1)` so a bigger room's wave grows less than its total, and
 * never past `maxTotal`. `atLeast` come whatever the Mark.
 */
export function waveSize(rules: MarkRulesDef['waves'], total: number, players: number): number {
  if (players <= 0) return 0;
  const n = total > 0 ? rules.perMark * total * players ** (rules.playerExponent - 1) : 0;
  return Math.min(rules.maxTotal, Math.max(rules.atLeast, Math.round(n)));
}

/** A weighted pick from `weights`, in key order, or null when all are 0. */
function pickWeighted(weights: ReadonlyMap<string, number>, rng: Rng): string | null {
  const keys = [...weights.keys()].sort();
  const total = keys.reduce((n, k) => n + Math.max(0, weights.get(k) ?? 0), 0);
  if (!(total > 0)) return null;
  let roll = rng.next() * total;
  for (const k of keys) {
    roll -= Math.max(0, weights.get(k) ?? 0);
    if (roll < 0) return k;
  }
  return keys[keys.length - 1] ?? null;
}

/**
 * The night's queue: `size` enemy kinds. Each is, with `angeredShare`, one of the kinds angered
 * (weighted by the Mark each gave); otherwise a pick for NIGHT from the tables of a zone the Mark
 * was earned in (weighted likewise). Falls back to the other when one is empty.
 */
export function planWave(
  rules: MarkRulesDef['waves'],
  size: number,
  angered: ReadonlyMap<string, number>,
  zones: ReadonlyMap<string, number>,
  tablesFor: (zoneId: string) => readonly EnemyTableDef[],
  rng: Rng,
): string[] {
  const out: string[] = [];
  for (let i = 0; i < size; i++) {
    const fromAngered = rng.next() < rules.angeredShare;
    const fromTable = () => {
      const zone = pickWeighted(zones, rng);
      return zone ? pickEnemy(tablesFor(zone), 'NIGHT', rng) : null;
    };
    const kind = fromAngered
      ? (pickWeighted(angered, rng) ?? fromTable())
      : (fromTable() ?? pickWeighted(angered, rng));
    if (kind) out.push(kind);
  }
  return out;
}

export interface WaveDeps {
  readonly rules: MarkRulesDef['waves'];
  readonly rng: Rng;
  readonly dt: number;
  readonly phase: () => Phase;
  /** Which night it is: 1 on the first (#482: `atLeastByNight`). */
  readonly night?: () => number;
  /** How far through the night it is, 0 to 1 (#482: `halfNightExtra`). */
  readonly nightShare?: () => number;
  /** Seconds left of the night (#482: `replace.notInLastSeconds`). */
  readonly nightLeft?: () => number;
  /** Whether waves may come at all (the switch, and enemy spawning). */
  readonly enabled: () => boolean;
  readonly camp: { readonly x: number; readonly z: number };
  /** Connected players who are up: no one appears near them. */
  readonly players: () => readonly { eid: number; x: number; z: number }[];
  /** Tonight's Mark as announced at nightfall: the wave is planned from it. */
  readonly tonight: () => MarkTonight;
  readonly tablesFor: (zoneId: string) => readonly EnemyTableDef[];
  /** The zone camp is in: who comes from there when nobody was angered (`atLeast`). */
  readonly home?: () => string | null;
  readonly enemy: (enemyId: string) => EnemyDef | undefined;
  readonly walkable: (x: number, z: number, maxDepth: number) => boolean;
  readonly watched: (x: number, z: number) => boolean;
  readonly sourceLight: (x: number, z: number) => number;
  readonly insideFire: (x: number, z: number, bodyRadius: number) => boolean;
  readonly spawn: (enemyId: string, x: number, z: number, yaw: number) => number;
  readonly despawn: (eid: number) => void;
  /** Call it to camp, at (x, z), from the dark. */
  readonly summon: (eid: number, x: number, z: number) => void;
  /** Send it walking to (x, z): away, at dawn. */
  readonly sendTo: (eid: number, x: number, z: number) => void;
  readonly alive: (eid: number) => boolean;
  readonly exists: (eid: number) => boolean;
  readonly position: (eid: number) => { x: number; z: number } | null;
  /** When the last peace a player has now ends, a tick (#394); null if nobody is at peace. */
  readonly peaceEnds?: () => number | null;
  /** Whether a player is down now. */
  readonly anyDown?: () => boolean;
  /** Whether packs come tonight (#486: `rules.packs`). Absent: no. */
  readonly packsOn?: boolean;
  /** How far into the night it is, seconds (#486). */
  readonly nightSeconds?: () => number;
}

export interface WaveRuntime {
  /** The spawner hook: runs at the start of every AI think. */
  readonly spawner: (tick: number) => void;
  /** Kinds still to come tonight. */
  queued(): readonly string[];
  /** The wave's enemies in the world, living or not. */
  members(): readonly number[];
  /**
   * Mercy sent `eid` away from a beaten player (#394). At night a member sent away is replaced
   * (#482): from night two on, one sets out as the player's peace ends; on night one later, and
   * one at a time.
   */
  sentAway(eid: number, tick: number): void;
}

/** Tries for a spawn point per spawn. */
const TRIES = 12;

export function createWaves(deps: WaveDeps): WaveRuntime {
  const { rules, rng, camp } = deps;
  let queue: string[] = [];
  const members = new Set<number>();
  /** How deep each wades. */
  const wades = new Map<number, number>();
  const leaving = new Set<number>();
  let lastPhase: Phase | null = null;
  const every = Math.max(1, Math.round(rules.spawnEverySeconds / deps.dt));

  /** Those still to join half-way through tonight (#482). */
  let extra = 0;
  /** The night's wave, `more` of them or as many as tonight's Mark brings. */
  const plan = (more?: number): string[] => {
    const t = deps.tonight();
    const home = t.angered.size === 0 && t.zones.size === 0 ? (deps.home?.() ?? null) : null;
    const zones = home === null ? t.zones : new Map([[home, 1]]);
    const byNight = rules.atLeastByNight;
    const night = Math.max(1, deps.night?.() ?? 1);
    const atLeast = byNight ? (byNight[Math.min(night, byNight.length) - 1] ?? 0) : rules.atLeast;
    const size = more ?? waveSize({ ...rules, atLeast }, t.total, t.players.length);
    return planWave(rules, size, t.angered, zones, deps.tablesFor, rng);
  };
  let planned = 0;

  /** Replacements due (#482): the tick each sets out on. */
  let due: number[] = [];
  /** Members sent away by mercy, not yet given a time to be replaced: the tick each was sent. */
  let owed: number[] = [];
  /** Every pack's members (#486): none of them is of the wave's count, or replaced. */
  const pack = new Set<number>();
  /** The last pack, when it set out, and when the next may. */
  const current = new Set<number>();
  let packAt = -1;
  let nextPackAt = Number.POSITIVE_INFINITY;
  /** Those of the wave counted as killed, and how many were replaced tonight. */
  const fallen = new Set<number>();
  let replaced = 0;
  /** How many the night's wave holds at most at once (its ladder count, with the half-night extra). */
  let wanted = 0;

  const nightfall = () => {
    queue = [];
    extra = 0;
    planned = 0;
    due = [];
    owed = [];
    fallen.clear();
    current.clear();
    packAt = -1;
    nextPackAt = Number.POSITIVE_INFINITY;
    replaced = 0;
    wanted = 0;
    if (!deps.enabled()) return;
    queue = plan();
    planned = queue.length;
    extra = Math.max(0, Math.min(rules.halfNightExtra, rules.maxTotal - planned));
    wanted = planned;
  };

  /** A killed member of tonight's wave: another sets out later (#482). */
  const replaceLater = (tick: number) => {
    const r = rules.replace;
    if (!r) return;
    if (replaced + due.length >= Math.round(wanted * r.mostTimes)) return;
    const [lo, hi] = r.afterSeconds;
    const firstNight = Math.max(1, deps.night?.() ?? 1) === 1;
    const wait =
      lo + rng.next() * Math.max(0, hi - lo) + (firstNight ? r.firstNightSlower * replaced : 0);
    due.push(tick + Math.round(wait / deps.dt));
  };

  /**
   * Those sent away by mercy get their time once the beaten player's peace is known: from night
   * two on they set out as it ends; on night one `firstNightSlower` after it at the soonest, and
   * each further one `afterSeconds` after the one before. With no peace to wait for (someone
   * brought them up again) and nobody down, as if killed.
   */
  const settleOwed = (tick: number) => {
    const r = rules.replace;
    if (!r || owed.length === 0) return;
    const end = deps.peaceEnds?.() ?? null;
    const [lo, hi] = r.afterSeconds;
    const firstNight = Math.max(1, deps.night?.() ?? 1) === 1;
    const still: number[] = [];
    let after = end ?? tick;
    for (const sent of owed) {
      if (replaced + due.length >= Math.round(wanted * r.mostTimes)) break;
      if (end !== null) {
        if (!firstNight) due.push(end);
        else {
          const wait = r.firstNightSlower + rng.next() * Math.max(0, lo - r.firstNightSlower);
          after += Math.round(wait / deps.dt);
          due.push(after);
          after += Math.round(lo / deps.dt);
        }
      } else if (tick - sent >= Math.round(hi / deps.dt) && !(deps.anyDown?.() ?? false))
        replaceLater(tick);
      else still.push(sent);
    }
    owed = still;
  };

  /** Whether tonight's pack is about: one of it up and not leaving. */
  const packAbout = () => {
    for (const eid of current) if (deps.alive(eid) && !leaving.has(eid)) return true;
    return false;
  };

  /**
   * A pack (#486): a kind that comes several at once, as its own beat between the wave's attacks.
   * From `fromNight` on, `firstAfterSeconds` into the night at the soonest and `gapSeconds` after
   * the last pack was gone; only while the wave is short of its count (one down and not yet
   * replaced), never with a full wave, and none in the night's last seconds. Those of it still
   * about after `staySeconds` turn and go. While it is about, the wave's own wait.
   */
  const packs = (tick: number) => {
    const p = rules.packs;
    if (!p || !deps.packsOn) return;
    const night = Math.max(1, deps.night?.() ?? 1);
    if (night < p.fromNight) return;
    const seconds = (ticks: number) => ticks * deps.dt;
    if (packAt >= 0) {
      if (seconds(tick - packAt) >= p.staySeconds) {
        for (const eid of current) {
          if (leaving.has(eid) || !deps.alive(eid)) continue;
          leaving.add(eid);
          const at = deps.position(eid);
          if (!at) continue;
          const wade = wades.get(eid) ?? 0;
          const to = wayOut(camp, at, rules.leaveDistance, (x, z) => deps.walkable(x, z, wade));
          deps.sendTo(eid, to.x, to.z);
        }
      }
      if (packAbout()) return;
      // Gone: the next may come after a while.
      if (nextPackAt === Number.POSITIVE_INFINITY) {
        const [lo, hi] = p.gapSeconds;
        nextPackAt = tick + Math.round((lo + rng.next() * Math.max(0, hi - lo)) / deps.dt);
      }
    }
    if ((deps.nightSeconds?.() ?? Infinity) < p.firstAfterSeconds) return;
    if (packAt >= 0 && tick < nextPackAt) return;
    if ((deps.nightLeft?.() ?? Infinity) <= (rules.replace?.notInLastSeconds ?? 40)) return;
    let living = 0;
    for (const eid of members) if (!pack.has(eid) && deps.alive(eid) && !fallen.has(eid)) living++;
    if (living >= wanted) return;
    // Which kind, how many, and where: all of them together, out of sight.
    const total = p.kinds.reduce((s, k) => s + k.weight, 0);
    let pick = rng.next() * total;
    const kind = p.kinds.find((k) => (pick -= k.weight) < 0) ?? p.kinds[p.kinds.length - 1]!;
    const def = deps.enemy(kind.enemy);
    if (!def) return;
    const at = pointFor(def);
    if (!at) return;
    current.clear();
    const size = kind.early && night <= kind.early.throughNight ? kind.early.size : kind.size;
    const n = size.min + Math.floor(rng.next() * (size.max - size.min + 1));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 2 * Math.PI;
      const x = at.x + (i === 0 ? 0 : Math.cos(a) * 1.5);
      const z = at.z + (i === 0 ? 0 : Math.sin(a) * 1.5);
      const there = deps.walkable(x, z, def.ai.maxWadeDepth) ? { x, z } : at;
      const yaw = Math.atan2(-(camp.x - there.x), -(camp.z - there.z));
      const eid = deps.spawn(kind.enemy, there.x, there.z, yaw);
      members.add(eid);
      pack.add(eid);
      current.add(eid);
      wades.set(eid, def.ai.maxWadeDepth);
      deps.summon(eid, camp.x, camp.z);
    }
    packAt = tick;
    nextPackAt = Number.POSITIVE_INFINITY;
  };

  /** A point it may appear at: out of sight, beyond every light, away from anyone out there. */
  const pointFor = (def: EnemyDef): { x: number; z: number } | null => {
    const players = deps.players();
    for (let i = 0; i < TRIES; i++) {
      const a = rng.next() * 2 * Math.PI;
      const r = rules.minFromCamp + rng.next() * (rules.maxFromCamp - rules.minFromCamp);
      const x = camp.x + Math.cos(a) * r;
      const z = camp.z + Math.sin(a) * r;
      const unfair = players.some(
        (p) =>
          Math.hypot(p.x - camp.x, p.z - camp.z) > rules.campRadius &&
          Math.hypot(p.x - x, p.z - z) < rules.fairDistance,
      );
      if (unfair) continue;
      if (!deps.walkable(x, z, def.ai.maxWadeDepth)) continue;
      if (deps.insideFire(x, z, def.body.radius)) continue;
      if (deps.sourceLight(x, z) > rules.maxLight) continue;
      if (deps.watched(x, z)) continue;
      return { x, z };
    }
    return null;
  };

  const spawner = (tick: number) => {
    const phase = deps.phase();
    if (phase !== lastPhase) {
      if (phase === 'NIGHT') nightfall();
      if (phase === 'DAWN' || phase === 'DAY') {
        queue = [];
        // Survivors turn and go back into the trees.
        for (const eid of members) {
          if (leaving.has(eid)) continue;
          leaving.add(eid);
          const p = deps.position(eid);
          if (!p || !deps.alive(eid)) continue;
          const wade = wades.get(eid) ?? 0;
          const to = wayOut(camp, p, rules.leaveDistance, (x, z) => deps.walkable(x, z, wade));
          deps.sendTo(eid, to.x, to.z);
        }
      }
      lastPhase = phase;
    }
    for (const eid of members) {
      if (!deps.exists(eid)) {
        // Gone before it was seen down (#482): it counts as killed all the same.
        if (
          phase === 'NIGHT' &&
          rules.replace &&
          !pack.has(eid) &&
          !fallen.has(eid) &&
          !leaving.has(eid)
        )
          replaceLater(tick);
        // Its id may be given to another later.
        fallen.delete(eid);
        members.delete(eid);
        wades.delete(eid);
        leaving.delete(eid);
        pack.delete(eid);
        current.delete(eid);
      }
    }
    // By day, the wave is gone as soon as no one sees it.
    if (phase === 'DAWN' || phase === 'DAY') {
      for (const eid of members) {
        const p = deps.position(eid);
        if (p && deps.watched(p.x, p.z)) continue;
        members.delete(eid);
        wades.delete(eid);
        leaving.delete(eid);
        pack.delete(eid);
        current.delete(eid);
        deps.despawn(eid);
      }
      return;
    }
    if (phase === 'NIGHT' && extra > 0 && (deps.nightShare?.() ?? 0) >= 0.5) {
      queue.push(...plan(extra));
      wanted += extra;
      extra = 0;
    }
    if (phase === 'NIGHT' && rules.replace) {
      for (const eid of members) {
        if (pack.has(eid) || fallen.has(eid) || leaving.has(eid) || deps.alive(eid)) continue;
        fallen.add(eid);
        replaceLater(tick);
      }
      settleOwed(tick);
      const late = (deps.nightLeft?.() ?? Infinity) <= rules.replace.notInLastSeconds;
      if (late) due = [];
      // While a pack is about, the wave's own wait (#486): it is a beat of its own.
      else if (due.length > 0 && !packAbout()) {
        // One sent away and still walking off is no longer of it.
        let living = 0;
        for (const eid of members)
          if (!pack.has(eid) && deps.alive(eid) && !fallen.has(eid)) living++;
        // Up to the wave's count: never more of it about at once than the night brought. One
        // that cannot come yet waits for room.
        due.sort((a, b) => a - b);
        while (due.length > 0 && (due[0] as number) <= tick && living + queue.length < wanted) {
          due.shift();
          queue.push(...plan(1));
          replaced++;
        }
      }
    }
    if (phase === 'NIGHT') packs(tick);
    if (phase !== 'NIGHT' || queue.length === 0 || tick % every !== 0) return;
    if (packAbout()) return;
    let living = 0;
    for (const eid of members) if (!pack.has(eid) && deps.alive(eid)) living++;
    if (living >= rules.liveCap) return;
    const enemyId = queue[0] as string;
    const def = deps.enemy(enemyId);
    if (!def) {
      queue.shift();
      return;
    }
    const at = pointFor(def);
    if (!at) return;
    queue.shift();
    const eid = deps.spawn(enemyId, at.x, at.z, Math.atan2(-(camp.x - at.x), -(camp.z - at.z)));
    members.add(eid);
    wades.set(eid, def.ai.maxWadeDepth);
    deps.summon(eid, camp.x, camp.z);
  };

  return {
    spawner,
    queued: () => queue,
    members: () => [...members],
    sentAway(eid, tick) {
      if (deps.phase() !== 'NIGHT' || !rules.replace) return;
      if (!members.has(eid) || pack.has(eid) || fallen.has(eid) || leaving.has(eid)) return;
      fallen.add(eid);
      owed.push(tick);
    },
  };
}
