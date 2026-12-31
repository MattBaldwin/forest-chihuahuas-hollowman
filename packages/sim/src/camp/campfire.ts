import { ItemType, type CampfireDef, type CampfireTier, type ContentRegistry } from '@fch/content';
import type { CampfireReason, CampfireRefusal, CampfireState, SimEvent } from '@fch/protocol';
import { addComponent, addEntity, type World } from 'bitecs';
import type { Components } from '../components';
import type { EventBus } from '../events';
import type { IntentHandlers, IntentOutcome } from '../intents';
import type { InventoryActions } from '../inventory/actions';
import type { LightActions } from '../light/lights';

/**
 * The camp fire (#52). One entity at the camp's centre carrying the fire's light (#32's
 * `LightSource`, so every light query, and every creature that shuns light, sees it as it is). Its
 * fuel is that light's fuel: the light system burns it down and puts it out when it is gone. This
 * module sizes the light from the fuel, keeps the safe zone, and takes `ADD_FUEL` and
 * `RELIGHT_FIRE`. Rules only; numbers are the `campfire` content.
 *
 * The radius: full down to `fullAtShare` of the fuel, then smoothly (smoothstep) down to
 * `emberShare` of it as the last fuel burns, so the dark creeps in rather than jumping. Fed, it
 * grows back at `growPerSecond`; out, the light and the safe zone are gone at once.
 *
 * The safe zone is where the fire's own light reaches `safeLevel` (the #32 falloff, intensity ×
 * (1 − d²/r²)²): a circle inside the light's edge, where the firelight is plain to see.
 */

/** Where the safe zone is now: no creature that fears fire stands within `radius` of the centre. */
export interface FireZone {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
}

export interface CampfireDeps {
  readonly world: World;
  readonly c: Components;
  readonly events: EventBus;
  readonly content: ContentRegistry;
  readonly def: CampfireDef;
  /** The camp's tier (#53 brings tiers; until then always 1). */
  readonly tier: number;
  readonly at: { x: number; y: number; z: number };
  readonly light: LightActions;
  readonly inventory: Pick<InventoryActions, 'get' | 'take'>;
  readonly tick: () => number;
  /** Seconds per tick. */
  readonly dt: number;
}

export interface CampfireRuntime {
  /** The fire's entity. */
  readonly entity: number;
  /** Its state as clients are told it. */
  state(): CampfireState;
  /** The safe zone now, or null while the fire is out. */
  zone(): FireZone | null;
  /** The fire itself, its ring of stones (`ringRadius`), lit or not: ground nobody stands on. */
  ring(): FireZone;
  /**
   * How many of those who fear it may strike at once at someone by it: none for a while once it is
   * out (its last seconds too), then one (#394). Null: as many as they would anywhere.
   */
  strikers(): number | null;
  /** Fuel straight in or out (tests, tools, a start scenario): clamped to the tier's maximum. */
  setFuel(fuel: number): void;
  /** Light it or put it out without an item (tests, tools). */
  setLit(lit: boolean): void;
  /** Once a tick, after the light system burnt this tick's fuel. */
  update(): void;
  /** Its state as a `CAMPFIRE` event with reason `SYNC`, not emitted (join, reconnect). */
  sync(): SimEvent;
  readonly intents: IntentHandlers;
}

/** Burning still, but about to go out: this near the end nobody strikes any more, seconds. */
const LAST_SECONDS = 5;

const smoothstep = (edge: number, x: number): number => {
  const t = Math.min(1, Math.max(0, x / edge));
  return t * t * (3 - 2 * t);
};

/** The light radius for `share` of the fuel left (0–1), lit. */
export function radiusForFuel(def: CampfireDef, tier: CampfireTier, share: number): number {
  const s = def.emberShare + (1 - def.emberShare) * smoothstep(def.fullAtShare, share);
  return tier.fullRadius * s;
}

/** Where a light of `radius` and `intensity` falls to `level` (#32's falloff), metres. */
export function safeRadiusFor(radius: number, intensity: number, level: number): number {
  if (radius <= 0 || level >= intensity) return 0;
  return radius * Math.sqrt(1 - Math.sqrt(level / intensity));
}

/**
 * Whether the safe zone keeps out a creature of body radius `bodyRadius` at (x, z): it fears fire
 * and its body would overlap the zone. The one boundary every rule uses (paths, moves, lunges).
 */
export function fireBars(
  zone: FireZone | null,
  fearsFire: boolean,
  x: number,
  z: number,
  bodyRadius: number,
): boolean {
  if (!zone || !fearsFire) return false;
  return Math.hypot(x - zone.x, z - zone.z) < zone.radius + bodyRadius;
}

export function createCampfire(deps: CampfireDeps): CampfireRuntime {
  const { world, c, def, events } = deps;
  const L = c.LightSource;
  const tier = def.tiers.find((t) => t.tier === deps.tier) ?? (def.tiers[0] as CampfireTier);

  const eid = addEntity(world);
  addComponent(world, eid, c.Transform);
  c.Transform.x[eid] = deps.at.x;
  c.Transform.y[eid] = deps.at.y;
  c.Transform.z[eid] = deps.at.z;
  c.Transform.yaw[eid] = 0;
  deps.light.attach(eid, def.light);
  const intensity = L.intensity[eid] as number;
  L.fuelMax[eid] = tier.fuelMax;
  L.fuel[eid] = tier.fuelMax * def.startShare;
  L.drainPerSecond[eid] = tier.burnPerSecond;
  L.on[eid] = (L.fuel[eid] as number) > 0;

  const fuel = () => L.fuel[eid] as number;
  const lit = () => L.on[eid] === true && fuel() > 0;
  const target = () => (lit() ? radiusForFuel(def, tier, fuel() / tier.fuelMax) : 0);
  let radius = target();
  let rate = 0;
  let wasLit = lit();
  let glowed = false;
  /** When it last burnt out, and when it last went out or came back (ticks). */
  let burntOut = Number.NEGATIVE_INFINITY;
  let changed = Number.NEGATIVE_INFINITY;
  let nextSync = deps.tick() + Math.max(1, Math.round(def.syncEverySeconds / deps.dt));
  L.radius[eid] = Math.max(radius, 1e-3);

  /** Seconds its embers still glow since it last burnt out. */
  const embers = () => Math.max(0, def.embersSeconds - (deps.tick() - burntOut) * deps.dt);

  const state = (): CampfireState => ({
    entityId: eid,
    x: deps.at.x,
    z: deps.at.z,
    tier: tier.tier,
    lit: lit(),
    fuel: fuel(),
    fuelMax: tier.fuelMax,
    burnPerSecond: tier.burnPerSecond,
    radius,
    radiusPerSecond: rate,
    fullRadius: tier.fullRadius,
    safeRadius: lit() ? safeRadiusFor(radius, intensity, def.safeLevel) : 0,
    ...(def.embersSeconds > 0
      ? { embersLeft: lit() ? 0 : embers(), embersFor: def.embersSeconds }
      : {}),
  });

  const emit = (reason: CampfireReason, extra: { by?: number; itemId?: string } = {}): void => {
    events.emit({ type: 'CAMPFIRE', tick: deps.tick(), ...state(), reason, ...extra });
  };

  /** Size the light to the fuel: shrinking follows the fuel, growing eases in, out is out. */
  const resize = (): void => {
    const want = target();
    const before = radius;
    if (!lit()) radius = 0;
    else if (want > radius) radius = Math.min(want, radius + def.growPerSecond * deps.dt);
    else radius = want;
    rate = (radius - before) / deps.dt;
    L.radius[eid] = Math.max(radius, 1e-3);
  };

  const refuse = (reason: CampfireRefusal): IntentOutcome => ({ ok: false, reason });

  /** Whether `player` stands within reach of the fire's ring. */
  const inReach = (player: number): boolean => {
    const x = c.Transform.x[player];
    const z = c.Transform.z[player];
    if (x === undefined || z === undefined) return false;
    return Math.hypot(x - deps.at.x, z - deps.at.z) - def.ringRadius <= def.reach;
  };

  const has = (player: number, itemId: string): boolean =>
    deps.inventory.get(player)?.slots.some((s) => s !== null && s.itemId === itemId) ?? false;

  const fireOf = (itemId: string) => deps.content.get(ItemType, itemId)?.fire;

  const alive = (player: number): boolean => (c.Health.current[player] ?? 1) > 0;

  return {
    entity: eid,
    state,
    zone: () =>
      lit() && radius > 0
        ? { x: deps.at.x, z: deps.at.z, radius: safeRadiusFor(radius, intensity, def.safeLevel) }
        : null,
    ring: () => ({ x: deps.at.x, z: deps.at.z, radius: def.ringRadius }),
    strikers() {
      if (def.breathSeconds <= 0) return null;
      const since = (deps.tick() - changed) * deps.dt;
      if (since < def.breathSeconds) return 0;
      if (lit()) return fuel() < LAST_SECONDS * tier.burnPerSecond ? 0 : null;
      return since < def.breathSeconds + def.aloneSeconds ? 1 : null;
    },
    setFuel(value) {
      L.fuel[eid] = Math.min(tier.fuelMax, Math.max(0, value));
      if (fuel() <= 0) L.on[eid] = false;
    },
    setLit(on) {
      L.on[eid] = on && fuel() > 0;
    },
    update() {
      resize();
      const now = lit();
      if (wasLit && !now) {
        changed = deps.tick();
        if (fuel() <= 0) burntOut = changed;
        emit('WENT_OUT');
      }
      if (now && !wasLit) changed = deps.tick();
      wasLit = now;
      // Told every second while the embers glow, and on the tick they are cold: what is drawn is
      // what fuel alone can still light.
      const glows = !now && embers() > 0;
      if (glowed && !glows && !now) emit('TICK');
      glowed = glows;
      if (deps.tick() >= nextSync) {
        nextSync = deps.tick() + Math.max(1, Math.round(def.syncEverySeconds / deps.dt));
        if (now || glows) emit('TICK');
      }
    },
    sync: () => ({ type: 'CAMPFIRE', tick: deps.tick(), ...state(), reason: 'SYNC' }),
    intents: {
      ADD_FUEL: (player, intent) => {
        const itemId: unknown = intent.itemId;
        if (typeof itemId !== 'string') return { ok: false, reason: 'INVALID_INTENT' };
        if (!alive(player)) return { ok: false, reason: 'INVALID_INTENT' };
        const seconds = fireOf(itemId)?.fuelSeconds;
        if (seconds === undefined) return refuse('NOT_FUEL');
        if (!inReach(player)) return refuse('OUT_OF_REACH');
        // A feed mostly wasted is refused and the item kept: less than half of it fits (#393).
        if (tier.fuelMax - fuel() < seconds / 2) return refuse('FULL');
        if (!has(player, itemId)) return refuse('NO_ITEM');
        // All or nothing, and exactly one: the pack loses the item only as the fire gains it.
        if (!deps.inventory.take(player, [{ itemId, count: 1 }], 'USED')) return refuse('NO_ITEM');
        const glows = embers() > 0;
        L.fuel[eid] = Math.min(tier.fuelMax, fuel() + seconds);
        if (glows) L.on[eid] = true;
        emit('FED', { by: player, itemId });
        return { ok: true };
      },
      RELIGHT_FIRE: (player, intent) => {
        const asked: unknown = intent.itemId;
        if (asked !== undefined && typeof asked !== 'string') {
          return { ok: false, reason: 'INVALID_INTENT' };
        }
        if (!alive(player)) return { ok: false, reason: 'INVALID_INTENT' };
        if (lit()) return refuse('ALREADY_LIT');
        if (fuel() <= 0) return refuse('NO_FUEL');
        if (!inReach(player)) return refuse('OUT_OF_REACH');
        let itemId = asked;
        if (itemId !== undefined) {
          if (fireOf(itemId)?.starter !== true) return refuse('NOT_A_STARTER');
        } else {
          itemId = deps.inventory
            .get(player)
            ?.slots.find((s) => s !== null && fireOf(s.itemId)?.starter === true)?.itemId;
          if (itemId === undefined) return refuse('NO_ITEM');
        }
        if (!has(player, itemId)) return refuse('NO_ITEM');
        if (!deps.inventory.take(player, [{ itemId, count: 1 }], 'USED')) return refuse('NO_ITEM');
        L.on[eid] = true;
        emit('RELIT', { by: player, itemId });
        return { ok: true };
      },
    },
  };
}
