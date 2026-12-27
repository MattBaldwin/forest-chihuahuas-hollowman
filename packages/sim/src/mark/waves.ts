import type { EnemyDef, EnemyTableDef, MarkRulesDef } from '@fch/content';
import type { MarkTonight } from './mark';
import type { Phase } from '@fch/protocol';
import type { Rng } from '@fch/shared';
import { pickEnemy } from '../ai/spawner';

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
 * never past `maxTotal`.
 */
export function waveSize(rules: MarkRulesDef['waves'], total: number, players: number): number {
  if (!(total > 0) || players <= 0) return 0;
  const n = rules.perMark * total * players ** (rules.playerExponent - 1);
  return Math.min(rules.maxTotal, Math.round(n));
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
  /** Whether waves may come at all (the switch, and enemy spawning). */
  readonly enabled: () => boolean;
  readonly camp: { readonly x: number; readonly z: number };
  /** Connected players who are up: no one appears near them. */
  readonly players: () => readonly { eid: number; x: number; z: number }[];
  /** Tonight's Mark as announced at nightfall: the wave is planned from it. */
  readonly tonight: () => MarkTonight;
  readonly tablesFor: (zoneId: string) => readonly EnemyTableDef[];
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
}

export interface WaveRuntime {
  /** The spawner hook: runs at the start of every AI think. */
  readonly spawner: (tick: number) => void;
  /** Kinds still to come tonight. */
  queued(): readonly string[];
  /** The wave's enemies in the world, living or not. */
  members(): readonly number[];
}

/** Tries for a spawn point per spawn. */
const TRIES = 12;
/** Ways out tried at dawn, radians from straight out... */
const WAYS_OUT = [0, 0.35, -0.35, 0.7, -0.7, 1.1, -1.1, 1.6, -1.6, 2.2, -2.2, Math.PI];
/** ...each as far as it leaves, then nearer, shares of that way. */
const HOW_FAR = [1, 0.8, 0.6, 0.45];

export function createWaves(deps: WaveDeps): WaveRuntime {
  const { rules, rng, camp } = deps;
  let queue: string[] = [];
  const members = new Set<number>();
  /** How deep each wades. */
  const wades = new Map<number, number>();
  const leaving = new Set<number>();
  let lastPhase: Phase | null = null;
  const every = Math.max(1, Math.round(rules.spawnEverySeconds / deps.dt));

  const nightfall = () => {
    queue = [];
    if (!deps.enabled()) return;
    const t = deps.tonight();
    const size = waveSize(rules, t.total, t.players.length);
    queue = planWave(rules, size, t.angered, t.zones, deps.tablesFor, rng);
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

  /**
   * Where one at `p` leaves to: straight out from camp, or as near that as it can stand. Sent into
   * a lake or off the map it found no way and stood by the fire all the next day (#394).
   */
  const wayOut = (p: { x: number; z: number }, wade: number): { x: number; z: number } => {
    const out = Math.atan2(p.z - camp.z, p.x - camp.x);
    const at = (by: number, share: number) => ({
      x: camp.x + Math.cos(out + by) * rules.leaveDistance * share,
      z: camp.z + Math.sin(out + by) * rules.leaveDistance * share,
    });
    for (const share of HOW_FAR) {
      for (const by of WAYS_OUT) {
        const spot = at(by, share);
        if (deps.walkable(spot.x, spot.z, wade)) return spot;
      }
    }
    return at(0, 1);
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
          const to = wayOut(p, wades.get(eid) ?? 0);
          deps.sendTo(eid, to.x, to.z);
        }
      }
      lastPhase = phase;
    }
    for (const eid of members) {
      if (!deps.exists(eid)) {
        members.delete(eid);
        wades.delete(eid);
        leaving.delete(eid);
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
        deps.despawn(eid);
      }
      return;
    }
    if (phase !== 'NIGHT' || queue.length === 0 || tick % every !== 0) return;
    let living = 0;
    for (const eid of members) if (deps.alive(eid)) living++;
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
  };
}
