import { describe, expect, it } from 'vitest';
import {
  BitReader,
  BitWriter,
  COMBAT_ACTIONS,
  COMBAT_PHASES,
  DEFAULT_APPEARANCE,
  DEFAULT_INTEREST,
  ENTITY_KINDS,
  MAX_BASELINE_AGE_TICKS,
  MOVEMENT_MODES,
  NEAR_RADIUS_M,
  NO_INTEREST,
  PHASES,
  QUANTA,
  RosterTracker,
  RosterView,
  snapshotFields,
  SnapshotAssembler,
  SnapshotDecoder,
  SnapshotStream,
  TICK_MS,
  VIEW_RADIUS_M,
  MOTION_BYTES,
  WireFormatError,
  WireVersionError,
  decodeMotion,
  encodeMotion,
  expGolombLength,
  fromWire,
  sameWire,
  toWire,
  wireFrame,
  zigzag,
  unzigzag,
  type CombatState,
  type DecodedSnapshot,
  type EntityKind,
  type EntityState,
  type InterestPolicy,
  type PlayerIdentity,
  type PlayerState,
  type TransformState,
  type VelocityState,
  type WireFrame,
  type WorldItemState,
  type WorldSnapshot,
} from '../src';

/** Small seeded RNG for the property tests (mulberry32). */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('bit IO', () => {
  it('round-trips every code', () => {
    const random = rng(1);
    const values: number[] = [0, 1, 2, 15, 16, 255, 256, 4095, 4096, 65535, 65536, 2 ** 32 - 1];
    for (let i = 0; i < 500; i++) values.push(Math.floor(random() ** 4 * 2 ** 32));
    const w = new BitWriter(1);
    for (const v of values) {
      w.writeVarUint(v);
      w.writeVarInt(unzigzag(v));
      w.writeExpGolomb(v, v % 13);
      w.writeBits(v, 32);
      w.writeBool(v % 2 === 1);
    }
    w.writeString('item.crossbow-rusty');
    w.writeBits(2 ** 40 + 5, 41);
    const r = new BitReader(w.finish());
    for (const v of values) {
      expect(r.readVarUint()).toBe(v);
      expect(r.readVarInt()).toBe(unzigzag(v));
      expect(r.readExpGolomb(v % 13)).toBe(v);
      expect(r.readBits(32)).toBe(v);
      expect(r.readBool()).toBe(v % 2 === 1);
    }
    expect(r.readString()).toBe('item.crossbow-rusty');
    expect(r.readBits(41)).toBe(2 ** 40 + 5);
  });

  it('sizes small values in few bits', () => {
    const size = (write: (w: BitWriter) => void) => {
      const w = new BitWriter();
      write(w);
      return w.finish().length;
    };
    expect(size((w) => w.writeVarUint(0))).toBe(1);
    expect(expGolombLength(0, 0)).toBe(1);
    expect(expGolombLength(2, 0)).toBe(3);
    expect(expGolombLength(20, 4)).toBe(7);
    for (const n of [-3, -1, 0, 1, 7]) expect(unzigzag(zigzag(n))).toBe(n);
  });

  it('fails loudly on a truncated message or an out-of-range value', () => {
    const w = new BitWriter();
    w.writeVarUint(70000);
    const bytes = w.finish();
    expect(() => new BitReader(bytes.subarray(0, 1)).readVarUint()).toThrow(WireFormatError);
    expect(() => new BitWriter().writeVarUint(-1)).toThrow(RangeError);
    expect(() => new BitWriter().writeVarUint(1.5)).toThrow(RangeError);
  });
});

const ME: PlayerIdentity = {
  playerId: 'p1',
  displayName: 'Ana',
  appearance: DEFAULT_APPEARANCE,
  equipment: { HEAD: 'item.hood' },
};

function player(x: number, extra: Partial<NonNullable<EntityState['player']>> = {}): EntityState {
  return {
    kind: 'PLAYER',
    transform: { x, y: 1.234567, z: -x, yaw: 3.1 },
    velocity: { x: 1.01, y: -0.004, z: 0 },
    player: {
      playerId: ME.playerId,
      displayName: ME.displayName,
      appearance: ME.appearance,
      equipment: { HEAD: 'item.hood' },
      pitch: -0.3,
      grounded: true,
      movement: 'SPRINT',
      connected: true,
      stamina: 42.37,
      ...extra,
    },
  };
}

describe('quantization', () => {
  it('stays within half a step of the sim value, and identity comes from the roster', () => {
    const s = player(12.3456789);
    const back = fromWire(toWire(s, 1), ME);
    const t = back.transform!;
    expect(Math.abs(t.x - 12.3456789)).toBeLessThanOrEqual(0.5 / QUANTA.POSITION);
    expect(Math.abs(t.y - 1.234567)).toBeLessThanOrEqual(0.5 / QUANTA.POSITION);
    expect(Math.abs(t.yaw - 3.1)).toBeLessThanOrEqual(Math.PI / QUANTA.YAW_STEPS);
    expect(Math.abs(back.velocity!.x - 1.01)).toBeLessThanOrEqual(0.5 / QUANTA.VELOCITY);
    expect(Math.abs(back.player!.pitch + 0.3)).toBeLessThanOrEqual(0.5 / QUANTA.PITCH);
    expect(Math.abs(back.player!.stamina! - 42.37)).toBeLessThanOrEqual(0.5 / QUANTA.STAMINA);
    expect(back.player).toMatchObject({
      playerId: 'p1',
      displayName: 'Ana',
      appearance: DEFAULT_APPEARANCE,
      equipment: { HEAD: 'item.hood' },
      grounded: true,
      movement: 'SPRINT',
      connected: true,
    });
    // Quantizing twice changes nothing.
    expect(fromWire(toWire(back, 1), ME)).toEqual(back);
  });

  it('carries every snapshot field, on the wire or in the roster (snapshotFields)', () => {
    // Every field set: `Required` makes a new optional field fail to compile here too.
    const player = {
      playerId: 'p1',
      displayName: 'Ana',
      appearance: DEFAULT_APPEARANCE,
      equipment: { MAIN_HAND: 'item.torch' },
      pitch: 0.25,
      grounded: true,
      movement: 'SPRINT',
      connected: true,
      stamina: 42.5,
      light: { sourceId: 'light.flashlight', on: true, radius: 18, intensity: 1, cone: 0.7 },
      downed: { bleedOutEndsTick: 640, alone: false },
    } satisfies Required<PlayerState>;
    const full = {
      kind: 'PLAYER',
      transform: { x: 1.5, y: 2, z: -3, yaw: 0.5 } satisfies Required<TransformState>,
      velocity: { x: 1, y: -2, z: 0.5 } satisfies Required<VelocityState>,
      player,
      item: { itemId: 'item.torch', count: 3, rotsAtTick: 6000 } satisfies Required<WorldItemState>,
      combat: {
        health: 37.5,
        healthMax: 100,
        body: { radius: 0.5, height: 2.6 },
        action: 'HEAVY_ATTACK',
        phase: 'ACTIVE',
      } satisfies Required<CombatState>,
    } satisfies Required<EntityState>;
    const groups = {
      entity: [full, null],
      transform: [full.transform, null],
      velocity: [full.velocity, null],
      player: [player, null],
      item: [full.item, null],
      combat: [full.combat, null],
    } as const;
    const tracker = new RosterTracker();
    const view = new RosterView();
    const world: WorldSnapshot = { tick: 7, timeMs: 350, phase: 'NIGHT', entities: { 3: full } };
    view.apply(tracker.update(world)!);
    const message = new SnapshotAssembler(view).assemble(
      new SnapshotDecoder().decode(new SnapshotStream().encode(wireFrame(world), 0)!)!,
    );
    const got = message.entities[3]!;
    expect({ tick: message.tick, timeMs: message.timeMs, phase: message.phase }).toEqual({
      tick: 7,
      timeMs: 350,
      phase: 'NIGHT',
    });
    expect(Object.keys(snapshotFields().world).sort()).toEqual(Object.keys(world).sort());
    const gotGroups: Record<keyof typeof groups, unknown> = {
      entity: got,
      transform: got.transform,
      velocity: got.velocity,
      player: got.player,
      item: got.item,
      combat: got.combat,
    };
    for (const [name, [sent]] of Object.entries(groups)) {
      const fields = snapshotFields()[name as keyof typeof groups];
      expect(Object.keys(fields).sort(), name).toEqual(Object.keys(sent).sort());
      const received = gotGroups[name as keyof typeof groups] as Record<string, unknown>;
      for (const key of Object.keys(fields)) {
        expect(received[key], `${name}.${key}`).toBeDefined();
        const value = (sent as Record<string, unknown>)[key];
        // Numbers are quantized; everything else arrives as sent.
        if (typeof value === 'number') expect(received[key]).toBeCloseTo(value, 2);
        else if (typeof value !== 'object') expect(received[key]).toEqual(value);
      }
    }
    expect(got.player!.equipment).toEqual(player.equipment);
    expect(got.player!.appearance).toEqual(player.appearance);
    expect(got.player!.light).toEqual(player.light);
  });

  it('wraps yaw into (-PI, PI], never writes -0, and keeps optional fields optional', () => {
    const s: EntityState = { kind: 'PROP', transform: { x: -0.0001, y: 0, z: 0, yaw: -Math.PI } };
    const back = fromWire(toWire(s, 1), undefined);
    expect(Object.is(back.transform!.x, -0)).toBe(false);
    expect(back.transform!.yaw).toBeCloseTo(Math.PI);
    const noStamina = player(0, { stamina: undefined });
    delete noStamina.player!.stamina;
    expect(fromWire(toWire(noStamina, 1), ME).player).not.toHaveProperty('stamina');
    for (const movement of MOVEMENT_MODES) {
      expect(fromWire(toWire(player(0, { movement }), 1), ME).player!.movement).toBe(movement);
    }
    const item: EntityState = { kind: 'ITEM', item: { itemId: 'item.torch', count: 3 } };
    expect(fromWire(toWire(item, 1), undefined)).toEqual(item);
    expect(fromWire(toWire(item, 1), undefined)).not.toHaveProperty('combat');
    // An item that never rots carries no rot tick; one that does, its exact tick (#37).
    expect(fromWire(toWire(item, 1), undefined).item).not.toHaveProperty('rotsAtTick');
    for (const rotsAtTick of [0, 1, 123_456]) {
      const rotting: EntityState = {
        kind: 'ITEM',
        item: { itemId: 'item.torch', count: 3, rotsAtTick },
      };
      expect(fromWire(toWire(rotting, 1), undefined)).toEqual(rotting);
    }
  });

  it('carries every combat action and phase, and health to 1/16 of a point', () => {
    for (const action of COMBAT_ACTIONS) {
      for (const phase of COMBAT_PHASES) {
        const combat: CombatState = { health: 12.34, healthMax: 80, action, phase };
        const back = fromWire(toWire({ kind: 'ENEMY', combat }, 1), undefined).combat!;
        expect(back.action).toBe(action);
        expect(back.phase).toBe(phase);
        expect(Math.abs(back.health - 12.34)).toBeLessThanOrEqual(0.5 / QUANTA.HEALTH);
        expect(back.healthMax).toBe(80);
      }
    }
  });
});

/** What a client sees of `snapshot` from a keyframe: each entity quantized, identity joined. */
function wireView(snapshot: WorldSnapshot): Record<number, EntityState> {
  const out: Record<number, EntityState> = {};
  for (const [key, e] of Object.entries(snapshot.entities)) {
    const p = e.player;
    const identity: PlayerIdentity | undefined = p
      ? {
          playerId: p.playerId,
          displayName: p.displayName,
          appearance: p.appearance,
          ...(p.equipment ? { equipment: p.equipment } : {}),
        }
      : undefined;
    out[Number(key)] = fromWire(toWire(e, snapshot.tick), identity);
  }
  return out;
}

const KINDS: readonly EntityKind[] = ENTITY_KINDS;

/** A random world that changes every tick: motion, turns, jumps, spawns, despawns, reshapes. */
class RandomWorld {
  private readonly random: () => number;
  private readonly entities = new Map<number, EntityState>();
  private readonly velocity = new Map<number, { x: number; y: number; z: number; turn: number }>();
  private nextId = 1;
  /** Freed ids, reused like the sim's ECS does (often the very next spawn). */
  private readonly freeIds: number[] = [];
  /** The ticks each id was spawned at: a reused id starts a new life. */
  private readonly births = new Map<number, number[]>();
  private readonly kinds: readonly EntityKind[];
  /** Spawns that took a freed id. */
  reuses = 0;
  tick = 0;
  phase = 0;

  constructor(seed: number, count: number, kinds: readonly EntityKind[] = KINDS) {
    this.random = rng(seed);
    this.kinds = kinds;
    for (let i = 0; i < count; i++) this.spawn(kinds);
  }

  private pick<T>(list: readonly T[]): T {
    return list[Math.floor(this.random() * list.length)] as T;
  }

  spawn(kinds: readonly EntityKind[] = KINDS): void {
    const r = this.random;
    const reuse = this.freeIds.length > 0 && r() < 0.8;
    const id = reuse ? this.freeIds.pop()! : this.nextId++;
    if (reuse) this.reuses++;
    this.births.set(id, [...(this.births.get(id) ?? []), this.tick]);
    const kind = this.pick(kinds);
    const e: EntityState = { kind };
    if (kind !== 'ITEM' || r() < 0.5) {
      e.transform = { x: (r() - 0.5) * 200, y: r() * 10, z: (r() - 0.5) * 200, yaw: r() * 6 - 3 };
    }
    if (kind === 'PLAYER' || kind === 'CHIHUAHUA' || kind === 'ENEMY')
      e.velocity = { x: 0, y: 0, z: 0 };
    if (kind === 'PLAYER') {
      e.player = {
        playerId: `p${id}`,
        displayName: `P${id}`,
        appearance: DEFAULT_APPEARANCE,
        pitch: 0,
        grounded: true,
        movement: 'IDLE',
        connected: true,
        stamina: 100,
      };
    }
    if (kind === 'ITEM') e.item = { itemId: this.pick(['item.torch', 'item.stick']), count: 1 };
    if (kind === 'PLAYER' || kind === 'ENEMY') {
      e.combat = { health: 100, healthMax: 100, action: 'NONE', phase: 'NONE' };
    }
    this.entities.set(id, e);
    this.velocity.set(id, { x: r() * 6 - 3, y: 0, z: r() * 6 - 3, turn: r() * 0.2 - 0.1 });
  }

  /** When the life `id` had at `tick` began. */
  bornAt(id: number, tick: number): number {
    return Math.max(...(this.births.get(id) ?? [0]).filter((t) => t <= tick));
  }

  step(): WorldSnapshot {
    const r = this.random;
    this.tick++;
    if (r() < 0.02) this.phase = (this.phase + 1) % PHASES.length;
    if (r() < 0.08) this.spawn(this.kinds);
    for (const [id, e] of this.entities) {
      // Entity 1 stays: tests use it as the viewer.
      if (id !== 1 && r() < 0.01) {
        this.entities.delete(id);
        this.freeIds.push(id);
        continue;
      }
      const v = this.velocity.get(id)!;
      // Mostly steady motion and turning, with sudden changes, jumps and teleports.
      if (r() < 0.1) v.x = r() * 8 - 4;
      if (r() < 0.1) v.z = r() * 8 - 4;
      if (r() < 0.05) v.y = r() < 0.5 ? 6.5 : 0;
      if (r() < 0.05) v.turn = r() * 0.4 - 0.2;
      const next: EntityState = { kind: e.kind };
      if (e.transform) {
        const t = e.transform;
        const teleport = r() < 0.005;
        let yaw = t.yaw + v.turn;
        if (yaw > Math.PI) yaw -= Math.PI * 2;
        if (yaw <= -Math.PI) yaw += Math.PI * 2;
        next.transform = {
          x: teleport ? (r() - 0.5) * 2000 : t.x + v.x * 0.05 + (r() - 0.5) * 0.002,
          y: t.y + v.y * 0.05,
          z: t.z + v.z * 0.05,
          yaw,
        };
      }
      if (e.velocity && r() > 0.003) next.velocity = { x: v.x, y: v.y, z: v.z };
      else if (!e.velocity && e.kind !== 'ITEM' && r() < 0.01) next.velocity = { x: 0, y: 0, z: 0 };
      if (e.player) {
        const p = e.player;
        next.player = {
          ...p,
          pitch: Math.max(-1.4, Math.min(1.4, p.pitch + (r() - 0.5) * 0.1)),
          grounded: r() < 0.9,
          movement: r() < 0.05 ? this.pick(MOVEMENT_MODES) : p.movement,
          connected: r() < 0.01 ? !p.connected : p.connected,
          stamina: Math.max(0, Math.min(100, (p.stamina ?? 0) + (r() - 0.5) * 3)),
        };
        if (r() < 0.02) next.player.displayName = `P${id}-${this.tick}`;
        if (r() < 0.02) next.player.equipment = { HEAD: 'item.hood' };
        if (r() < 0.01) delete next.player.stamina;
      }
      if (e.combat) {
        // Mostly unchanged while the entity moves (the gated group), now and then a hit or a swing.
        const c = e.combat;
        next.combat = {
          health: r() < 0.03 ? Math.max(0, c.health - r() * 20) : c.health,
          healthMax: r() < 0.005 ? 50 + Math.floor(r() * 100) : c.healthMax,
          action: r() < 0.05 ? this.pick(COMBAT_ACTIONS) : c.action,
          phase: r() < 0.05 ? this.pick(COMBAT_PHASES) : c.phase,
        };
        if (r() < 0.005) delete next.combat;
      }
      if (e.item) {
        next.item = {
          itemId:
            r() < 0.02
              ? this.pick(['item.torch', 'item.stick', 'item.marshmallow'])
              : e.item.itemId,
          count: r() < 0.05 ? 1 + Math.floor(r() * 20) : e.item.count,
        };
      }
      this.entities.set(id, next);
    }
    const entities: Record<number, EntityState> = {};
    for (const [id, e] of this.entities) entities[id] = e;
    return { tick: this.tick, timeMs: this.tick * TICK_MS, phase: PHASES[this.phase]!, entities };
  }
}

interface LinkOptions {
  seed: number;
  /** Most ticks a message (either way) can take. */
  maxDelay: number;
  /** Fewest ticks a message (either way) takes (default 0). */
  minDelay?: number;
  /** Chance a snapshot is lost. */
  loss: number;
  /** Chance an ack is lost. */
  ackLoss: number;
  /** Chance per tick that the client reconnects (fresh stream and decoder). */
  reconnect: number;
  interest?: InterestPolicy;
  viewer?: number;
}

function delay(o: LinkOptions, random: () => number): number {
  const min = o.minDelay ?? 0;
  return min + Math.floor(random() * (o.maxDelay - min + 1));
}

/**
 * Runs a stream against a decoder over a link with latency, loss and reconnects, calling `check`
 * with each decoded snapshot and the frame it was built from.
 */
function runLink(
  world: RandomWorld,
  ticks: number,
  o: LinkOptions,
  check: (d: DecodedSnapshot, frame: WireFrame, snapshot: WorldSnapshot) => void,
): { decoded: number; keyframes: number; bytes: number } {
  const random = rng(o.seed);
  let stream = new SnapshotStream({
    interest: o.interest ?? NO_INTEREST,
    ...(o.viewer !== undefined ? { viewer: o.viewer } : {}),
  });
  let decoder = new SnapshotDecoder();
  let down: { at: number; bytes: Uint8Array }[] = [];
  let up: { at: number; tick: number }[] = [];
  const frames = new Map<number, { frame: WireFrame; snapshot: WorldSnapshot }>();
  let decoded = 0;
  let keyframes = 0;
  let bytes = 0;
  let lastArrival = 0;
  for (let i = 0; i < ticks; i++) {
    const snapshot = world.step();
    const frame = wireFrame(snapshot);
    frames.set(frame.tick, { frame, snapshot });
    if (random() < o.reconnect) {
      stream = new SnapshotStream({
        interest: o.interest ?? NO_INTEREST,
        ...(o.viewer !== undefined ? { viewer: o.viewer } : {}),
      });
      decoder = new SnapshotDecoder();
      down = [];
      up = [];
    }
    for (const a of up) if (a.at <= frame.tick) stream.ack(a.tick);
    up = up.filter((a) => a.at > frame.tick);
    const message = stream.encode(frame, frame.tick * 3);
    expect(message).not.toBeNull();
    bytes += message!.length;
    if (random() >= o.loss) {
      // In order, like a WebSocket: a late message holds back the ones after it.
      lastArrival = Math.max(lastArrival, frame.tick + delay(o, random));
      down.push({ at: lastArrival, bytes: message! });
    }
    for (const m of down) {
      if (m.at > frame.tick) break;
      const d = decoder.decode(m.bytes);
      if (!d) continue;
      decoded++;
      if (d.keyframe) keyframes++;
      const source = frames.get(d.tick)!;
      check(d, source.frame, source.snapshot);
      if (random() >= o.ackLoss) {
        up.push({ at: frame.tick + delay(o, random), tick: d.tick });
      }
    }
    down = down.filter((m) => m.at > frame.tick);
  }
  return { decoded, keyframes, bytes };
}

describe('snapshot codec', () => {
  // One test per link, so each has the time limit to itself on a busy machine (#334).
  const cases: LinkOptions[] = [
    { seed: 11, maxDelay: 0, loss: 0, ackLoss: 0, reconnect: 0 },
    { seed: 12, maxDelay: 3, loss: 0, ackLoss: 0, reconnect: 0 },
    { seed: 13, maxDelay: 8, loss: 0.2, ackLoss: 0.2, reconnect: 0 },
    { seed: 14, maxDelay: 4, loss: 0.5, ackLoss: 0.5, reconnect: 0.01 },
    { seed: 15, maxDelay: 40, loss: 0.05, ackLoss: 0.05, reconnect: 0 },
    // A 2 s round trip.
    { seed: 16, minDelay: 19, maxDelay: 21, loss: 0.05, ackLoss: 0.05, reconnect: 0 },
  ];
  it.each(cases)(
    'applying the deltas reproduces exactly the state of full snapshots (link $seed)',
    (link) => {
      const world = new RandomWorld(link.seed, 40);
      const result = runLink(world, 600, link, (d, frame, snapshot) => {
        expect(d.ids).toEqual(frame.ids);
        for (const id of frame.ids) {
          const got = d.entities.get(id)!.wire;
          const want = frame.entities.get(id)!;
          if (!sameWire(got, want)) {
            expect({
              id,
              tick: d.tick,
              values: [...got.values],
              kind: got.kind,
              shape: got.shape,
            }).toEqual({
              id,
              tick: d.tick,
              values: [...want.values],
              kind: want.kind,
              shape: want.shape,
            });
          }
          expect(got.origin).toBe(d.tick);
        }
        expect(d.phase).toBe(snapshot.phase);
        expect(d.timeMs).toBe(snapshot.timeMs);
        expect(d.ack).toBe(snapshot.tick * 3);
      });
      expect(result.decoded).toBeGreaterThan(100);
    },
  );

  it('assembles exactly what a full snapshot shows, roster included', () => {
    const world = new RandomWorld(21, 30);
    const roster = new RosterTracker();
    const view = new RosterView();
    const assembler = new SnapshotAssembler(view);
    const stream = new SnapshotStream({ interest: NO_INTEREST });
    const decoder = new SnapshotDecoder();
    view.apply(roster.full());
    for (let i = 0; i < 300; i++) {
      const snapshot = world.step();
      const diff = roster.update(snapshot);
      if (diff) view.apply(diff);
      const bytes = stream.encode(wireFrame(snapshot), 7)!;
      const d = decoder.decode(bytes)!;
      stream.ack(d.tick);
      const message = assembler.assemble(d);
      expect(message.entities).toEqual(wireView(snapshot));
      expect(message).toMatchObject({
        type: 'SNAPSHOT',
        tick: snapshot.tick,
        baseTick: null,
        ack: 7,
      });
      expect(message.stale).toBeUndefined();
    }
  });

  it('keeps unchanged entities as the same objects', () => {
    const view = new RosterView();
    const assembler = new SnapshotAssembler(view);
    const stream = new SnapshotStream();
    const decoder = new SnapshotDecoder();
    const snap = (tick: number, x: number): WorldSnapshot => ({
      tick,
      timeMs: tick * TICK_MS,
      phase: 'DAY',
      entities: {
        1: { kind: 'PROP', transform: { x: 1, y: 2, z: 3, yaw: 0 } },
        2: { kind: 'PROP', transform: { x, y: 0, z: 0, yaw: 0 } },
      },
    });
    const send = (s: WorldSnapshot) => {
      const d = decoder.decode(stream.encode(wireFrame(s), 0)!)!;
      stream.ack(d.tick);
      return assembler.assemble(d);
    };
    const a = send(snap(1, 0));
    const b = send(snap(2, 5));
    expect(b.entities[1]).toBe(a.entities[1]);
    expect(b.entities[2]).not.toBe(a.entities[2]);
    expect(b.entities[2]?.transform?.x).toBe(5);
  });

  it('sends an idle world in a few bytes, and only what changed', () => {
    const world = new RandomWorld(31, 50, ['PROP']);
    const frozen = world.step();
    const stream = new SnapshotStream();
    const decoder = new SnapshotDecoder();
    const first = stream.encode(wireFrame(frozen), 0)!;
    stream.ack(decoder.decode(first)!.tick);
    const still = { ...frozen, tick: frozen.tick + 1, timeMs: frozen.timeMs + TICK_MS };
    const idle = stream.encode(wireFrame(still), 0)!;
    expect(idle.length).toBeLessThanOrEqual(12); // header + one bit per entity
    expect(first.length).toBeGreaterThan(idle.length * 10);
  });

  it('costs at most one bit a message for unchanged combat, and sends it when it changes', () => {
    const fighter = (tick: number, combat?: CombatState): WorldSnapshot => ({
      tick,
      timeMs: tick * TICK_MS,
      phase: 'DAY',
      entities: {
        1: {
          kind: 'ENEMY',
          // Accelerating: a changed entity every tick.
          transform: { x: tick * tick * 0.01, y: 0, z: 0, yaw: 0 },
          velocity: { x: tick * 0.4, y: 0, z: 0 },
          ...(combat ? { combat } : {}),
        },
      },
    });
    const bits = (combat: (tick: number) => CombatState | undefined) => {
      const stream = new SnapshotStream();
      const decoder = new SnapshotDecoder();
      let total = 0;
      for (let tick = 1; tick <= 40; tick++) {
        const snapshot = fighter(tick, combat(tick));
        const bytes = stream.encode(wireFrame(snapshot), 0)!;
        const d = decoder.decode(bytes)!;
        stream.ack(d.tick);
        expect(fromWire(d.entities.get(1)!.wire, undefined)).toEqual(wireView(snapshot)[1]);
        if (tick > 2) total += bytes.length * 8;
      }
      return total;
    };
    const steady: CombatState = { health: 80, healthMax: 100, action: 'BLOCK', phase: 'NONE' };
    const plain = bits(() => undefined);
    const quiet = bits(() => steady);
    const busy = bits((t) => ({ ...steady, health: 80 - t, action: t % 2 ? 'DODGE' : 'NONE' }));
    // One live bit a message while no combat changes; byte padding hides a bit here and there.
    expect(quiet - plain).toBeLessThanOrEqual(38 + 8);
    expect(busy).toBeGreaterThan(quiet);
  });

  it('keeps sending deltas at a 2 s round trip, not a keyframe every tick', () => {
    const world = new RandomWorld(17, 40);
    const link = { seed: 18, minDelay: 19, maxDelay: 21, loss: 0.02, ackLoss: 0.02, reconnect: 0 };
    const keyframeTicks: number[] = [];
    const { decoded } = runLink(world, 600, link, (d) => {
      if (d.keyframe) keyframeTicks.push(d.tick);
    });
    expect(decoded).toBeGreaterThan(500);
    // Until the first ack comes back (one round trip, about 40 ticks) every message stands
    // alone; after that, deltas only, although each ack is 2 s old when it arrives.
    expect(keyframeTicks.length).toBeGreaterThan(0);
    expect(Math.max(...keyframeTicks)).toBeLessThanOrEqual(keyframeTicks[0]! + 45);
  });

  it('keyframes on join, when the baseline is too old, and after reset', () => {
    const world = new RandomWorld(41, 5);
    const stream = new SnapshotStream();
    const decoder = new SnapshotDecoder();
    const send = () => decoder.decode(stream.encode(wireFrame(world.step()), 0)!)!;
    const first = send();
    expect(first.keyframe).toBe(true);
    stream.ack(first.tick);
    expect(send().keyframe).toBe(false);
    // No acks for longer than the history: the next message must stand alone.
    for (let i = 0; i < MAX_BASELINE_AGE_TICKS; i++) send();
    expect(send().keyframe).toBe(true);
    stream.reset();
    expect(stream.baselineTick).toBeNull();
    expect(send().keyframe).toBe(true);
  });

  it('ignores acks for ticks it never sent, and old or repeated ticks', () => {
    const world = new RandomWorld(51, 5);
    const stream = new SnapshotStream();
    const decoder = new SnapshotDecoder();
    const d1 = decoder.decode(stream.encode(wireFrame(world.step()), 0)!)!;
    const d2 = decoder.decode(stream.encode(wireFrame(world.step()), 0)!)!;
    stream.ack('3');
    stream.ack(999);
    stream.ack(Number.NaN);
    expect(stream.baselineTick).toBeNull();
    stream.ack(d2.tick);
    stream.ack(d1.tick); // older than the current baseline
    expect(stream.baselineTick).toBe(d2.tick);
    // A tick already encoded is not encoded again.
    expect(stream.encode(wireFrame({ ...world.step(), tick: d2.tick }), 0)).toBeNull();
  });

  it('decodes nothing it cannot use, and rejects other versions', () => {
    const world = new RandomWorld(61, 5);
    const stream = new SnapshotStream();
    const late = new SnapshotDecoder();
    const decoder = new SnapshotDecoder();
    const key = stream.encode(wireFrame(world.step()), 0)!;
    stream.ack(decoder.decode(key)!.tick);
    const delta = stream.encode(wireFrame(world.step()), 0)!;
    expect(late.decode(delta)).toBeNull(); // never saw the baseline
    expect(decoder.decode(delta)).not.toBeNull();
    expect(decoder.decode(delta)).toBeNull(); // already applied
    const wrong = key.slice();
    wrong[0] = 0xee;
    expect(() => new SnapshotDecoder().decode(wrong)).toThrow(WireFormatError);
  });
});

describe('interest management', () => {
  /** Chihuahuas spread around a viewer at the origin. */
  function pack(distances: number[], tick: number): WorldSnapshot {
    const entities: Record<number, EntityState> = {
      1: {
        kind: 'PLAYER',
        transform: { x: 0, y: 0, z: 0, yaw: 0 },
        velocity: { x: 0, y: 0, z: 0 },
      },
      // Another player, far beyond the view radius and walking: players are never held back.
      2: {
        kind: 'PLAYER',
        transform: { x: VIEW_RADIUS_M * 2 + tick * 0.2, y: 0, z: 3, yaw: 0 },
        velocity: { x: 4, y: 0, z: 0 },
      },
    };
    distances.forEach((d, i) => {
      const a = tick * 0.1 + i;
      entities[10 + i] = {
        kind: 'CHIHUAHUA',
        transform: { x: d + Math.cos(a), y: 0, z: Math.sin(a), yaw: a % Math.PI },
        velocity: { x: -Math.sin(a) * 2, y: 0, z: Math.cos(a) * 2 },
      };
    });
    return { tick, timeMs: tick * TICK_MS, phase: 'NIGHT', entities };
  }

  it('updates creatures less often with distance, and the client shows the newest state it has', () => {
    const distances = [2, NEAR_RADIUS_M + 5, VIEW_RADIUS_M + 20];
    const every = [1, 2, DEFAULT_INTEREST.beyondEvery];
    const stream = new SnapshotStream({ viewer: 1, interest: DEFAULT_INTEREST });
    const decoder = new SnapshotDecoder();
    const view = new RosterView();
    const assembler = new SnapshotAssembler(view);
    const sent = new Map<number, WorldSnapshot>();
    const freshTicks = distances.map(() => [] as number[]);
    const inFlight: Uint8Array[] = [];
    for (let tick = 1; tick <= 200; tick++) {
      const snapshot = pack(distances, tick);
      sent.set(tick, snapshot);
      inFlight.push(stream.encode(wireFrame(snapshot), 0)!);
      // 150 ms round trip: acks lag three ticks behind.
      if (inFlight.length > 3) {
        const d = decoder.decode(inFlight.shift()!)!;
        stream.ack(d.tick);
        const message = assembler.assemble(d);
        distances.forEach((_, i) => {
          const id = 10 + i;
          const stale = message.stale?.includes(id) ?? false;
          if (!stale) freshTicks[i]!.push(d.tick);
          // Whatever the client shows is exactly the creature at some recent tick.
          const shown = message.entities[id]!;
          const origin = [...sent.keys()].reverse().find((t) => {
            const want = wireView(sent.get(t)!)[id]!;
            return JSON.stringify(want) === JSON.stringify(shown);
          });
          expect(origin).toBeDefined();
          if (tick > 20) expect(d.tick - origin!).toBeLessThan(every[i]!);
        });
        // Players are never held back, however far: the remote one is always this tick's.
        expect(message.stale ?? []).not.toContain(1);
        expect(message.stale ?? []).not.toContain(2);
        expect(message.entities[2]).toEqual(wireView(sent.get(d.tick)!)[2]);
      }
    }
    distances.forEach((_, i) => {
      const ticks = freshTicks[i]!.filter((t) => t > 20);
      for (let k = 1; k < ticks.length; k++) expect(ticks[k]! - ticks[k - 1]!).toBe(every[i]);
    });
  });

  it('never holds back or continues a despawned entity whose id was reused', () => {
    const dog = (x: number): EntityState => ({
      kind: 'CHIHUAHUA',
      transform: { x, y: 0, z: 0, yaw: 0 },
      velocity: { x: 0, y: 0, z: 0 },
    });
    const at = (tick: number, entities: Record<number, EntityState>): WorldSnapshot => ({
      tick,
      timeMs: tick * TICK_MS,
      phase: 'DAY',
      entities: { 1: player(0), ...entities },
    });
    const stream = new SnapshotStream({ viewer: 1, interest: DEFAULT_INTEREST });
    const decoder = new SnapshotDecoder();
    const roster = new RosterView();
    const assembler = new SnapshotAssembler(roster);
    const send = (w: WorldSnapshot) => stream.encode(wireFrame(w), 0)!;
    // Entity 5 is a chihuahua 100 m away (updated every 4th tick), then despawns, and its id
    // goes to a new chihuahua. The client misses the message that removed it.
    assembler.assemble(decoder.decode(send(at(1, { 5: dog(100) })))!);
    stream.ack(1);
    assembler.assemble(decoder.decode(send(at(2, { 5: dog(100) })))!);
    send(at(3, {})); // lost
    const t4 = decoder.decode(send(at(4, { 5: dog(-90) })))!;
    expect(t4.entities.get(5)!.wire.origin).toBe(4); // sent, not held back as the old dog
    const m4 = assembler.assemble(t4);
    expect(m4.removed).toEqual([5]); // the mirror drops the old dog first
    expect(m4.entities[5]!.transform!.x).toBe(-90);
    // Still on the old baseline, the new dog is sent again: the same entity, not a respawn.
    const m5 = assembler.assemble(decoder.decode(send(at(5, { 5: dog(-90) })))!);
    expect(m5.removed).toEqual([]);
    expect(m5.entities[5]).toBe(m4.entities[5]);
  });

  it('reproduces held-back creatures exactly through loss and reconnects', () => {
    const world = new RandomWorld(71, 30, ['CHIHUAHUA', 'ENEMY', 'PLAYER']);
    const history: WireFrame[] = [];
    let held = 0;
    runLink(
      world,
      600,
      {
        seed: 72,
        maxDelay: 5,
        loss: 0.2,
        ackLoss: 0.2,
        reconnect: 0.005,
        interest: DEFAULT_INTEREST,
        viewer: 1,
      },
      (d, frame) => {
        history.push(frame);
        for (const id of frame.ids) {
          const got = d.entities.get(id)!.wire;
          // Held back or not, each entity is exactly as it was at its origin tick.
          const source = framesAt(history, got.origin)?.entities.get(id);
          if (source) expect(sameWire(got, source)).toBe(true);
          if (got.origin === d.tick) expect(sameWire(got, frame.entities.get(id)!)).toBe(true);
          else held++;
          // ...and from this entity's life: never a despawned one whose id was reused.
          expect(got.origin).toBeGreaterThanOrEqual(world.bornAt(id, d.tick));
        }
      },
    );
    expect(held).toBeGreaterThan(100);
    expect(world.reuses).toBeGreaterThan(5);
  });
});

function framesAt(history: readonly WireFrame[], tick: number): WireFrame | undefined {
  return history.find((f) => f.tick === tick);
}

describe('roster', () => {
  const world = (
    players: Record<number, Partial<NonNullable<EntityState['player']>>>,
  ): WorldSnapshot => ({
    tick: 1,
    timeMs: 50,
    phase: 'DAY',
    entities: Object.fromEntries(
      Object.entries(players).map(([id, p]) => [id, player(0, { equipment: undefined, ...p })]),
    ),
  });

  it('sends what changed, and everything to a fresh client', () => {
    const tracker = new RosterTracker();
    const first = tracker.update(world({ 1: { displayName: 'Ana' }, 2: { displayName: 'Bo' } }))!;
    expect(first.entries.map((e) => e.displayName)).toEqual(['Ana', 'Bo']);
    expect(
      tracker.update(world({ 1: { displayName: 'Ana' }, 2: { displayName: 'Bo' } })),
    ).toBeNull();
    // Equal looks in a new object are not a change; a new name or equipment is.
    const same = tracker.update(
      world({
        1: { displayName: 'Ana', appearance: { ...DEFAULT_APPEARANCE } },
        2: { displayName: 'Bo' },
      }),
    );
    expect(same).toBeNull();
    const renamed = tracker.update(
      world({
        1: { displayName: 'Ana' },
        2: { displayName: 'Bob', equipment: { HEAD: 'item.hood' } },
      }),
    )!;
    expect(renamed).toMatchObject({ full: false, removed: [] });
    expect(renamed.entries).toEqual([
      expect.objectContaining({
        entityId: 2,
        displayName: 'Bob',
        equipment: { HEAD: 'item.hood' },
      }),
    ]);
    const left = tracker.update(world({ 1: { displayName: 'Ana' } }))!;
    expect(left).toMatchObject({ entries: [], removed: [2] });
    expect(tracker.full()).toMatchObject({ full: true, entries: [{ entityId: 1 }] });

    const view = new RosterView();
    view.apply(first);
    const v = view.version(2);
    view.apply(renamed);
    expect(view.get(2)?.displayName).toBe('Bob');
    expect(view.version(2)).not.toBe(v);
    view.apply(tracker.full());
    expect(view.get(2)).toBeUndefined();
    expect(view.version(2)).toBe(0);
  });

  it('sends a light only when it is switched (#32)', () => {
    const beam = { sourceId: 'light.flashlight', on: false, radius: 18, intensity: 1, cone: 0.7 };
    const tracker = new RosterTracker();
    const view = new RosterView();
    view.apply(tracker.update(world({ 1: { light: beam } }))!);
    expect(view.get(1)?.light).toEqual(beam);
    expect(tracker.update(world({ 1: { light: { ...beam } } }))).toBeNull();
    const lit = tracker.update(world({ 1: { light: { ...beam, on: true } } }))!;
    expect(lit.entries).toEqual([
      expect.objectContaining({ entityId: 1, light: { ...beam, on: true } }),
    ]);
    view.apply(lit);
    expect(view.get(1)?.light?.on).toBe(true);
  });
});

describe('MOTION wire form', () => {
  it('round-trips exact motion in 91 bytes and rejects other versions and sizes', () => {
    const motion = {
      x: 0.1 + 0.2,
      y: -1e-9,
      z: 123456.789,
      yaw: Math.PI / 3,
      pitch: -0.3,
      vx: 1 / 3,
      vy: -9.81,
      vz: 0,
      grounded: true,
      stamina: 99.99,
    };
    const bytes = encodeMotion(4_000_000_000, motion);
    expect(bytes.byteLength).toBe(MOTION_BYTES);
    expect(MOTION_BYTES).toBe(91);
    expect(decodeMotion(bytes)).toEqual({ type: 'MOTION', tick: 4_000_000_000, motion });
    expect(decodeMotion(encodeMotion(1, { ...motion, grounded: false })).motion.grounded).toBe(
      false,
    );
    const other = bytes.slice();
    other[0] = (other[0]! + 1) & 0xff;
    expect(() => decodeMotion(other)).toThrow(WireVersionError);
    expect(() => decodeMotion(bytes.subarray(0, 40))).toThrow(WireFormatError);
  });

  it('carries the combat and stamina bookkeeping prediction cannot follow', () => {
    const base = {
      x: 1,
      y: 2,
      z: 3,
      yaw: 0.5,
      pitch: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      grounded: true,
      stamina: 0,
    };
    for (const action of COMBAT_ACTIONS) {
      for (const exhausted of [false, true]) {
        const motion = {
          ...base,
          combat: { action, elapsed: 7, duration: 18 },
          exhausted,
          sinceDrain: 0.35,
        };
        expect(decodeMotion(encodeMotion(9, motion)).motion).toEqual(motion);
      }
    }
    // Without it, nothing is invented.
    expect(decodeMotion(encodeMotion(9, base)).motion).toEqual(base);
  });
});
