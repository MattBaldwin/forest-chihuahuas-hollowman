import {
  EnemyTableType,
  MarkRulesType,
  MarkSourceType,
  PoiType,
  type ContentRegistry,
  type MarkRulesDef,
  type MarkSourceKind,
} from '@fch/content';
import type { MarkReason, Phase, SimEvent } from '@fch/protocol';
import type { EventBus } from '../events';

/**
 * Mark (#51; bible: "hostile daytime encounters raise a player's Mark; at night, marked enemies
 * converge on camp. More Mark means a harder night and better rewards").
 *
 * It watches the AI rather than changing it: an enemy that chases or strikes a player is *engaged*
 * with them for the day. If it gives up on them (back to idling or patrolling) while both live,
 * they FLED. At nightfall every enemy engaged with them that day and not killed was LEFT_ALIVE.
 * One enemy counts once per player per day, whichever source is larger; kills add nothing.
 * Entering a hostile POI (one whose definition has a `mark`) counts once per POI per player per
 * day. Mark is earned by DAY and through DUSK; at nightfall it is frozen and announced
 * (`DUSK_SUMMARY`), and nothing counts again until the next day, so the night's wave is the one
 * announced and the night's rewards cannot be raised by kiting at the fire.
 *
 * Each point of Mark remembers the enemy kind and the zone that gave it, so the night's wave can
 * bring back who was angered. After a night survived, `keepAfterDawn` of it stays; after a team
 * wipe, all of it.
 */

/** An enemy as Mark sees it this tick. */
export interface MarkEnemy {
  readonly eid: number;
  readonly enemyId: string;
  readonly state: string;
  readonly target: number | null;
  readonly x: number;
  readonly z: number;
  readonly defeated: boolean;
}

/** A player as Mark sees it this tick. */
export interface MarkPlayer {
  readonly eid: number;
  readonly x: number;
  readonly z: number;
  /** Up and fighting: not downed, not defeated. */
  readonly up: boolean;
}

/** A placed POI that marks whoever enters it. */
export interface MarkPoi {
  readonly id: number;
  readonly poi: string;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
}

export interface MarkDeps {
  readonly events: EventBus;
  readonly content: ContentRegistry;
  readonly tick: () => number;
  /** Who receives a player's own `MARK_CHANGED` (their player id); the dusk summary goes to all. */
  readonly audience: (eid: number) => string | undefined;
  readonly enemies: () => readonly MarkEnemy[];
  readonly players: () => readonly MarkPlayer[];
  readonly zoneAt: (x: number, z: number) => string | null;
  /** Every placed POI (worldgen); only those whose definition has a `mark` count. */
  readonly pois: readonly { id: number; poi: string; x: number; z: number; radius: number }[];
  /** The wave tonight for this room total and number of players (the summary reports it). */
  readonly waveSize: (total: number, players: number) => number;
  /** Why there will be no wave tonight whatever the Mark, if there will not be one. */
  readonly waveOff: () => 'ENEMY_SPAWNS_OFF' | null;
  /** The phase now: Mark is earned by DAY and through DUSK, up to nightfall. */
  readonly phase: () => Phase;
}

/** What the night brings, frozen at nightfall: what the summary announced is what comes. */
export interface MarkTonight {
  /** Every connected player at nightfall, downed or not. */
  readonly players: readonly number[];
  readonly total: number;
  readonly angered: ReadonlyMap<string, number>;
  readonly zones: ReadonlyMap<string, number>;
}

export interface MarkRuntime {
  readonly rules: MarkRulesDef;
  /** A player's Mark (0 for anyone unmarked). */
  of(eid: number): number;
  /** The room's total, over the players given. */
  total(players: readonly number[]): number;
  /** Night XP and loot outside firelight scale by this for `eid`: capped (#51). */
  multiplier(eid: number): number;
  /**
   * Tonight's Mark as the summary announced it at nightfall, until dawn; or, before any nightfall
   * (a game started at night), the same taken now over every connected player.
   */
  tonight(): MarkTonight;
  /** Enemy kinds angered, weighted by the Mark each gave, over `players`. */
  angered(players: readonly number[]): Map<string, number>;
  /** Zones Mark was earned in, weighted, over `players`. */
  zones(players: readonly number[]): Map<string, number>;
  /** Raise a player's Mark from a source (tests, tools; NEST once nests exist). */
  add(eid: number, kind: MarkSourceKind, o?: { enemyId?: string; zone?: string | null }): number;
  /** Set a player's Mark outright (tests, tools, a start scenario). */
  set(eid: number, mark: number): void;
  /**
   * Forget a player who left, with their part of the day: who went for them, what they were
   * credited, the places that marked them.
   */
  remove(eid: number): void;
  /** Once a tick, after the AI. */
  update(): void;
  /** A player's Mark as a `MARK_CHANGED` with reason `SYNC`, not emitted (join, reconnect). */
  sync(eid: number): SimEvent;
  dispose(): void;
}

/** States in which an enemy is after a player (a flier's dive included). */
const ENGAGED = new Set(['CHASE', 'ATTACK', 'DIVE']);
/** States an enemy is in once it has given up on whoever it was after. */
const CALM = new Set(['IDLE', 'PATROL']);

export function createMark(deps: MarkDeps): MarkRuntime {
  const { content, events } = deps;
  const rules = content.all(MarkRulesType)[0];
  if (!rules) throw new Error('No mark-rules content (#51)');
  const amount = (kind: MarkSourceKind): number =>
    content.all(MarkSourceType).find((s) => s.kind === kind)?.amount ?? 0;
  // Only the Hollowman's own count: kinds that turn up in some zone's enemy table.
  const hostile = new Set<string>(
    content.all(EnemyTableType).flatMap((t) => t.entries.map((e) => e.enemy)),
  );
  const markedPois: MarkPoi[] = deps.pois.flatMap((p) => {
    const mark = content.get(PoiType, p.poi)?.mark;
    return mark ? [{ id: p.id, poi: p.poi, x: p.x, z: p.z, radius: p.radius }] : [];
  });

  const mark = new Map<number, number>();
  /** Tonight, frozen at nightfall; null by day. */
  let frozen: MarkTonight | null = null;
  /**
   * Each enemy's serial: entity ids are reused once an enemy is gone, so the day's records are
   * kept by a number that never repeats. An id seen again after its enemy went is a new enemy.
   */
  const serialOf = new Map<number, number>();
  let nextSerial = 1;
  const kinds = new Map<number, Map<string, number>>();
  const zoneMark = new Map<number, Map<string, number>>();
  /** Today, by enemy serial: the players it went for (and where, and what it is). */
  const engaged = new Map<number, Map<number, { enemyId: string; zone: string | null }>>();
  /** Today: the most each enemy has given each player (`player:serial`). */
  const credited = new Map<string, number>();
  /** Today: POIs each player was marked by (`player:poi`). */
  const poisToday = new Set<string>();
  /** Today: engaged enemies (by serial) that were killed. */
  const killed = new Set<number>();
  const lastState = new Map<number, string>();
  let wiped = false;

  const bump = (m: Map<number, Map<string, number>>, eid: number, key: string, by: number) => {
    let inner = m.get(eid);
    if (!inner) m.set(eid, (inner = new Map()));
    inner.set(key, (inner.get(key) ?? 0) + by);
  };

  const emit = (
    eid: number,
    delta: number,
    reason: MarkReason,
    o: { enemyId?: string; poiId?: string } = {},
  ) => {
    const audience = deps.audience(eid);
    events.emit({
      type: 'MARK_CHANGED',
      tick: deps.tick(),
      ...(audience !== undefined ? { audience } : {}),
      entityId: eid,
      mark: mark.get(eid) ?? 0,
      delta,
      reason,
      ...o,
    });
  };

  const raise = (
    eid: number,
    delta: number,
    reason: MarkReason,
    o: { enemyId?: string; zone?: string | null; poiId?: string } = {},
  ): number => {
    if (!(delta > 0)) return 0;
    mark.set(eid, (mark.get(eid) ?? 0) + delta);
    if (o.enemyId) bump(kinds, eid, o.enemyId, delta);
    if (o.zone) bump(zoneMark, eid, o.zone, delta);
    emit(eid, delta, reason, {
      ...(o.enemyId ? { enemyId: o.enemyId } : {}),
      ...(o.poiId ? { poiId: o.poiId } : {}),
    });
    return delta;
  };

  /** One enemy counts once per player per day, whichever source is larger. */
  const credit = (
    player: number,
    enemy: number,
    kind: 'FLED' | 'LEFT_ALIVE',
    o: { enemyId: string; zone: string | null },
  ) => {
    const key = `${player}:${enemy}`;
    const had = credited.get(key) ?? 0;
    const want = amount(kind);
    if (want <= had) return;
    credited.set(key, want);
    raise(player, want - had, kind, o);
  };

  const sum = (m: Map<number, Map<string, number>>, players: readonly number[]) => {
    const out = new Map<string, number>();
    for (const p of players) {
      for (const [k, v] of m.get(p) ?? []) out.set(k, (out.get(k) ?? 0) + v);
    }
    return out;
  };

  const newDay = () => {
    engaged.clear();
    credited.clear();
    poisToday.clear();
    killed.clear();
  };

  const now = (): MarkTonight => {
    const players = deps.players().map((p) => p.eid);
    return {
      players,
      total: runtime.total(players),
      angered: sum(kinds, players),
      zones: sum(zoneMark, players),
    };
  };

  /**
   * Nightfall, the end of dusk: the day's counting stops. Every enemy that went for someone today
   * and was not killed was left alive. Then the night is frozen and announced: the summary and
   * the wave are the same numbers, over the same players (every connected one, downed or not).
   */
  const nightfall = () => {
    for (const [enemy, who] of engaged) {
      if (killed.has(enemy)) continue;
      for (const [player, o] of who) credit(player, enemy, 'LEFT_ALIVE', o);
    }
    frozen = now();
    const { players, total, angered } = frozen;
    const off = deps.waveOff();
    const ranked = [...angered].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
    events.emit({
      type: 'DUSK_SUMMARY',
      tick: deps.tick(),
      players: players.map((eid) => ({ entityId: eid, mark: mark.get(eid) ?? 0 })),
      total,
      wave: off ? 0 : deps.waveSize(total, players.length),
      kinds: ranked.slice(0, 3).map(([k]) => k),
      ...(off ? { waveOff: off } : {}),
    });
  };

  const dawn = () => {
    // A night survived: most of it fades. A team wipe: all of it carries over (bible).
    if (!wiped) {
      const keep = rules.keepAfterDawn;
      for (const [eid, m] of mark) {
        const next = Math.floor(m * keep);
        if (next === m) continue;
        mark.set(eid, next);
        for (const w of [kinds.get(eid), zoneMark.get(eid)]) {
          for (const [k, v] of w ?? []) w!.set(k, v * keep);
        }
        emit(eid, next - m, 'DAWN');
      }
    }
    wiped = false;
    frozen = null;
    newDay();
  };

  const offPhase = events.on('PHASE_CHANGED', (e) => {
    if (e.to === 'NIGHT') nightfall();
    else if (e.to === 'DAWN') dawn();
  });
  const offWipe = events.on('TEAM_WIPED', () => {
    wiped = true;
  });

  const runtime: MarkRuntime = {
    rules,
    of: (eid) => mark.get(eid) ?? 0,
    total: (players) => players.reduce((n, p) => n + (mark.get(p) ?? 0), 0),
    multiplier(eid) {
      const m = rules.multiplier;
      return Math.min(m.maxMultiplier, 1 + m.perMark * (mark.get(eid) ?? 0));
    },
    tonight: () => frozen ?? now(),
    angered: (players) => sum(kinds, players),
    zones: (players) => sum(zoneMark, players),
    add(eid, kind, o = {}) {
      return raise(eid, amount(kind), kind, {
        ...(o.enemyId ? { enemyId: o.enemyId } : {}),
        zone: o.zone ?? null,
      });
    },
    set(eid, value) {
      const was = mark.get(eid) ?? 0;
      mark.set(eid, Math.max(0, value));
      if (value !== was) emit(eid, value - was, 'SYNC');
    },
    remove(eid) {
      mark.delete(eid);
      kinds.delete(eid);
      zoneMark.delete(eid);
      // The day's records go with them: they are not left anything at nightfall, and whoever is
      // given their entity id later starts the day clean.
      for (const [serial, who] of engaged) {
        who.delete(eid);
        if (who.size === 0) engaged.delete(serial);
      }
      const own = `${eid}:`;
      for (const key of credited.keys()) if (key.startsWith(own)) credited.delete(key);
      for (const key of poisToday) if (key.startsWith(own)) poisToday.delete(key);
    },
    update() {
      // Enemies that are gone give up their serials (their records stay for the day).
      const enemies = deps.enemies();
      const present = new Set<number>();
      for (const e of enemies) present.add(e.eid);
      for (const [eid, serial] of serialOf) {
        if (present.has(eid)) continue;
        serialOf.delete(eid);
        lastState.delete(serial);
      }
      // Hostile daytime encounters (bible): nothing counts from nightfall to the next day.
      const phase = deps.phase();
      if (phase !== 'DAY' && phase !== 'DUSK') return;
      const players = deps.players();
      const up = new Set(players.filter((p) => p.up).map((p) => p.eid));
      for (const e of enemies) {
        if (!hostile.has(e.enemyId)) continue;
        let serial = serialOf.get(e.eid);
        if (serial === undefined) serialOf.set(e.eid, (serial = nextSerial++));
        if (e.defeated) {
          if (engaged.has(serial)) killed.add(serial);
          lastState.delete(serial);
          continue;
        }
        const was = lastState.get(serial);
        lastState.set(serial, e.state);
        if (ENGAGED.has(e.state) && e.target !== null && up.has(e.target)) {
          let who = engaged.get(serial);
          if (!who) engaged.set(serial, (who = new Map()));
          if (!who.has(e.target)) {
            who.set(e.target, { enemyId: e.enemyId, zone: deps.zoneAt(e.x, e.z) });
          }
          continue;
        }
        // It gave up on whoever it went for, and lives: they fled it (those still up).
        if (was !== undefined && !CALM.has(was) && CALM.has(e.state)) {
          for (const [player, o] of engaged.get(serial) ?? []) {
            if (up.has(player)) credit(player, serial, 'FLED', o);
          }
        }
      }
      // Hostile places: once per POI per player per day.
      if (markedPois.length > 0) {
        for (const p of players) {
          if (!p.up) continue;
          for (const s of markedPois) {
            if (Math.hypot(p.x - s.x, p.z - s.z) > s.radius) continue;
            const key = `${p.eid}:${s.id}`;
            if (poisToday.has(key)) continue;
            poisToday.add(key);
            raise(p.eid, content.get(PoiType, s.poi)?.mark ?? 0, 'POI', {
              poiId: s.poi,
              zone: deps.zoneAt(s.x, s.z),
            });
          }
        }
      }
    },
    sync: (eid) => ({
      type: 'MARK_CHANGED',
      tick: deps.tick(),
      ...(deps.audience(eid) !== undefined ? { audience: deps.audience(eid) as string } : {}),
      entityId: eid,
      mark: mark.get(eid) ?? 0,
      delta: 0,
      reason: 'SYNC',
    }),
    dispose() {
      offPhase();
      offWipe();
    },
  };
  return runtime;
}
