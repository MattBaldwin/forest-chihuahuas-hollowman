/**
 * The binary snapshot codec (ADR 0027).
 *
 * Each client has its own `SnapshotStream` on the authority. A message is a delta against the
 * newest snapshot that client acknowledged (its baseline), or a keyframe (against nothing) on
 * join, reconnect, or when the baseline is too old. The client's state after a message is a pure
 * function of its baseline and the message, so a lost or unacknowledged message never matters:
 * the next one is built against a state the client is known to have.
 *
 * Predictions (`predictValues`) extrapolate each entity from its last two samples on the chain,
 * so steady motion encodes as "unchanged".
 *
 * Layout (bit stream, see `bits.ts` for the prefix code `V`):
 *   version:8  keyframe:1  tick:V  [tick − baseTick:V]  timeMs − tick·TICK_MS:Vs  phase:V
 *   ack − baseAck:Vs
 *   removed count:V, then each id as a gap from the previous:V        (ids ascending)
 *   any changed:1 [live:1 for each gated group (`GATED_SHAPES`, low bit first): whether any
 *     changed entity sends it in this message; then the Exp-Golomb order for each field's deltas
 *     in this message, 4 bits each, for every field outside a gated group that is not live]
 *   for each baseline entity still present, in id order:
 *     0                 unchanged (every field equals its prediction)
 *     10                held back by interest management (keeps its baseline state and origin)
 *     110 fields…       changed: each field as value − prediction, zigzag-mapped, in Exp-Golomb
 *                       of that field's order (ITEM: itemChanged:1 [itemId:string]). A gated
 *                       group (`GATED_SHAPES`) that is live in this message is led by moved:1 at
 *                       its first field, and its fields follow only when moved is 1; a group
 *                       that is not live, or not moved, equals its prediction and costs nothing
 *     111 kind:V shape:V fields…   replaced: every field as an absolute value:Vs [itemId]
 *   added count:V, then each: id gap:V tick − born:V kind:V shape:V
 *     fields as absolute values:Vs [itemId]
 * (`Vs` is a signed value, zigzag-mapped, in the prefix code.) Fields are in `FIELD_ORDER`, only
 * those in the entity's shape.
 */
import { PHASES, PROTOCOL_VERSION, TICK_MS, type Phase } from '../constants';
import type { EntityId, WorldSnapshot } from '../snapshot';
import {
  BitReader,
  BitWriter,
  WireFormatError,
  WireVersionError,
  expGolombLength,
  unzigzag,
  zigzag,
} from './bits';
import {
  F,
  FIELD_COUNT,
  FIELD_ORDER,
  FIELD_SHAPE,
  GATED_SHAPES,
  QUANTA,
  SHAPE,
  applyDelta,
  fieldDelta,
  predictPosition,
  predictValues,
  toWire,
  type ChainEntity,
  type WireEntity,
} from './fields';
import {
  DEFAULT_INTEREST,
  compileInterest,
  updateEvery,
  type CompiledInterest,
  type InterestPolicy,
} from './interest';

/** The first byte of every snapshot: the protocol version, so a mismatch fails loudly. */
const WIRE_VERSION = PROTOCOL_VERSION & 0xff;

/** Decoders keep this many ticks of history (3.2 s) before the newest tick they decoded. */
export const DECODER_HISTORY_TICKS = 64;
/**
 * The authority uses a baseline at most this many ticks old; older means a keyframe. Equal to
 * the decoder's history: a message for tick t has a baseline ≥ t − 64, and the client's newest
 * decoded tick is below t, so it still holds that baseline. At a 2 s round trip acks are about
 * 40 ticks old, still well inside.
 */
export const MAX_BASELINE_AGE_TICKS = DECODER_HISTORY_TICKS;

/** One tick of the world in wire form, built once and shared by every client's stream. */
export interface WireFrame {
  tick: number;
  timeMs: number;
  phase: Phase;
  entities: ReadonlyMap<EntityId, WireEntity>;
  /** Entity ids, ascending. */
  ids: readonly EntityId[];
}

/** Quantize a world snapshot for sending (once per tick, whatever the number of clients). */
export function wireFrame(snapshot: WorldSnapshot): WireFrame {
  const entities = new Map<EntityId, WireEntity>();
  const ids = Object.keys(snapshot.entities)
    .map(Number)
    .sort((a, b) => a - b);
  for (const id of ids) {
    entities.set(
      id,
      toWire(snapshot.entities[id] as WorldSnapshot['entities'][number], snapshot.tick),
    );
  }
  return { tick: snapshot.tick, timeMs: snapshot.timeMs, phase: snapshot.phase, entities, ids };
}

/** A client's state after one message: what the decoder holds, and what the encoder models. */
export interface DecodedSnapshot {
  tick: number;
  timeMs: number;
  phase: Phase;
  ack: number;
  /** True when this message was a keyframe. */
  keyframe: boolean;
  /** Each entity with the sample before it (what the next delta is predicted from). */
  entities: ReadonlyMap<EntityId, ChainEntity>;
  ids: readonly EntityId[];
}

const EMPTY_BASE: DecodedSnapshot = {
  tick: 0,
  timeMs: 0,
  phase: 'DAY',
  ack: 0,
  keyframe: true,
  entities: new Map(),
  ids: [],
};

/** Exp-Golomb orders tried for each field's deltas in a message. */
const MAX_ORDER = 12;

/** Signed differences from the prediction (zigzag-mapped), in `FIELD_ORDER`, for `e`'s shape. */
function residuals(e: WireEntity, base: ChainEntity, tick: number): number[] {
  const predicted = predictValues(base, tick);
  predictPosition(base, tick, e.values, predicted);
  const out: number[] = [];
  for (const i of FIELD_ORDER) {
    if ((e.shape & (FIELD_SHAPE[i] as number)) === 0) continue;
    out.push(zigzag(fieldDelta(i, e.values[i] as number, predicted[i] as number)));
  }
  return out;
}

/**
 * The gated groups (`GATED_SHAPES`) of `shape` whose every field equals its prediction (zigzagged
 * residual 0), as a shape bit mask: they are sent as a single 0 bit.
 */
function quietGroups(shape: number, deltas: readonly number[]): number {
  let quiet = shape & GATED_SHAPES;
  let n = 0;
  for (const i of FIELD_ORDER) {
    const bit = FIELD_SHAPE[i] as number;
    if ((shape & bit) === 0) continue;
    if (deltas[n++] !== 0) quiet &= ~bit;
  }
  return quiet;
}

/** The gated groups, low bit first (the order their live bits are written in). */
const GATED_GROUPS: readonly number[] = Array.from({ length: 32 }, (_, n) => (1 << n) >>> 0).filter(
  (bit) => (GATED_SHAPES & bit) !== 0,
);

/** True when field `i` has an Exp-Golomb order in a message whose live gated groups are `live`. */
function hasOrder(i: number, live: number): boolean {
  const bit = FIELD_SHAPE[i] as number;
  return (bit & GATED_SHAPES) === 0 || (live & bit) !== 0;
}

/** Absolute values, in `FIELD_ORDER`, for `e`'s shape (keyframes, added or replaced entities). */
function writeAbsolute(w: BitWriter, e: WireEntity): void {
  for (const i of FIELD_ORDER) {
    if (e.shape & (FIELD_SHAPE[i] as number)) w.writeVarInt(e.values[i] as number);
  }
  if (e.shape & SHAPE.ITEM) w.writeString(e.itemId);
}

function readAbsolute(r: BitReader, kind: number, shape: number, tick: number): WireEntity {
  const values = new Int32Array(FIELD_COUNT);
  for (const i of FIELD_ORDER) if (shape & (FIELD_SHAPE[i] as number)) values[i] = r.readVarInt();
  const itemId = shape & SHAPE.ITEM ? r.readString() : '';
  return { kind, shape, values, itemId, origin: tick };
}

/** Read what `residuals` produced (one Exp-Golomb order per field) back into values. */
function readDeltas(
  r: BitReader,
  base: ChainEntity,
  tick: number,
  orders: readonly number[],
  live: number,
): Int32Array {
  const shape = base.wire.shape;
  const values = new Int32Array(FIELD_COUNT);
  const predicted = predictValues(base, tick);
  let positioned = false;
  let announced = 0;
  let quiet = 0;
  for (const i of FIELD_ORDER) {
    const bit = FIELD_SHAPE[i] as number;
    if ((shape & bit) === 0) continue;
    if (!positioned && i === F.PX) {
      // Velocity is read by now: predict position from it, as the encoder did.
      predictPosition(base, tick, values, predicted);
      positioned = true;
    }
    if (bit & GATED_SHAPES && (announced & bit) === 0) {
      announced |= bit;
      if (!(live & bit) || !r.readBool()) quiet |= bit;
    }
    const d = quiet & bit ? 0 : unzigzag(r.readExpGolomb(orders[i] as number));
    values[i] = applyDelta(i, predicted[i] as number, d);
  }
  return values;
}

/** True when every field of `e` equals its prediction (same kind, shape and item as `base`). */
function matchesPrediction(e: WireEntity, base: WireEntity, predicted: Int32Array): boolean {
  if (e.kind !== base.kind || e.shape !== base.shape || e.itemId !== base.itemId) return false;
  for (let i = 0; i < FIELD_COUNT; i++) {
    if ((e.shape & (FIELD_SHAPE[i] as number)) === 0) continue;
    if (fieldDelta(i, e.values[i] as number, predicted[i] as number) !== 0) return false;
  }
  return true;
}

/** For each field, the Exp-Golomb order that writes its values in this message in fewest bits. */
function bestOrders(
  changed: readonly { e: WireEntity; deltas: number[]; quiet: number }[],
): number[] {
  const costs: number[][] = Array.from({ length: FIELD_COUNT }, () =>
    new Array<number>(MAX_ORDER + 1).fill(0),
  );
  for (const { e, deltas, quiet } of changed) {
    let n = 0;
    for (const i of FIELD_ORDER) {
      const bit = FIELD_SHAPE[i] as number;
      if ((e.shape & bit) === 0) continue;
      const u = deltas[n++] as number;
      if (quiet & bit) continue; // not written
      const row = costs[i] as number[];
      for (let m = 0; m <= MAX_ORDER; m++) row[m] = (row[m] as number) + expGolombLength(u, m);
    }
  }
  return costs.map((row) => row.indexOf(Math.min(...row)));
}

type Op =
  | { code: 'SAME' }
  | { code: 'HELD' }
  | { code: 'CHANGED'; e: WireEntity; old: WireEntity; deltas: number[]; quiet: number }
  | { code: 'REPLACED'; e: WireEntity };

export interface SnapshotStreamOptions {
  /** The entity the client controls: interest management measures distance from it. */
  viewer?: EntityId;
  interest?: InterestPolicy;
}

/**
 * The authority's side of one client's snapshot stream. `encode` each tick, `ack` whenever the
 * client reports a tick it decoded (untrusted: an unknown tick is ignored).
 */
export class SnapshotStream {
  private readonly history = new Map<number, DecodedSnapshot>();
  private acked = -1;
  private lastTick = -1;
  /**
   * The tick each id of the last encoded frame appeared at. The sim reuses the ids of despawned
   * entities, so an id that appeared after the baseline is a different entity from the
   * baseline's, even with the same kind: it is sent as removed and added, never as a delta or
   * held back. This needs every frame encoded (the room encodes every tick).
   */
  private born = new Map<EntityId, number>();
  private viewer: EntityId | undefined;
  private readonly interest: CompiledInterest;

  constructor(options: SnapshotStreamOptions = {}) {
    this.viewer = options.viewer;
    this.interest = compileInterest(options.interest ?? DEFAULT_INTEREST, QUANTA.POSITION);
  }

  /** The client decoded `tick`. Moves the baseline forward; anything else is ignored. */
  ack(tick: unknown): void {
    if (typeof tick !== 'number' || tick <= this.acked || !this.history.has(tick)) return;
    this.acked = tick;
    for (const t of this.history.keys()) if (t < tick) this.history.delete(t);
  }

  /** The baseline the next message would use, or null for a keyframe (tests and metrics). */
  get baselineTick(): number | null {
    return this.baseline()?.tick ?? null;
  }

  /** Forget everything the client has: the next message is a keyframe. */
  reset(viewer?: EntityId): void {
    this.history.clear();
    this.acked = -1;
    this.lastTick = -1;
    this.born = new Map();
    if (viewer !== undefined) this.viewer = viewer;
  }

  /**
   * The message for `frame`, with the client's input `ack`. Null if `frame` is not newer than the
   * last one encoded (a client never applies a tick twice).
   */
  encode(frame: WireFrame, ack: number): Uint8Array | null {
    if (frame.tick <= this.lastTick) return null;
    this.lastTick = frame.tick;
    const base = this.baseline(frame.tick);
    const keyframe = base === null;
    const b = base ?? EMPTY_BASE;
    const w = new BitWriter(512);
    w.writeBits(WIRE_VERSION, 8);
    w.writeBool(keyframe);
    w.writeVarUint(frame.tick);
    if (!keyframe) w.writeVarUint(frame.tick - b.tick);
    w.writeVarInt(frame.timeMs - frame.tick * TICK_MS);
    w.writeVarUint(Math.max(0, PHASES.indexOf(frame.phase)));
    w.writeVarInt(ack - b.ack);

    const born = new Map<EntityId, number>();
    for (const id of frame.ids) born.set(id, this.born.get(id) ?? frame.tick);
    this.born = born;
    /** In the frame, but a new entity since the baseline (its id was reused). */
    const reborn = (id: EntityId) => (born.get(id) as number) > b.tick;

    const removed = b.ids.filter((id) => !frame.entities.has(id) || reborn(id));
    w.writeVarUint(removed.length);
    let prev = 0;
    for (const id of removed) {
      w.writeVarUint(id - prev);
      prev = id;
    }

    const next = new Map<EntityId, ChainEntity>();
    const viewerPos = this.viewerPosition(frame);
    const ops: Op[] = [];
    const changed: { e: WireEntity; deltas: number[]; quiet: number }[] = [];
    for (const id of b.ids) {
      const e = frame.entities.get(id);
      if (!e || reborn(id)) continue;
      const old = b.entities.get(id) as ChainEntity;
      if (this.holdBack(id, e, old.wire, frame.tick, viewerPos)) {
        ops.push({ code: 'HELD' });
        next.set(id, old);
        continue;
      }
      next.set(id, { wire: e, prev: old.wire, born: old.born });
      if (e.kind !== old.wire.kind || e.shape !== old.wire.shape) {
        ops.push({ code: 'REPLACED', e });
      } else if (matchesPrediction(e, old.wire, predictValues(old, frame.tick))) {
        ops.push({ code: 'SAME' });
      } else {
        const deltas = residuals(e, old, frame.tick);
        const op = {
          code: 'CHANGED',
          e,
          old: old.wire,
          deltas,
          quiet: quietGroups(e.shape, deltas),
        } as const;
        ops.push(op);
        changed.push(op);
      }
    }
    const orders = bestOrders(changed);
    // A gated group is live when some changed entity sends it; otherwise neither its orders nor
    // its entities' moved bits are written.
    let live = 0;
    for (const { e, quiet } of changed) live |= e.shape & GATED_SHAPES & ~quiet;
    w.writeBool(changed.length > 0);
    if (changed.length > 0) {
      for (const g of GATED_GROUPS) w.writeBool((live & g) !== 0);
      for (let i = 0; i < FIELD_COUNT; i++) {
        if (hasOrder(i, live)) w.writeBits(orders[i] as number, 4);
      }
    }
    for (const op of ops) {
      if (op.code === 'SAME') {
        w.writeBits(0, 1);
      } else if (op.code === 'HELD') {
        w.writeBits(0b10, 2);
      } else if (op.code === 'REPLACED') {
        w.writeBits(0b111, 3);
        w.writeVarUint(op.e.kind);
        w.writeVarUint(op.e.shape);
        writeAbsolute(w, op.e);
      } else {
        w.writeBits(0b110, 3);
        let n = 0;
        let announced = 0;
        for (const i of FIELD_ORDER) {
          const bit = FIELD_SHAPE[i] as number;
          if ((op.e.shape & bit) === 0) continue;
          const u = op.deltas[n++] as number;
          if (bit & GATED_SHAPES && (announced & bit) === 0) {
            announced |= bit;
            if (live & bit) w.writeBool((op.quiet & bit) === 0);
          }
          if ((op.quiet & bit) === 0) w.writeExpGolomb(u, orders[i] as number);
        }
        if (op.e.shape & SHAPE.ITEM) {
          const itemChanged = op.e.itemId !== op.old.itemId;
          w.writeBool(itemChanged);
          if (itemChanged) w.writeString(op.e.itemId);
        }
      }
    }

    const added = frame.ids.filter((id) => !b.entities.has(id) || reborn(id));
    w.writeVarUint(added.length);
    prev = 0;
    for (const id of added) {
      const e = frame.entities.get(id) as WireEntity;
      const bornAt = born.get(id) as number;
      next.set(id, { wire: e, prev: null, born: bornAt });
      w.writeVarUint(id - prev);
      prev = id;
      w.writeVarUint(frame.tick - bornAt);
      w.writeVarUint(e.kind);
      w.writeVarUint(e.shape);
      writeAbsolute(w, e);
    }

    this.history.set(frame.tick, {
      tick: frame.tick,
      timeMs: frame.timeMs,
      phase: frame.phase,
      ack,
      keyframe,
      entities: next,
      ids: frame.ids,
    });
    for (const t of this.history.keys()) {
      if (t < frame.tick - MAX_BASELINE_AGE_TICKS) this.history.delete(t);
    }
    return w.finish();
  }

  private baseline(tick = this.lastTick): DecodedSnapshot | null {
    if (this.acked < 0 || tick - this.acked > MAX_BASELINE_AGE_TICKS) return null;
    return this.history.get(this.acked) ?? null;
  }

  private viewerPosition(frame: WireFrame): Int32Array | null {
    const v = this.viewer === undefined ? undefined : frame.entities.get(this.viewer);
    return v && v.shape & SHAPE.TRANSFORM ? v.values : null;
  }

  /** Interest management: whether to leave `e` at its baseline state in this message. */
  private holdBack(
    id: EntityId,
    e: WireEntity,
    old: WireEntity,
    tick: number,
    viewer: Int32Array | null,
  ): boolean {
    if (!this.interest.kinds.has(e.kind) || viewer === null) return false;
    // Only an entity that is otherwise unchanged in kind and components can be held back.
    if (e.kind !== old.kind || e.shape !== old.shape || (e.shape & SHAPE.TRANSFORM) === 0) {
      return false;
    }
    const dx = (e.values[F.PX] as number) - (viewer[F.PX] as number);
    const dz = (e.values[F.PZ] as number) - (viewer[F.PZ] as number);
    const every = updateEvery(this.interest, dx * dx + dz * dz);
    // Entities take turns (by id), so held-back updates spread evenly over the ticks.
    return every > 1 && (tick + id) % every !== 0;
  }
}

/**
 * The client's side: turns each message back into the state the authority modelled for it.
 * `decode` returns null for a message it cannot use (older than one already decoded, or a delta
 * against a baseline it no longer has); such a message is simply not acknowledged.
 */
export class SnapshotDecoder {
  private readonly history = new Map<number, DecodedSnapshot>();
  private lastTick = -1;

  /** The newest tick decoded (−1 before the first). */
  get tick(): number {
    return this.lastTick;
  }

  reset(): void {
    this.history.clear();
    this.lastTick = -1;
  }

  decode(bytes: Uint8Array): DecodedSnapshot | null {
    const r = new BitReader(bytes);
    const version = r.readBits(8);
    if (version !== WIRE_VERSION) {
      throw new WireVersionError(`Snapshot version ${version}, expected ${WIRE_VERSION}`);
    }
    const keyframe = r.readBool();
    const tick = r.readVarUint();
    if (tick <= this.lastTick) return null;
    let b = EMPTY_BASE;
    if (!keyframe) {
      const baseTick = tick - r.readVarUint();
      const found = this.history.get(baseTick);
      if (!found) return null;
      b = found;
    }
    const timeMs = tick * TICK_MS + r.readVarInt();
    const phase = PHASES[r.readVarUint()];
    if (!phase) throw new WireFormatError('Unknown phase');
    const ack = b.ack + r.readVarInt();

    const removed = new Set<EntityId>();
    const removedCount = r.readVarUint();
    let prev = 0;
    for (let i = 0; i < removedCount; i++) {
      prev += r.readVarUint();
      removed.add(prev);
    }

    const orders: number[] = [];
    const hasOrders = r.readBool();
    let live = 0;
    if (hasOrders) for (const g of GATED_GROUPS) if (r.readBool()) live |= g;
    for (let i = 0; i < FIELD_COUNT; i++) {
      orders.push(hasOrders && hasOrder(i, live) ? r.readBits(4) : 0);
    }
    const next = new Map<EntityId, ChainEntity>();
    for (const id of b.ids) {
      if (removed.has(id)) continue;
      const old = b.entities.get(id) as ChainEntity;
      const o = old.wire;
      if (r.readBits(1) === 0) {
        const values = predictValues(old, tick);
        next.set(id, { wire: { ...o, values, origin: tick }, prev: o, born: old.born });
        continue;
      }
      if (r.readBits(1) === 0) {
        next.set(id, old); // held back: baseline state and origin
        continue;
      }
      let wire: WireEntity;
      if (r.readBool()) {
        wire = readAbsolute(r, r.readVarUint(), r.readVarUint(), tick);
      } else {
        const values = readDeltas(r, old, tick, orders, live);
        let itemId = o.itemId;
        if (o.shape & SHAPE.ITEM && r.readBool()) itemId = r.readString();
        wire = { kind: o.kind, shape: o.shape, values, itemId, origin: tick };
      }
      next.set(id, { wire, prev: o, born: old.born });
    }

    const addedCount = r.readVarUint();
    prev = 0;
    for (let i = 0; i < addedCount; i++) {
      prev += r.readVarUint();
      const bornAt = tick - r.readVarUint();
      const kind = r.readVarUint();
      next.set(prev, {
        wire: readAbsolute(r, kind, r.readVarUint(), tick),
        prev: null,
        born: bornAt,
      });
    }

    const ids = [...next.keys()].sort((x, y) => x - y);
    const decoded: DecodedSnapshot = { tick, timeMs, phase, ack, keyframe, entities: next, ids };
    this.lastTick = tick;
    this.history.set(tick, decoded);
    // Baselines only move forward, so nothing older than this one is needed again.
    const keepFrom = Math.max(keyframe ? -Infinity : b.tick, tick - DECODER_HISTORY_TICKS);
    for (const t of this.history.keys()) if (t < keepFrom) this.history.delete(t);
    return decoded;
  }
}
