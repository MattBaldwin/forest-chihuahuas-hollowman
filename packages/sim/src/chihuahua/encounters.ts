import {
  RARITIES,
  type ChihuahuaDef,
  type ChihuahuaEncounters,
  type EnemyDef,
  type Rarity,
  type SpawnRule,
  type ZoneDef,
} from '@fch/content';
import type { Phase, SimEvent } from '@fch/protocol';
import type { Rng } from '@fch/shared';
import type { EventBus } from '../events';

/**
 * Wild chihuahua encounters (#64): which chihuahua a player meets, where, and how it behaves until
 * it is recruited. Everything comes from content: each type's spawn rules and the zone's rarity
 * weights choose it, the session preset's `chihuahuaEncounters` paces it, and the preset's `body`
 * enemy (with the type's own `baseStats`) is what fights and moves. Picks use the seeded RNG.
 *
 * Each player has at most one encounter of their own at a time. The first is guaranteed (see
 * `ChihuahuaEncounters.first`); after that one leaves, the next comes after a cooldown.
 */

/** What may be met right now, beyond place and phase. Both are empty until weather and story land. */
export interface EncounterWorld {
  readonly phase: Phase;
  readonly conditions: readonly string[];
  readonly flags: ReadonlySet<string>;
}

/** What restricts a pick (the first encounter's guarantee, and who already left today). */
export interface PickOptions {
  /** Only this rarity. */
  readonly rarity?: Rarity;
  /** Only in a zone of this ring or nearer. */
  readonly maxRing?: number;
  /** Only types with an ask a new player can meet: a trial, or an offering of these items alone. */
  readonly offerable?: readonly string[];
  /** Never these types. */
  readonly excluded?: ReadonlySet<string>;
  /** Any phase (the guarantee's last resort). */
  readonly anyPhase?: boolean;
}

/** The type's spawn rule that lets it appear in `zoneId` now, if any. */
export function spawnRuleFor(
  def: ChihuahuaDef,
  zoneId: string,
  world: EncounterWorld,
  anyPhase = false,
): SpawnRule | undefined {
  return def.spawn.find(
    (r) =>
      r.zone === zoneId &&
      (anyPhase || r.phases.includes(world.phase)) &&
      r.conditions.every((c) => world.conditions.includes(c)) &&
      (r.requiresFlag === undefined || world.flags.has(r.requiresFlag)),
  );
}

/** Whether a new player can meet one of the type's asks: any trial, or an offering of `offerable`. */
export function meetableBy(def: ChihuahuaDef, offerable: readonly string[]): boolean {
  return def.recruitment.some(
    (m) =>
      m.kind === 'TRIAL' ||
      (m.kind === 'OFFERING' && m.items.every((i) => offerable.includes(i.item))),
  );
}

/**
 * Which chihuahua turns up in `zone` now, or null if none can. A rarity first, by the zone's
 * `chihuahuaRarityWeights` among the rarities with a type that can appear; then a type of that
 * rarity, by its spawn rule's weight.
 */
export function pickChihuahua(
  types: readonly ChihuahuaDef[],
  zone: ZoneDef,
  world: EncounterWorld,
  rng: Rng,
  options: PickOptions = {},
): ChihuahuaDef | null {
  if (options.maxRing !== undefined && zone.ring > options.maxRing) return null;
  const byRarity = new Map<Rarity, { def: ChihuahuaDef; weight: number }[]>();
  for (const def of types) {
    if (options.excluded?.has(def.id)) continue;
    if (options.rarity !== undefined && def.rarity !== options.rarity) continue;
    if (options.offerable && !meetableBy(def, options.offerable)) continue;
    const rule = spawnRuleFor(def, zone.id, world, options.anyPhase);
    if (!rule) continue;
    const list = byRarity.get(def.rarity) ?? [];
    list.push({ def, weight: rule.weight });
    byRarity.set(def.rarity, list);
  }
  const rarities = RARITIES.filter(
    (r) => (zone.chihuahuaRarityWeights[r] ?? 0) > 0 && byRarity.has(r),
  );
  const rarity = weighted(rarities, (r) => zone.chihuahuaRarityWeights[r] ?? 0, rng);
  if (rarity === null) return null;
  return weighted(byRarity.get(rarity) ?? [], (e) => e.weight, rng)?.def ?? null;
}

function weighted<T>(items: readonly T[], weight: (t: T) => number, rng: Rng): T | null {
  const total = items.reduce((sum, t) => sum + weight(t), 0);
  if (!(total > 0)) return null;
  let roll = rng.next() * total;
  for (const t of items) {
    roll -= weight(t);
    if (roll < 0) return t;
  }
  return items[items.length - 1] ?? null;
}

/**
 * The body a wild chihuahua of `type` fights and moves with: the preset's `body` enemy, with the
 * type's own health, bite, bite rate, speed, armour and senses. It yields (runs, fights no more) at
 * `yieldShare` of its health, the floor no blow takes it below.
 */
export function wildBody(template: EnemyDef, type: ChihuahuaDef, yieldShare: number): EnemyDef {
  const s = type.baseStats;
  return {
    ...template,
    name: type.name,
    healthMax: s.health,
    armor: s.armor,
    stats: { ...template.stats, DAMAGE: s.damage },
    walkSpeed: Math.min(template.walkSpeed, s.moveSpeed),
    runSpeed: s.moveSpeed,
    ai: {
      ...template.ai,
      fleeBelowHealth: yieldShare,
      attackCooldownMs: Math.round(1000 / s.attackSpeed),
    },
    perception: { ...template.perception, sightRange: s.senseRadius },
  };
}

/** A player as encounters see one. */
export interface EncounterPlayer {
  /** Stable across reconnects: encounters are owned by players, never by entities. */
  readonly id: string;
  readonly eid: number;
  readonly x: number;
  readonly z: number;
  readonly sprinting: boolean;
  /**
   * Down (#42). Its encounter stays while it is down (one mid-recruitment must not vanish), but a
   * downed player meets, startles and provokes nothing, and is not given a new one.
   */
  readonly down: boolean;
}

/** What encounters read and do in the sim. */
export interface EncounterDeps {
  readonly rng: Rng;
  readonly config: ChihuahuaEncounters;
  /** Seconds per tick. */
  readonly dt: number;
  readonly events: EventBus;
  readonly types: readonly ChihuahuaDef[];
  zone(id: string): ZoneDef | undefined;
  world(): EncounterWorld;
  day(): number;
  /** Seconds since a new game began; null when it began under way (a test start or a save). */
  newGameSeconds(): number | null;
  enabled(): boolean;
  /** Connected players, the downed included (see `EncounterPlayer.down`). */
  players(): readonly EncounterPlayer[];
  zoneAt(x: number, z: number): string | null;
  walkable(x: number, z: number): boolean;
  /** Whether a player can see the point (it appears out of sight). */
  watched(x: number, z: number): boolean;
  spawn(type: ChihuahuaDef, x: number, z: number, yaw: number): number;
  despawn(eid: number): void;
  /** Where it stands, or null once it is gone. */
  position(eid: number): { x: number; y: number; z: number } | null;
  /** Whether it has been hurt to its floor. */
  yielded(eid: number): boolean;
  provoked(eid: number): boolean;
  provoke(eid: number, by: number): void;
}

/** Placement is tried this often, seconds. */
const PLACE_EVERY_SECONDS = 0.5;
/** Tries per placement. */
const PLACE_TRIES = 8;
/** A yielded one is gone once this far from every player and out of sight, or after the time. */
const LEAVE_DISTANCE = 20;
const LEAVE_SECONDS = 30;

interface Encounter {
  readonly eid: number;
  readonly chihuahuaId: string;
  /** The player it came for; null for one placed by hand (tests, tools). */
  readonly owner: string | null;
  nextBarkAt: number;
  warning: { by: number; until: number } | null;
  yieldedAt: number | null;
  /** In a trial (#64 part b): a running player doesn't startle it, and it doesn't bark. */
  engaged: boolean;
}

interface PlayerState {
  firstDone: boolean;
  nextAt: number;
  day: number;
  /** Types that yielded to this player today: they keep away until tomorrow. */
  readonly leftToday: Set<string>;
}

export interface Encounters {
  /**
   * Run each tick, before the AI thinks. Wild ones behave whether or not encounters are on; new
   * ones are placed only while they are.
   */
  step(tick: number): void;
  /** Treat `eid`, a wild chihuahua placed by hand, as an encounter owned by no player. */
  adopt(eid: number, chihuahuaId: string, tick: number): void;
  /**
   * `eid` joined `by`'s party (#64 part b): it leaves the world, and if it was that player's
   * guaranteed first, the guarantee is kept.
   */
  recruited(eid: number, by: string, tick: number): void;
  /**
   * `eid` growls at `by` (a wrong offer, #64 part b): back off within `warnSeconds` or it bites.
   * Ignored when it is not a wild chihuahua, or already provoked, warning or yielding.
   */
  warn(eid: number, by: number, tick: number): void;
  /** Whether a wild one would hear an offer now: not warning, yielding or leaving. */
  listening(eid: number): boolean;
  /** `eid` is in a trial, or no longer: while it is, running doesn't startle it (FOLLOW). */
  engage(eid: number, engaged: boolean): void;
  /**
   * `eid` leaves for the day (a failed trial): it walks off and is gone once out of sight, and
   * keeps away from player `by` until tomorrow.
   */
  leave(eid: number, by: string | null, tick: number): void;
  /** The chihuahua type a wild one is, or undefined. */
  typeOf(eid: number): string | undefined;
  /** Every wild one's type, for a client that joins or reconnects. */
  sync(tick: number): SimEvent;
  /** Wild chihuahuas now, by entity. */
  all(): ReadonlyMap<number, { chihuahuaId: string; owner: string | null }>;
}

export function createEncounters(deps: EncounterDeps): Encounters {
  const { config, rng } = deps;
  const ticks = (seconds: number) => Math.max(1, Math.round(seconds / deps.dt));
  const encounters = new Map<number, Encounter>();
  const players = new Map<string, PlayerState>();

  const stateOf = (id: string): PlayerState => {
    let st = players.get(id);
    if (!st) {
      st = { firstDone: false, nextAt: 0, day: deps.day(), leftToday: new Set() };
      players.set(id, st);
    }
    if (st.day !== deps.day()) {
      st.day = deps.day();
      st.leftToday.clear();
    }
    return st;
  };

  const end = (enc: Encounter, tick: number) => {
    encounters.delete(enc.eid);
    if (enc.owner === null) return;
    const st = stateOf(enc.owner);
    // Until a first is recruited or yields, the guarantee holds: another soon. Then the cooldown.
    const { min, max } = st.firstDone ? config.cooldownSeconds : config.first.retrySeconds;
    st.nextAt = tick + ticks(min + rng.next() * Math.max(0, max - min));
  };

  const warn = (enc: Encounter, by: number, tick: number) => {
    if (enc.warning || enc.yieldedAt !== null || deps.provoked(enc.eid)) return;
    enc.warning = { by, until: tick + ticks(config.warnSeconds) };
    deps.events.emit({
      type: 'CREATURE_WARNED',
      tick,
      entityId: enc.eid,
      targetId: by,
      seconds: config.warnSeconds,
    });
  };

  const update = (enc: Encounter, tick: number, all: readonly EncounterPlayer[]) => {
    const at = deps.position(enc.eid);
    if (!at) {
      end(enc, tick);
      return;
    }
    // Everyone keeps it in the world, the downed too; only those standing can startle it.
    let near = Number.POSITIVE_INFINITY;
    for (const p of all) near = Math.min(near, Math.hypot(p.x - at.x, p.z - at.z));
    const up = all.filter((p) => !p.down);
    if (enc.yieldedAt === null && deps.yielded(enc.eid)) {
      enc.yieldedAt = tick;
      enc.warning = null;
      if (enc.owner !== null) {
        const st = stateOf(enc.owner);
        st.leftToday.add(enc.chihuahuaId);
        st.firstDone = true;
      }
    }
    if (enc.yieldedAt !== null) {
      const away = near >= LEAVE_DISTANCE && !deps.watched(at.x, at.z);
      if (away || tick - enc.yieldedAt >= ticks(LEAVE_SECONDS)) {
        deps.despawn(enc.eid);
        end(enc, tick);
      }
      return;
    }
    if (near > config.despawnRadius) {
      deps.despawn(enc.eid);
      end(enc, tick);
      return;
    }
    if (enc.warning) {
      if (tick >= enc.warning.until) {
        const by = enc.warning.by;
        const p = up.find((q) => q.eid === by);
        enc.warning = null;
        if (p && Math.hypot(p.x - at.x, p.z - at.z) <= config.warnRadius) deps.provoke(enc.eid, by);
      }
    } else if (!enc.engaged && !deps.provoked(enc.eid)) {
      for (const p of up) {
        if (p.sprinting && Math.hypot(p.x - at.x, p.z - at.z) <= config.warnRadius) {
          warn(enc, p.eid, tick);
          break;
        }
      }
    }
    if (
      !enc.engaged &&
      !deps.provoked(enc.eid) &&
      tick >= enc.nextBarkAt &&
      near <= config.barkRadius
    ) {
      enc.nextBarkAt = tick + ticks(config.barkEverySeconds);
      deps.events.emit({
        type: 'CHIHUAHUA_BARKED',
        tick,
        entityId: enc.eid,
        chihuahuaId: enc.chihuahuaId,
        x: at.x,
        y: at.y,
        z: at.z,
        radius: config.barkRadius,
      });
    }
  };

  const place = (p: EncounterPlayer, all: readonly EncounterPlayer[], tick: number) => {
    const st = stateOf(p.id);
    if (tick < st.nextAt) return;
    let options: PickOptions = { excluded: st.leftToday };
    let late = false;
    if (!st.firstDone) {
      const since = deps.newGameSeconds();
      if (since !== null && since < config.first.afterSeconds) return;
      late = since === null || since >= config.first.withinSeconds;
      options = {
        ...options,
        rarity: config.first.rarity,
        maxRing: config.first.maxRing,
        offerable: config.first.offerableItems,
        anyPhase: late,
      };
    }
    for (let i = 0; i < PLACE_TRIES; i++) {
      const angle = rng.next() * 2 * Math.PI;
      const r = config.spawnMin + rng.next() * Math.max(0, config.spawnMax - config.spawnMin);
      const x = p.x + Math.cos(angle) * r;
      const z = p.z + Math.sin(angle) * r;
      if (all.some((q) => Math.hypot(q.x - x, q.z - z) < config.spawnMin)) continue;
      const zoneId = deps.zoneAt(x, z);
      const zone = zoneId === null ? undefined : deps.zone(zoneId);
      if (!zone) continue;
      const type = pickChihuahua(deps.types, zone, deps.world(), rng, options);
      if (!type || !deps.walkable(x, z)) continue;
      // Out of sight, unless the first is overdue: then anywhere it can stand.
      if (!late && deps.watched(x, z)) continue;
      const eid = deps.spawn(type, x, z, Math.atan2(-(p.x - x), -(p.z - z)));
      announce(eid, type.id, tick);
      encounters.set(eid, {
        eid,
        chihuahuaId: type.id,
        owner: p.id,
        // It barks as soon as someone is near enough to hear.
        nextBarkAt: tick,
        warning: null,
        yieldedAt: null,
        engaged: false,
      });
      return;
    }
  };

  /** Tell every client what type a new wild one is (it is not in the snapshot). */
  const announce = (eid: number, chihuahuaId: string, tick: number) =>
    deps.events.emit({
      type: 'WILD_CHIHUAHUAS',
      tick,
      full: false,
      chihuahuas: [{ entity: eid, chihuahuaId }],
    });

  return {
    sync(tick) {
      return {
        type: 'WILD_CHIHUAHUAS',
        tick,
        full: true,
        chihuahuas: [...encounters.values()].map((e) => ({
          entity: e.eid,
          chihuahuaId: e.chihuahuaId,
        })),
      };
    },
    step(tick) {
      if (encounters.size === 0 && !deps.enabled()) return;
      const all = deps.players();
      for (const enc of [...encounters.values()]) update(enc, tick, all);
      if (!deps.enabled() || tick % ticks(PLACE_EVERY_SECONDS) !== 0) return;
      const owners = new Set([...encounters.values()].map((e) => e.owner));
      for (const p of all) if (!p.down && !owners.has(p.id)) place(p, all, tick);
    },
    adopt(eid, chihuahuaId, tick) {
      announce(eid, chihuahuaId, tick);
      encounters.set(eid, {
        eid,
        chihuahuaId,
        owner: null,
        nextBarkAt: tick,
        warning: null,
        yieldedAt: null,
        engaged: false,
      });
    },
    recruited(eid, by, tick) {
      const enc = encounters.get(eid);
      if (!enc) return;
      stateOf(by).firstDone = true;
      deps.despawn(eid);
      end(enc, tick);
    },
    warn(eid, by, tick) {
      const enc = encounters.get(eid);
      if (enc) warn(enc, by, tick);
    },
    listening(eid) {
      const enc = encounters.get(eid);
      return enc !== undefined && enc.warning === null && enc.yieldedAt === null;
    },
    engage(eid, engaged) {
      const enc = encounters.get(eid);
      if (enc) enc.engaged = engaged;
    },
    leave(eid, by, tick) {
      const enc = encounters.get(eid);
      if (!enc || enc.yieldedAt !== null) return;
      enc.yieldedAt = tick;
      enc.warning = null;
      enc.engaged = false;
      if (by !== null) stateOf(by).leftToday.add(enc.chihuahuaId);
    },
    typeOf: (eid) => encounters.get(eid)?.chihuahuaId,
    all: () =>
      new Map(
        [...encounters].map(([eid, e]) => [eid, { chihuahuaId: e.chihuahuaId, owner: e.owner }]),
      ),
  };
}
