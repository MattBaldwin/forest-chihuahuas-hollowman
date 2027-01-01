import { LightType, type ContentRegistry, type LightDef } from '@fch/content';
import type { LightChangeReason, LightState, Phase, SimEvent } from '@fch/protocol';
import { addComponent, hasComponent, query, type World } from 'bitecs';
import type { Components } from '../components';
import type { EventBus } from '../events';
import type { IntentHandlers, IntentOutcome } from '../intents';
import type { ResourcePool } from '../inventory/resources';
import type { LightConfig } from './config';

const FULL_TURN = Math.PI * 2;

/** The `light` definitions in `content`, by id. */
export function lightLookup(content: ContentRegistry): ReadonlyMap<string, LightDef> {
  return new Map(content.all(LightType).map((def) => [def.id, def]));
}

/** Everything about one entity's light, for tests, tools and adapters. */
export interface LightView {
  sourceId: string;
  /** Lit now (switched on and not empty). */
  on: boolean;
  radius: number;
  intensity: number;
  /** Full beam width, radians. */
  cone: number;
  height: number;
  toggleable: boolean;
  /** Fuel left (Infinity for a light that never runs out). */
  charge: number;
  chargeMax: number;
  drainPerSecond: number;
  /** Lit and running low (#380). */
  low: boolean;
}

export function hasLight(c: Components, eid: number): boolean {
  return c.LightSource.sourceId[eid] !== undefined;
}

/** Whether the entity's light shines now: switched on, with fuel left. */
export function isLit(c: Components, eid: number): boolean {
  const L = c.LightSource;
  return L.on[eid] === true && (L.fuel[eid] as number) > 0;
}

/**
 * Whether the entity's light is lit and running low (#380): its fuel left lasts no more than its
 * kind's `low.secondsLeft` at its drain. A light that never runs out is never low. Derived, so it
 * needs no state of its own: it starts as the fuel crosses the line and ends when the light goes
 * off, runs dry or is refilled.
 */
export function isLow(c: Components, eid: number): boolean {
  const L = c.LightSource;
  if (!isLit(c, eid)) return false;
  const seconds = L.lowSeconds[eid] ?? 0;
  const fuel = L.fuel[eid] as number;
  return (
    seconds > 0 && Number.isFinite(fuel) && fuel <= (L.drainPerSecond[eid] as number) * seconds
  );
}

/**
 * Give `eid` a light of kind `def`: its numbers are copied, full of fuel, lit if `startsOn`. It
 * can be switched at most once per `cooldownTicks` ticks.
 */
export function attachLight(
  world: World,
  c: Components,
  eid: number,
  def: LightDef,
  cooldownTicks = 0,
  daylight = false,
): void {
  const L = c.LightSource;
  addComponent(world, eid, L);
  const capacity = def.fuel?.capacity ?? Infinity;
  L.sourceId[eid] = def.id;
  L.on[eid] = def.startsOn && !(daylight && def.offInDaylight === true);
  L.radius[eid] = def.radius;
  L.intensity[eid] = def.intensity;
  L.cone[eid] = (Math.min(def.coneDegrees, 360) * Math.PI) / 180;
  L.height[eid] = def.height;
  L.toggleable[eid] = def.toggleable;
  L.fuel[eid] = capacity;
  L.fuelMax[eid] = capacity;
  L.drainPerSecond[eid] = def.fuel?.drainPerSecond ?? 0;
  L.lowSeconds[eid] = def.fuel ? (def.low?.secondsLeft ?? 0) : 0;
  L.buttonHeld[eid] = false;
  L.switchedAt[eid] = -Infinity;
  L.cooldownTicks[eid] = Math.max(0, cooldownTicks);
}

/** A light's whole state as a `LIGHT_CHANGED` event, addressed to its holder if a player. */
export function lightChangedEvent(
  c: Components,
  eid: number,
  reason: LightChangeReason,
  tick: number,
): SimEvent {
  const L = c.LightSource;
  const max = L.fuelMax[eid] as number;
  const finite = Number.isFinite(max);
  const audience = c.Player.playerId[eid];
  return {
    type: 'LIGHT_CHANGED',
    tick,
    ...(audience !== undefined ? { audience } : {}),
    entityId: eid,
    sourceId: L.sourceId[eid] as string,
    reason,
    on: isLit(c, eid),
    charge: finite ? (L.fuel[eid] as number) : 0,
    chargeMax: finite ? max : 0,
    drainPerSecond: finite ? (L.drainPerSecond[eid] as number) : 0,
    ...(isLow(c, eid) ? { low: true as const } : {}),
  };
}

/**
 * Switch a light on or off (`on`), or toggle it (`on` undefined) at tick `tick`. Returns the
 * outcome, and `changed` when it actually switched. Switching on an empty light fails with
 * `NO_CHARGE`; switching again within the light's cooldown fails with `TOO_SOON`.
 */
export function switchLight(
  c: Components,
  eid: number,
  on: boolean | undefined,
  tick: number,
): IntentOutcome & { changed?: boolean } {
  const L = c.LightSource;
  if (!hasLight(c, eid)) return { ok: false, reason: 'NO_LIGHT' };
  if (!L.toggleable[eid]) return { ok: false, reason: 'NOT_TOGGLEABLE' };
  const lit = isLit(c, eid);
  const want = on ?? !lit;
  if (want === lit) return { ok: true };
  if (want && !((L.fuel[eid] as number) > 0)) return { ok: false, reason: 'NO_CHARGE' };
  if (tick - (L.switchedAt[eid] as number) < (L.cooldownTicks[eid] as number)) {
    return { ok: false, reason: 'TOO_SOON' };
  }
  L.on[eid] = want;
  L.switchedAt[eid] = tick;
  return { ok: true, changed: true };
}

/**
 * Burn `dt` seconds of a lit light's fuel. Returns true when it ran out this call (it is then
 * switched off: an empty flashlight stays off until refilled and switched on again).
 */
export function drainLight(c: Components, eid: number, dt: number): boolean {
  const L = c.LightSource;
  if (!isLit(c, eid)) return false;
  const fuel = L.fuel[eid] as number;
  if (!Number.isFinite(fuel)) return false;
  const next = Math.max(0, fuel - (L.drainPerSecond[eid] as number) * dt);
  L.fuel[eid] = next;
  if (next > 0) return false;
  L.on[eid] = false;
  return true;
}

/**
 * Unit vector a light points along: the way the body that holds it faces (ADR 0092), and as far up
 * or down as its holder looks (level without a look).
 */
function aimOf(c: Components, eid: number): { x: number; y: number; z: number } {
  const yaw = c.Transform.yaw[eid] ?? 0;
  const pitch = c.Look.pitch[eid] ?? 0;
  const cp = Math.cos(pitch);
  return { x: -Math.sin(yaw) * cp, y: Math.sin(pitch), z: -Math.cos(yaw) * cp };
}

/**
 * How much light one lit source casts at (px, py, pz): `intensity × (1 − d²/r²)²` (full at the
 * source, smoothly nothing at its radius), times the beam factor for a cone (1 inside, fading
 * over the outer `softness` of the half-angle, 0 outside). A beam does not light its own source.
 */
export function lightFrom(
  c: Components,
  eid: number,
  px: number,
  py: number,
  pz: number,
  softness: number,
): number {
  const L = c.LightSource;
  const T = c.Transform;
  if (T.x[eid] === undefined || !isLit(c, eid)) return 0;
  const dx = px - (T.x[eid] as number);
  const dy = py - ((T.y[eid] as number) + (L.height[eid] as number));
  const dz = pz - (T.z[eid] as number);
  const r = L.radius[eid] as number;
  const d2 = dx * dx + dy * dy + dz * dz;
  if (!(d2 < r * r)) return 0;
  const k = 1 - d2 / (r * r);
  let level = (L.intensity[eid] as number) * k * k;
  const cone = L.cone[eid] as number;
  if (cone < FULL_TURN - 1e-9) {
    const d = Math.sqrt(d2);
    if (d < 1e-6) return 0;
    const aim = aimOf(c, eid);
    const cosA = (aim.x * dx + aim.y * dy + aim.z * dz) / d;
    const half = cone / 2;
    const outer = Math.cos(half);
    const inner = Math.cos(half * (1 - Math.min(1, Math.max(0, softness))));
    if (cosA <= outer) return 0;
    if (cosA < inner) level *= (cosA - outer) / (inner - outer);
  }
  return level;
}

/**
 * Whether nothing solid stands between two points (#44): a light query given one leaves out every
 * source whose light the static world (trunks, rocks, ground) blocks from the point.
 */
export type LightLineCheck = (
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
) => boolean;

export interface LightDeps {
  readonly world: World;
  readonly c: Components;
  readonly events: EventBus;
  readonly tick: () => number;
  readonly phase: () => Phase;
  readonly lights: ReadonlyMap<string, LightDef>;
  readonly config: LightConfig;
  /** Fixed ticks per second (turns the switch cooldown into ticks). */
  readonly ticksPerSecond: number;
}

/** The authority's lights (#32): attaching, switching, refilling and the light queries. */
export interface LightActions {
  /** Give `eid` a light of kind `sourceId` (a `light` content id). Throws for an unknown id. */
  attach(eid: number, sourceId: string): void;
  /** The entity's light, or undefined if it has none. */
  get(eid: number): LightView | undefined;
  /** The entity's light as clients draw it (snapshot), or undefined if it has none. */
  state(eid: number): LightState | undefined;
  /** Switch the entity's light on, off, or (no `on`) the other way; emits `LIGHT_CHANGED`. */
  toggle(eid: number, on?: boolean): IntentOutcome;
  /**
   * The light level at a point, 0–1: the sky's light for the phase plus every lit source near it
   * (`lightFrom`), capped at 1. `exclude` leaves one entity's light out. With `clear`, a source
   * counts only if nothing solid stands between it and the point (#44: shadows).
   */
  levelAt(
    position: { x: number; y: number; z: number },
    exclude?: number,
    clear?: LightLineCheck,
  ): number;
  /**
   * The light at a point from lit sources only (fires, lanterns, flashlights), without the sky's,
   * capped at 1 (#44: creatures that answer light answer these, never daylight).
   */
  sourceLevelAt(
    position: { x: number; y: number; z: number },
    exclude?: number,
    clear?: LightLineCheck,
    only?: LightShape,
  ): number;
  /**
   * The brightest beam (a light narrower than all round: a flashlight) lighting a point, where it
   * comes from and which way it points, or null (#486).
   */
  beamAt(position: { x: number; y: number; z: number }, exclude?: number): LightBeam | null;
  /**
   * Whether an entity stands in light: the level at its chest reaches `litThreshold`. Its own
   * beam does not count (it lights what it points at), but its own torch or lantern does.
   */
  isInLight(eid: number): boolean;
  /** The `LIGHT_CHARGE` resource: the fuel of the entity's light (batteries refill it). */
  readonly chargePool: ResourcePool;
  /** The entity's light as a `LIGHT_CHANGED` with reason `SYNC`, not emitted. */
  sync(eid: number): SimEvent | undefined;
  readonly intents: IntentHandlers;
}

/** Which lights a level counts (#486): all of them, only all-round ones, or only beams. */
export type LightShape = 'ALL_ROUND' | 'BEAM';

/** A beam lighting a point: its source, where it stands, which way it points, and how bright. */
export interface LightBeam {
  readonly eid: number;
  readonly x: number;
  readonly z: number;
  readonly aimX: number;
  readonly aimZ: number;
  readonly level: number;
}

export function createLightActions(deps: LightDeps): LightActions {
  const { world, c, events, config } = deps;
  const L = c.LightSource;

  const get = (eid: number): LightView | undefined => {
    if (!hasLight(c, eid)) return undefined;
    return {
      sourceId: L.sourceId[eid] as string,
      on: isLit(c, eid),
      radius: L.radius[eid] as number,
      intensity: L.intensity[eid] as number,
      cone: L.cone[eid] as number,
      height: L.height[eid] as number,
      toggleable: L.toggleable[eid] as boolean,
      charge: L.fuel[eid] as number,
      chargeMax: L.fuelMax[eid] as number,
      drainPerSecond: L.drainPerSecond[eid] as number,
      low: isLow(c, eid),
    };
  };

  type Point = { x: number; y: number; z: number };
  const beam = (eid: number) => (L.cone[eid] as number) < FULL_TURN - 1e-9;
  const sum = (
    p: Point,
    from: number,
    exclude?: number,
    clear?: LightLineCheck,
    only?: LightShape,
  ): number => {
    let level = from;
    for (const eid of query(world, [L])) {
      if (eid === exclude || level >= 1) continue;
      if (only && beam(eid) !== (only === 'BEAM')) continue;
      const add = lightFrom(c, eid, p.x, p.y, p.z, config.coneSoftness);
      // Only a source that lights the point costs a ray, and only when the caller asks.
      if (
        add > 0 &&
        clear &&
        !clear(
          c.Transform.x[eid] as number,
          (c.Transform.y[eid] as number) + (L.height[eid] as number),
          c.Transform.z[eid] as number,
          p.x,
          p.y,
          p.z,
        )
      ) {
        continue;
      }
      level += add;
    }
    return Math.min(1, level);
  };
  const levelAt = (p: Point, exclude?: number, clear?: LightLineCheck): number =>
    sum(p, config.ambient[deps.phase()] ?? 0, exclude, clear);
  const sourceLevelAt = (
    p: Point,
    exclude?: number,
    clear?: LightLineCheck,
    only?: LightShape,
  ): number => sum(p, 0, exclude, clear, only);
  const beamAt = (p: Point, exclude?: number): LightBeam | null => {
    let best: LightBeam | null = null;
    for (const eid of query(world, [L])) {
      if (eid === exclude || !beam(eid)) continue;
      const level = lightFrom(c, eid, p.x, p.y, p.z, config.coneSoftness);
      if (level <= 0 || (best && level <= best.level)) continue;
      const aim = aimOf(c, eid);
      const flat = Math.hypot(aim.x, aim.z) || 1;
      best = {
        eid,
        x: c.Transform.x[eid] as number,
        z: c.Transform.z[eid] as number,
        aimX: aim.x / flat,
        aimZ: aim.z / flat,
        level,
      };
    }
    return best;
  };

  const toggle = (eid: number, on?: boolean): IntentOutcome => {
    const result = switchLight(c, eid, on, deps.tick());
    if (!result.ok) return result;
    if (result.changed) events.emit(lightChangedEvent(c, eid, 'TOGGLED', deps.tick()));
    return { ok: true };
  };

  const chargePool: ResourcePool = {
    has: (eid) => hasLight(c, eid) && Number.isFinite(L.fuelMax[eid] as number),
    current: (eid) => L.fuel[eid] ?? 0,
    max: (eid) => L.fuelMax[eid] ?? 0,
    set: (eid, value) => {
      L.fuel[eid] = value;
      events.emit(lightChangedEvent(c, eid, 'REFILLED', deps.tick()));
    },
  };

  return {
    attach(eid, sourceId) {
      const def = deps.lights.get(sourceId);
      if (!def) throw new Error(`Unknown light "${sourceId}"`);
      attachLight(
        world,
        c,
        eid,
        def,
        Math.round(config.switchCooldownSeconds * deps.ticksPerSecond),
        // Full daylight: the sky alone lights everything (#397).
        (config.ambient[deps.phase()] ?? 0) >= 1,
      );
    },
    get,
    state(eid) {
      if (!hasLight(c, eid)) return undefined;
      return {
        sourceId: L.sourceId[eid] as string,
        on: isLit(c, eid),
        radius: L.radius[eid] as number,
        intensity: L.intensity[eid] as number,
        cone: L.cone[eid] as number,
        ...(isLow(c, eid) ? { low: true as const } : {}),
      };
    },
    toggle,
    levelAt,
    sourceLevelAt,
    beamAt,
    isInLight(eid) {
      const T = c.Transform;
      if (T.x[eid] === undefined) return false;
      const ownBeam = hasComponent(world, eid, L) && (L.cone[eid] as number) < FULL_TURN - 1e-9;
      const point = {
        x: T.x[eid] as number,
        y: (T.y[eid] as number) + config.sampleHeight,
        z: T.z[eid] as number,
      };
      return levelAt(point, ownBeam ? eid : undefined) >= config.litThreshold;
    },
    chargePool,
    sync: (eid) => (hasLight(c, eid) ? lightChangedEvent(c, eid, 'SYNC', deps.tick()) : undefined),
    intents: {
      TOGGLE_FLASHLIGHT: (eid, intent) => {
        const on: unknown = intent.on;
        if (on !== undefined && typeof on !== 'boolean') {
          return { ok: false, reason: 'INVALID_INTENT' };
        }
        return toggle(eid, on);
      },
    },
  };
}
