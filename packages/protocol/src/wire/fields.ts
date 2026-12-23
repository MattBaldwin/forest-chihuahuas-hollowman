/**
 * What a snapshot entity looks like on the wire (ADR 0027): its kind, which components it has
 * (`shape`), and every numeric value quantized to an integer. Identity and looks (player id,
 * name, appearance, visible equipment) are not here: they travel in the `ROSTER` message.
 *
 * Quantization happens only on the wire: the sim keeps full precision, and every authoritative
 * decision is made on it. The steps below are far finer than anything drawn, and fine enough that
 * reconciling the local player against a quantized state moves it by at most a millimetre or two.
 *
 * Extending: give a new component the next free `SHAPE` bit and append its fields to `FIELDS`.
 * Never reorder, reuse or rescale an existing entry without bumping `PROTOCOL_VERSION`.
 */
import { DEFAULT_APPEARANCE } from '../appearance';
import { COMBAT_ACTIONS, COMBAT_PHASES, type CombatState } from '../combat';
import { SERVER_TICK_HZ } from '../constants';
import type { WorldItemState } from '../inventory';
import {
  ENTITY_KINDS,
  MOVEMENT_MODES,
  type EntityKind,
  type EntityState,
  type PlayerState,
  type TransformState,
  type VelocityState,
  type WorldSnapshot,
} from '../snapshot';

/** Which components an entity has. */
export const SHAPE = {
  TRANSFORM: 1 << 0,
  VELOCITY: 1 << 1,
  PLAYER: 1 << 2,
  /** `player.stamina` is set (it is optional in `PlayerState`). */
  STAMINA: 1 << 3,
  ITEM: 1 << 4,
  /** `combat` is set (health and what the combatant is doing; #39, ADR 0031). */
  COMBAT: 1 << 5,
  /** `player.lookYaw` is set (#231, ADR 0052). */
  LOOK: 1 << 6,
} as const;

/**
 * Field groups that rarely change while the rest of the entity does (health, combat action). In a
 * changed entity, one bit says whether any of the group's fields differ from their prediction;
 * only then are they written. A moving player pays 1 bit for them, not one per field (ADR 0031).
 */
export const GATED_SHAPES = SHAPE.COMBAT;

/** Quantization steps per unit (agent's choice, recorded in ADR 0027). */
export const QUANTA = {
  /** Position: 1/512 m (about 2 mm). */
  POSITION: 512,
  /** Yaw: 1/4096 of a turn (about 0.09°). */
  YAW_STEPS: 4096,
  /** Look yaw, relative to the body: 1/1024 of a turn (0.35°; a beam eases anyway; #231). */
  LOOK_STEPS: 1024,
  /** Velocity: 1/64 m/s. */
  VELOCITY: 64,
  /** Pitch: 1/1024 rad (about 0.06°). */
  PITCH: 1024,
  /** Stamina: 1/16 point. */
  STAMINA: 16,
  /** Health and maximum health: 1/16 point. */
  HEALTH: 16,
} as const;

/** Floating-point noise between two runs of the same movement code (sim and predictor). */
const FLOAT_SLACK = 1e-5;

/**
 * How far a value a client receives can be from the authority's: half a step, plus a margin for
 * floating-point noise. Prediction uses it to tell "the wire rounded my right prediction" from
 * "my prediction was wrong" (ADR 0027).
 */
export const WIRE_ROUNDING = {
  position: 0.5 / QUANTA.POSITION + FLOAT_SLACK,
  velocity: 0.5 / QUANTA.VELOCITY + FLOAT_SLACK,
  yaw: Math.PI / QUANTA.YAW_STEPS + FLOAT_SLACK,
  pitch: 0.5 / QUANTA.PITCH + FLOAT_SLACK,
  stamina: 0.5 / QUANTA.STAMINA + FLOAT_SLACK,
} as const;

/** Index of each numeric field in `WireEntity.values`. */
export const F = {
  PX: 0,
  PY: 1,
  PZ: 2,
  YAW: 3,
  VX: 4,
  VY: 5,
  VZ: 6,
  PITCH: 7,
  STAMINA: 8,
  /** grounded (bit 0), connected (bit 1), movement mode index (bits 2+). */
  PLAYER_FLAGS: 9,
  ITEM_COUNT: 10,
  HEALTH: 11,
  HEALTH_MAX: 12,
  /** Combat phase index (bits 0–1), combat action index (bits 2+). */
  COMBAT_FLAGS: 13,
  /**
   * Look yaw relative to the body's yaw, in `LOOK_STEPS` per turn (#231): 0 while the camera is
   * behind the player, so it costs almost nothing until they look away from where they go.
   */
  LOOK_YAW: 14,
} as const;

export const FIELD_COUNT = 15;

/** The shape bit each field belongs to, in field order (the order fields are written). */
export const FIELD_SHAPE: readonly number[] = [
  SHAPE.TRANSFORM,
  SHAPE.TRANSFORM,
  SHAPE.TRANSFORM,
  SHAPE.TRANSFORM,
  SHAPE.VELOCITY,
  SHAPE.VELOCITY,
  SHAPE.VELOCITY,
  SHAPE.PLAYER,
  SHAPE.STAMINA,
  SHAPE.PLAYER,
  SHAPE.ITEM,
  SHAPE.COMBAT,
  SHAPE.COMBAT,
  SHAPE.COMBAT,
  SHAPE.LOOK,
];

/**
 * The order fields are written in: velocity before position, so a position is predicted from the
 * velocity the decoder has just read (see `predictPosition`).
 */
export const FIELD_ORDER: readonly number[] = [
  F.VX,
  F.VY,
  F.VZ,
  F.PX,
  F.PY,
  F.PZ,
  F.YAW,
  F.PITCH,
  F.STAMINA,
  F.PLAYER_FLAGS,
  F.ITEM_COUNT,
  F.HEALTH,
  F.HEALTH_MAX,
  F.COMBAT_FLAGS,
  F.LOOK_YAW,
];

/** Fields that are angles in `YAW_STEPS` per turn: deltas wrap around. */
export const ANGLE_FIELDS: ReadonlySet<number> = new Set([F.YAW, F.LOOK_YAW]);

/** Keep quantized values well inside what the prefix code and its deltas can carry. */
const LIMIT = 2 ** 29;

/** An entity as the wire carries it. Immutable once built: encoders and decoders share them. */
export interface WireEntity {
  /** Index into `ENTITY_KINDS`. */
  readonly kind: number;
  readonly shape: number;
  /** Quantized values, `FIELD_COUNT` long; fields outside `shape` are 0. */
  readonly values: Int32Array;
  /** `item.itemId` for `ITEM` entities, otherwise ''. */
  readonly itemId: string;
  /**
   * The tick these values were sampled at. Older than the snapshot's own tick when interest
   * management held the entity back (it is then shown as it was at `origin`).
   */
  readonly origin: number;
}

const TURN = Math.PI * 2;

function quant(value: number, scale: number): number {
  if (!Number.isFinite(value)) return 0;
  const q = Math.round(value * scale);
  return Math.max(-LIMIT, Math.min(LIMIT, q)) || 0; // `|| 0`: never -0
}

/** An angle in [0, steps): `YAW_STEPS` unless given. */
function quantAngle(radians: number, steps: number = QUANTA.YAW_STEPS): number {
  if (!Number.isFinite(radians)) return 0;
  const q = Math.round((radians / TURN) * steps) % steps;
  return (q < 0 ? q + steps : q) || 0;
}

/** Back to radians in (-PI, PI]. */
function dequantAngle(q: number, steps: number = QUANTA.YAW_STEPS): number {
  const signed = q > steps / 2 ? q - steps : q;
  return (signed / steps) * TURN;
}

const dequant = (q: number, scale: number) => (q === 0 ? 0 : q / scale);

const KIND_INDEX = new Map<EntityKind, number>(ENTITY_KINDS.map((k, i) => [k, i]));
const PROP_KIND = ENTITY_KINDS.indexOf('PROP');
const MODE_INDEX = new Map<string, number>(MOVEMENT_MODES.map((m, i) => [m, i]));
const ACTION_INDEX = new Map<string, number>(COMBAT_ACTIONS.map((a, i) => [a, i]));
const PHASE_INDEX = new Map<string, number>(COMBAT_PHASES.map((p, i) => [p, i]));

/**
 * Where every field of a world snapshot travels (ADR 0027): `wire`, encoded in binary snapshots
 * (`toWire` / `fromWire`), or `roster`, sent in ROSTER messages on change (`RosterTracker`).
 * `satisfies Record<keyof …>` makes these exhaustive: adding a field to a snapshot type does not
 * compile until it is listed here, and `wire.test.ts` checks that every listed field survives
 * the trip. A new `wire` field needs a shape bit and fields appended to the field table, and a
 * `PROTOCOL_VERSION` bump; a `roster` field needs only `RosterEntry`.
 *
 * A function, not a module-level constant, so production code never builds it: V8 shares hidden
 * classes between object literals with the same keys, and string values under `x`/`y`/`z` would
 * turn the shared `{x, y, z}` shape from unboxed doubles to tagged values, making every vector
 * write in the render loop allocate a heap number (caught by `frame-allocations.test.ts`).
 */
export const snapshotFields = () =>
  ({
    world: { tick: 'wire', timeMs: 'wire', phase: 'wire', entities: 'wire' },
    entity: {
      kind: 'wire',
      transform: 'wire',
      velocity: 'wire',
      player: 'wire',
      item: 'wire',
      combat: 'wire',
    },
    transform: { x: 'wire', y: 'wire', z: 'wire', yaw: 'wire' },
    velocity: { x: 'wire', y: 'wire', z: 'wire' },
    player: {
      playerId: 'roster',
      displayName: 'roster',
      appearance: 'roster',
      equipment: 'roster',
      light: 'roster',
      pitch: 'wire',
      lookYaw: 'wire',
      grounded: 'wire',
      movement: 'wire',
      connected: 'wire',
      stamina: 'wire',
    },
    item: { itemId: 'wire', count: 'wire' },
    combat: { health: 'wire', healthMax: 'wire', action: 'wire', phase: 'wire' },
  }) as const satisfies {
    world: Record<keyof WorldSnapshot, Carrier>;
    entity: Record<keyof EntityState, Carrier>;
    transform: Record<keyof TransformState, Carrier>;
    velocity: Record<keyof VelocityState, Carrier>;
    player: Record<keyof PlayerState, Carrier>;
    item: Record<keyof WorldItemState, Carrier>;
    combat: Record<keyof CombatState, Carrier>;
  };

/** How a snapshot field reaches clients (`snapshotFields`). */
export type Carrier = 'wire' | 'roster';

/** Quantize one snapshot entity (identity fields are left to the roster). */
export function toWire(state: EntityState, origin: number): WireEntity {
  const values = new Int32Array(FIELD_COUNT);
  let shape = 0;
  const t = state.transform;
  if (t) {
    shape |= SHAPE.TRANSFORM;
    values[F.PX] = quant(t.x, QUANTA.POSITION);
    values[F.PY] = quant(t.y, QUANTA.POSITION);
    values[F.PZ] = quant(t.z, QUANTA.POSITION);
    values[F.YAW] = quantAngle(t.yaw);
  }
  const v = state.velocity;
  if (v) {
    shape |= SHAPE.VELOCITY;
    values[F.VX] = quant(v.x, QUANTA.VELOCITY);
    values[F.VY] = quant(v.y, QUANTA.VELOCITY);
    values[F.VZ] = quant(v.z, QUANTA.VELOCITY);
  }
  const p = state.player;
  if (p) {
    shape |= SHAPE.PLAYER;
    values[F.PITCH] = quant(p.pitch, QUANTA.PITCH);
    values[F.PLAYER_FLAGS] =
      (p.grounded ? 1 : 0) | (p.connected ? 2 : 0) | ((MODE_INDEX.get(p.movement) ?? 0) << 2);
    if (p.stamina !== undefined) {
      shape |= SHAPE.STAMINA;
      values[F.STAMINA] = quant(p.stamina, QUANTA.STAMINA);
    }
    if (p.lookYaw !== undefined) {
      shape |= SHAPE.LOOK;
      // Relative to the body's yaw as the wire carries it, so the receiver adds back exactly
      // what it reads.
      const body = t ? dequantAngle(values[F.YAW] as number) : 0;
      values[F.LOOK_YAW] = quantAngle(p.lookYaw - body, QUANTA.LOOK_STEPS);
    }
  }
  let itemId = '';
  if (state.item) {
    shape |= SHAPE.ITEM;
    itemId = state.item.itemId;
    values[F.ITEM_COUNT] = quant(state.item.count, 1);
  }
  const k = state.combat;
  if (k) {
    shape |= SHAPE.COMBAT;
    values[F.HEALTH] = quant(k.health, QUANTA.HEALTH);
    values[F.HEALTH_MAX] = quant(k.healthMax, QUANTA.HEALTH);
    values[F.COMBAT_FLAGS] =
      (PHASE_INDEX.get(k.phase) ?? 0) | ((ACTION_INDEX.get(k.action) ?? 0) << 2);
  }
  return { kind: KIND_INDEX.get(state.kind) ?? PROP_KIND, shape, values, itemId, origin };
}

/** Identity and looks for a player entity, from the roster. */
export interface PlayerIdentity {
  playerId: string;
  displayName: string;
  appearance: NonNullable<EntityState['player']>['appearance'];
  equipment?: NonNullable<EntityState['player']>['equipment'];
  light?: NonNullable<EntityState['player']>['light'];
}

/**
 * Rebuild a snapshot entity from its wire form (plus the roster's identity for players). This is
 * exactly what a client sees: `fromWire(toWire(s))` is `s` with every number quantized.
 */
export function fromWire(w: WireEntity, identity: PlayerIdentity | undefined): EntityState {
  const q = w.values;
  const state: EntityState = { kind: ENTITY_KINDS[w.kind] ?? 'PROP' };
  if (w.shape & SHAPE.TRANSFORM) {
    state.transform = {
      x: dequant(q[F.PX] as number, QUANTA.POSITION),
      y: dequant(q[F.PY] as number, QUANTA.POSITION),
      z: dequant(q[F.PZ] as number, QUANTA.POSITION),
      yaw: dequantAngle(q[F.YAW] as number),
    };
  }
  if (w.shape & SHAPE.VELOCITY) {
    state.velocity = {
      x: dequant(q[F.VX] as number, QUANTA.VELOCITY),
      y: dequant(q[F.VY] as number, QUANTA.VELOCITY),
      z: dequant(q[F.VZ] as number, QUANTA.VELOCITY),
    };
  }
  if (w.shape & SHAPE.PLAYER) {
    const flags = q[F.PLAYER_FLAGS] as number;
    state.player = {
      playerId: identity?.playerId ?? '',
      displayName: identity?.displayName ?? '',
      pitch: dequant(q[F.PITCH] as number, QUANTA.PITCH),
      grounded: (flags & 1) !== 0,
      movement: MOVEMENT_MODES[flags >> 2] ?? 'IDLE',
      connected: (flags & 2) !== 0,
      appearance: identity?.appearance ?? DEFAULT_APPEARANCE,
    };
    if (w.shape & SHAPE.STAMINA) {
      state.player.stamina = dequant(q[F.STAMINA] as number, QUANTA.STAMINA);
    }
    if (w.shape & SHAPE.LOOK) {
      const body = w.shape & SHAPE.TRANSFORM ? dequantAngle(q[F.YAW] as number) : 0;
      const look = body + dequantAngle(q[F.LOOK_YAW] as number, QUANTA.LOOK_STEPS);
      state.player.lookYaw = Math.atan2(Math.sin(look), Math.cos(look));
    }
    if (identity?.equipment) state.player.equipment = identity.equipment;
    if (identity?.light) state.player.light = identity.light;
  }
  if (w.shape & SHAPE.ITEM) {
    state.item = { itemId: w.itemId, count: q[F.ITEM_COUNT] as number };
  }
  if (w.shape & SHAPE.COMBAT) {
    const flags = q[F.COMBAT_FLAGS] as number;
    state.combat = {
      health: dequant(q[F.HEALTH] as number, QUANTA.HEALTH),
      healthMax: dequant(q[F.HEALTH_MAX] as number, QUANTA.HEALTH),
      action: COMBAT_ACTIONS[flags >> 2] ?? 'NONE',
      phase: COMBAT_PHASES[flags & 3] ?? 'NONE',
    };
  }
  return state;
}

/** Same kind, components and values (origin aside). */
export function sameWire(a: WireEntity, b: WireEntity): boolean {
  if (a.kind !== b.kind || a.shape !== b.shape || a.itemId !== b.itemId) return false;
  for (let i = 0; i < FIELD_COUNT; i++) if (a.values[i] !== b.values[i]) return false;
  return true;
}

/**
 * An entity in a client's state, with the sample before it (`prev`, from an earlier message on
 * the same baseline chain) so the codec can extrapolate. Both ends build it the same way.
 */
export interface ChainEntity {
  /**
   * The tick this entity appeared at on this stream (its life). An entity id can be reused by a
   * new entity after a despawn: a different `born` tells the client it is not the same one.
   */
  born: number;
  readonly wire: WireEntity;
  readonly prev: WireEntity | null;
}

/** Fields that are discrete states, never extrapolated. */
const DISCRETE_FIELDS: ReadonlySet<number> = new Set([
  F.PLAYER_FLAGS,
  F.ITEM_COUNT,
  // Health moves in steps (hits), not along a slope; extrapolating one would cost bits.
  F.HEALTH,
  F.HEALTH_MAX,
  F.COMBAT_FLAGS,
]);

/**
 * What the decoder expects each field to be at `tick`, from the entity's state at the baseline:
 * every continuous field carried forward along its slope between its last two samples (so steady
 * turning, trotting and stamina drain cost almost nothing), and position integrated from the
 * velocity (the trapezoid of the baseline velocity and the predicted one, so steady acceleration
 * is exact too). Integer arithmetic with one correctly rounded division per value, so the encoder
 * and every decoder agree exactly. Fields outside the shape are 0.
 */
export function predictValues(c: ChainEntity, tick: number): Int32Array {
  const base = c.wire;
  const out = new Int32Array(FIELD_COUNT);
  const ticks = tick - base.origin;
  const p = c.prev;
  const span = p && p.shape === base.shape ? base.origin - p.origin : 0;
  for (let i = 0; i < FIELD_COUNT; i++) {
    if ((base.shape & (FIELD_SHAPE[i] as number)) === 0) continue;
    const b = base.values[i] as number;
    if (ticks <= 0 || span <= 0 || DISCRETE_FIELDS.has(i)) {
      out[i] = b;
      continue;
    }
    const slope = fieldDelta(i, b, (p as WireEntity).values[i] as number);
    out[i] = clampField(i, applyDelta(i, b, Math.round((slope * ticks) / span)));
  }
  predictPosition(c, tick, out, out);
  return out;
}

/**
 * Overwrite the position predictions in `out` by integrating velocity from the baseline to `tick`
 * (the trapezoid of the baseline velocity and `velocity`, the velocity at `tick`: exact for
 * steady acceleration). Decoders pass the velocity they have just read, so position costs bits
 * only where the motion was not what the velocity says.
 */
export function predictPosition(
  c: ChainEntity,
  tick: number,
  velocity: Int32Array,
  out: Int32Array,
): void {
  const base = c.wire;
  const ticks = tick - base.origin;
  if (ticks <= 0 || (base.shape & SHAPE.VELOCITY) === 0 || (base.shape & SHAPE.TRANSFORM) === 0) {
    return;
  }
  const den = 2 * QUANTA.VELOCITY * SERVER_TICK_HZ;
  for (let axis = 0; axis < 3; axis++) {
    const v0 = base.values[F.VX + axis] as number;
    const v1 = velocity[F.VX + axis] as number;
    // Δposition = mean velocity (steps / VELOCITY m/s) × ticks / HZ s × POSITION steps/m.
    const step = Math.round(((v0 + v1) * ticks * QUANTA.POSITION) / den);
    out[F.PX + axis] = clampField(F.PX + axis, (base.values[F.PX + axis] as number) + step);
  }
}

/** Steps per turn of an angle field. */
function angleSteps(i: number): number {
  return i === F.LOOK_YAW ? QUANTA.LOOK_STEPS : QUANTA.YAW_STEPS;
}

function clampField(i: number, v: number): number {
  return ANGLE_FIELDS.has(i) ? v : Math.max(-LIMIT, Math.min(LIMIT, v));
}

/** The signed difference `value − predicted`, wrapped for angles. */
export function fieldDelta(i: number, value: number, predicted: number): number {
  const d = value - predicted;
  if (!ANGLE_FIELDS.has(i)) return d;
  const steps = angleSteps(i);
  let w = d % steps;
  if (w > steps / 2) w -= steps;
  if (w <= -steps / 2) w += steps;
  return w;
}

/** Undo `fieldDelta`. */
export function applyDelta(i: number, predicted: number, delta: number): number {
  const v = predicted + delta;
  if (!ANGLE_FIELDS.has(i)) return v;
  const steps = angleSteps(i);
  const w = v % steps;
  return w < 0 ? w + steps : w;
}
