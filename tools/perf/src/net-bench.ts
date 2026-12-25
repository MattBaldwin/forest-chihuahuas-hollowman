/**
 * Network measurements (#159, ADR 0027): what each client of a full room receives per second.
 *
 * The room: 10 players driven by single player's scripted bot inputs in single player's world,
 * plus 4 chihuahuas per player. Chihuahuas have no sim entity yet, so they are added to each
 * tick's world snapshot here. By default they wander (`WanderingChihuahuas`): a seeded random
 * walk on a leash around their owner that stops, starts, changes gait and heading, and hops, which
 * is hard for delta prediction. `chihuahuaMotion: 'orbit'` trots them in a loose ring instead,
 * exactly as the benchmark's stand-ins do (`apps/client/src/engine/perf/bench.ts`). When they get
 * sim entities, use those instead.
 *
 * Every client has its own `SnapshotStream`, as in the room. Its messages reach the client after
 * half the round trip, and the client's acknowledgements reach the server after the other half, so
 * the baseline each delta is built against is as old as it would be at that latency.
 */
import {
  MAX_PARTY_SIZE,
  MAX_PLAYERS,
  RosterTracker,
  SERVER_TICK_HZ,
  SnapshotDecoder,
  SnapshotStream,
  TICK_MS,
  fullSnapshotMessage,
  encodeMotion,
  playerMotion,
  wireFrame,
  type EntityState,
  type InterestPolicy,
  type WorldSnapshot,
} from '@fch/protocol';
import { loadGameContent, worldContent } from '@fch/content';
import { DEFAULT_MOVEMENT, createSim, initSim, type Sim } from '@fch/sim';
import { generateWorld, type WorldData } from '@fch/worldgen';
import { pack } from 'msgpackr';
import { botInput } from '../../../apps/client/src/scenes/test-bots';
import { SINGLE_PLAYER_SEED } from '../../../apps/client/src/net/single-player-seed';

/**
 * Bytes Colyseus adds to a bytes message: its message code and the type string `SNAPSHOT`
 * (msgpack: 1 + 8). WebSocket framing is not counted, as before (#156).
 */
export const COLYSEUS_BYTES_HEADER = 10;

/** A Colyseus message with a string type, as `client.send(type, message)` sends it. */
export function colyseusMessageBytes(type: string, message: unknown): number {
  return 1 + pack(type).length + pack(message).length;
}

/** First chihuahua entity id (far above any sim entity id in these runs). */
const CHIHUAHUA_ID_BASE = 100_000;

export interface NetBenchOptions {
  /** Ticks measured (default 60 s). */
  ticks?: number;
  /** Ticks run before measuring (default 200, as the sim bench). */
  warmup?: number;
  /** Round trip in ms (default 150: the bible's playable latency). */
  rttMs?: number;
  chihuahuasPerPlayer?: number;
  /**
   * How the chihuahuas move: `wander` (default), a seeded random walk on a leash around the
   * owner that stops, trots, dashes, turns suddenly and hops; or `orbit`, the benchmark
   * stand-ins' smooth loop (easy for the codec's prediction, so it flatters the numbers).
   */
  chihuahuaMotion?: ChihuahuaMotion;
  /**
   * Exact-motion resyncs per client per second (ADR 0027 §8): each costs a `MOTION` down (and a
   * `RESYNC` up). Default 1, the most the server sends (`MOTION_MIN_INTERVAL_TICKS`): a client
   * whose prediction disagrees all the time. A client that predicts well needs almost none.
   */
  resyncsPerSecond?: number;
  interest?: InterestPolicy;
  /**
   * Every player's flashlight on (night, the game's core state; #231): their look then travels
   * too, and the bots orbit their cameras all the time, standing still as well as moving.
   */
  lightsOn?: boolean;
  /** Reuse a generated world (tests run several benches). */
  world?: WorldData;
}

export type ChihuahuaMotion = 'wander' | 'orbit';

export interface NetBenchResult {
  players: number;
  chihuahuas: number;
  chihuahuaMotion: ChihuahuaMotion;
  rttMs: number;
  ticks: number;
  /** Per-client snapshot message sizes over the run (payload + Colyseus header), in bytes. */
  snapshotBytes: { mean: number; p95: number; max: number };
  /** Roster messages over the run, per client per second (diffs; 0 when nobody changes). */
  rosterBytesPerSecond: number;
  /** The first messages a client gets: a keyframe, the full roster and its exact motion. */
  joinBytes: { keyframe: number; roster: number; motion: number };
  resyncsPerSecond: number;
  /** `MOTION` messages, per client per second (`resyncsPerSecond` of them). */
  motionBytesPerSecond: number;
  /** One `RESYNC`, upstream (not in `bytesPerSecond`). */
  resyncBytes: number;
  /** Average downstream per client: snapshots, roster and MOTION, bytes per second. */
  bytesPerSecond: number;
  kbps: number;
  /** The same tick before #159: one full snapshot, msgpack (as `sim-bench` measured it). */
  fullSnapshotMsgpackBytes: number;
}

/** The benchmark's chihuahua stand-ins as snapshot entities (see the module comment). */
export function addChihuahuas(snapshot: WorldSnapshot, perPlayer: number): WorldSnapshot {
  const owners = Object.entries(snapshot.entities).filter(([, e]) => e.kind === 'PLAYER');
  if (owners.length === 0 || perPlayer <= 0) return snapshot;
  const entities: Record<number, EntityState> = { ...snapshot.entities };
  const t = snapshot.timeMs / 1000;
  const count = owners.length * perPlayer;
  for (let i = 0; i < count; i++) {
    const owner = owners[i % owners.length]![1];
    const o = owner.transform!;
    const ov = owner.velocity ?? { x: 0, y: 0, z: 0 };
    const k = Math.floor(i / owners.length);
    const rate = 0.8 + 0.15 * k;
    const a = t * rate + (k * Math.PI) / 2 + i * 0.37;
    const r = 1.1 + 0.25 * k;
    entities[CHIHUAHUA_ID_BASE + i] = {
      kind: 'CHIHUAHUA',
      transform: { x: o.x + Math.cos(a) * r, y: o.y, z: o.z + Math.sin(a) * r, yaw: -a },
      velocity: {
        x: ov.x - Math.sin(a) * r * rate,
        y: ov.y,
        z: ov.z + Math.cos(a) * r * rate,
      },
    };
  }
  return { ...snapshot, entities };
}

/** mulberry32: a small seeded RNG (the bench is deterministic). */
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

/** Speeds (m/s) of a wandering chihuahua's gaits. */
const GAITS = [0, 0, 2.5, 2.5, 5.5] as const;
/** How far (m) a wandering chihuahua strays from its owner before it heads back. */
const LEASH_M = 6;

interface Wanderer {
  /** Offset from the owner, m. */
  x: number;
  z: number;
  heading: number;
  speed: number;
  /** Facing (yaw): toward where it is going while it moves, kept while it stands. */
  yaw: number;
  /** Current velocity relative to the owner (it approaches heading × speed), m/s. */
  vx: number;
  vz: number;
  /** Seconds until the next change of gait or heading. */
  until: number;
  /** Height above the owner (hops), m, and its vertical speed. */
  y: number;
  vy: number;
}

/**
 * Chihuahuas that move like animals rather than on rails: each picks a gait (still, trot or
 * dash) and a heading for a random 0.3–2 s, turns back toward its owner past the leash, and
 * now and then hops. It changes velocity at the character motor's ground acceleration, as sim
 * characters do. Seeded, so every run is the same.
 */
export class WanderingChihuahuas {
  private readonly random: () => number;
  private readonly dogs: Wanderer[] = [];

  constructor(seed = 159) {
    this.random = rng(seed);
  }

  /** Advance one tick and add the chihuahuas to `snapshot`. */
  add(snapshot: WorldSnapshot, perPlayer: number): WorldSnapshot {
    const owners = Object.entries(snapshot.entities).filter(([, e]) => e.kind === 'PLAYER');
    if (owners.length === 0 || perPlayer <= 0) return snapshot;
    const r = this.random;
    const dt = 1 / SERVER_TICK_HZ;
    const entities: Record<number, EntityState> = { ...snapshot.entities };
    const count = owners.length * perPlayer;
    for (let i = 0; i < count; i++) {
      let d = this.dogs[i];
      if (!d) {
        d = {
          x: r() * 4 - 2,
          z: r() * 4 - 2,
          heading: r() * 6.28,
          speed: 0,
          yaw: 0,
          vx: 0,
          vz: 0,
          until: 0,
          y: 0,
          vy: 0,
        };
        this.dogs[i] = d;
      }
      d.until -= dt;
      if (d.until <= 0) {
        d.until = 0.3 + r() * 1.7;
        d.speed = GAITS[Math.floor(r() * GAITS.length)] as number;
        d.heading =
          Math.hypot(d.x, d.z) > LEASH_M
            ? Math.atan2(-d.z, -d.x) + (r() - 0.5) // back toward the owner
            : r() * Math.PI * 2;
        if (d.y === 0 && r() < 0.1) d.vy = 3;
      }
      // Accelerate like the sim's characters do (the character motor's ground acceleration).
      const step = DEFAULT_MOVEMENT.groundAcceleration * dt;
      const tx = Math.cos(d.heading) * d.speed - d.vx;
      const tz = Math.sin(d.heading) * d.speed - d.vz;
      const gap = Math.hypot(tx, tz);
      const k = gap > step ? step / gap : 1;
      d.vx += tx * k;
      d.vz += tz * k;
      const vx = d.vx;
      const vz = d.vz;
      d.x += vx * dt;
      d.z += vz * dt;
      if (Math.hypot(vx, vz) > 0.2) d.yaw = Math.atan2(-vx, -vz); // forward is (-sin, -cos)
      d.vy -= 9.81 * dt;
      d.y = Math.max(0, d.y + d.vy * dt);
      if (d.y === 0) d.vy = 0;
      const owner = owners[i % owners.length]![1];
      const o = owner.transform!;
      const ov = owner.velocity ?? { x: 0, y: 0, z: 0 };
      entities[CHIHUAHUA_ID_BASE + i] = {
        kind: 'CHIHUAHUA',
        transform: { x: o.x + d.x, y: o.y + d.y, z: o.z + d.z, yaw: d.yaw },
        velocity: { x: ov.x + vx, y: ov.y + d.vy, z: ov.z + vz },
      };
    }
    return { ...snapshot, entities };
  }
}

export function benchWorld(): WorldData {
  return generateWorld({ seed: SINGLE_PLAYER_SEED, ...worldContent(loadGameContent()) });
}

function percentile(sorted: number[], p: number): number {
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0;
}

interface Client {
  stream: SnapshotStream;
  decoder: SnapshotDecoder;
  /** Messages on their way to the client: [arrival tick, bytes]. */
  down: [number, Uint8Array][];
  /** Acks on their way to the server: [arrival tick, tick]. */
  up: [number, number][];
}

export async function runNetBench(opts: NetBenchOptions = {}): Promise<NetBenchResult> {
  const ticks = opts.ticks ?? SERVER_TICK_HZ * 60;
  const warmup = opts.warmup ?? 200;
  const rttMs = opts.rttMs ?? 150;
  const perPlayer = opts.chihuahuasPerPlayer ?? MAX_PARTY_SIZE;
  const motion = opts.chihuahuaMotion ?? 'wander';
  const resyncsPerSecond = opts.resyncsPerSecond ?? 1;
  const resyncEvery = resyncsPerSecond > 0 ? Math.round(SERVER_TICK_HZ / resyncsPerSecond) : 0;
  const wanderers = new WanderingChihuahuas();
  const withChihuahuas = (s: WorldSnapshot) =>
    motion === 'orbit' ? addChihuahuas(s, perPlayer) : wanderers.add(s, perPlayer);
  const oneWay = Math.round(rttMs / 2 / TICK_MS);
  await initSim();
  const world = opts.world ?? benchWorld();
  const sim: Sim = createSim({ seed: SINGLE_PLAYER_SEED, mode: 'MULTIPLAYER', world });
  const players = MAX_PLAYERS;
  const ids: number[] = [];
  for (let p = 0; p < players; p++) ids.push(sim.addPlayer(`p${p}`, { displayName: `P${p}` }));
  if (opts.lightsOn) {
    for (let p = 0; p < players; p++) {
      const ok = sim.handleIntent(`p${p}`, { type: 'TOGGLE_FLASHLIGHT', on: true });
      if (!ok?.ok) throw new Error(`p${p}: flashlight refused`);
    }
  }
  const step = () => {
    const tick = sim.tick + 1;
    for (let p = 0; p < players; p++) sim.applyInput(`p${p}`, botInput(p + 1, tick, tick));
    sim.tickOnce();
    sim.events.drain();
  };
  for (let i = 0; i < warmup; i++) step();

  const roster = new RosterTracker();
  const clients: Client[] = ids.map((viewer) => ({
    stream: new SnapshotStream({ viewer, ...(opts.interest ? { interest: opts.interest } : {}) }),
    decoder: new SnapshotDecoder(),
    down: [],
    up: [],
  }));
  const sizes: number[] = [];
  let rosterBytes = 0;
  let motionBytes = 0;
  let joinMotion = 0;
  let joinKeyframe = 0;
  let snapshot = withChihuahuas(sim.snapshot());
  roster.update(snapshot);
  const joinRoster = pack(roster.full()).length;

  for (let i = 0; i <= ticks; i++) {
    if (i > 0) {
      step();
      snapshot = withChihuahuas(sim.snapshot());
      const diff = roster.update(snapshot);
      if (diff) rosterBytes += pack(diff).length * clients.length;
    }
    const frame = wireFrame(snapshot);
    clients.forEach((c, n) => {
      for (const [at, tick] of c.up) if (at <= frame.tick) c.stream.ack(tick);
      c.up = c.up.filter(([at]) => at > frame.tick);
      const bytes = c.stream.encode(frame, sim.lastProcessedInput(`p${n}`));
      if (!bytes) return;
      if (i === 0) joinKeyframe = Math.max(joinKeyframe, bytes.length + COLYSEUS_BYTES_HEADER);
      else sizes.push(bytes.length + COLYSEUS_BYTES_HEADER);
      // MOTION goes with the join keyframe, then every `resyncEvery` ticks (staggered).
      if (i === 0 || (resyncEvery > 0 && (i + n) % resyncEvery === 0)) {
        const exact = playerMotion(snapshot.entities[ids[n] as number]);
        // A bytes message, like SNAPSHOT: code + type string + payload.
        const size = exact ? 1 + pack('MOTION').length + encodeMotion(frame.tick, exact).length : 0;
        if (i === 0) joinMotion = Math.max(joinMotion, size);
        else motionBytes += size;
      }
      c.down.push([frame.tick + oneWay, bytes]);
      for (const [at, b] of c.down) {
        if (at > frame.tick) break;
        const decoded = c.decoder.decode(b);
        if (decoded) c.up.push([frame.tick + oneWay, decoded.tick]);
      }
      c.down = c.down.filter(([at]) => at > frame.tick);
    });
  }
  const full = pack(fullSnapshotMessage(sim.snapshot(), 0)).length;
  sim.dispose();
  const sorted = [...sizes].sort((a, b) => a - b);
  const mean = sizes.reduce((s, v) => s + v, 0) / Math.max(1, sizes.length);
  const seconds = ticks / SERVER_TICK_HZ;
  const rosterPerSecond = rosterBytes / clients.length / seconds;
  const motionPerSecond = motionBytes / clients.length / seconds;
  const bytesPerSecond = mean * SERVER_TICK_HZ + rosterPerSecond + motionPerSecond;
  return {
    players,
    chihuahuas: players * perPlayer,
    chihuahuaMotion: motion,
    rttMs,
    ticks,
    snapshotBytes: {
      mean: Math.round(mean * 10) / 10,
      p95: percentile(sorted, 0.95),
      max: sorted.at(-1) ?? 0,
    },
    rosterBytesPerSecond: Math.round(rosterPerSecond),
    joinBytes: { keyframe: joinKeyframe, roster: joinRoster, motion: joinMotion },
    resyncsPerSecond,
    motionBytesPerSecond: Math.round(motionPerSecond),
    resyncBytes: colyseusMessageBytes('RESYNC', { type: 'RESYNC' }),
    bytesPerSecond: Math.round(bytesPerSecond),
    kbps: Math.round((bytesPerSecond * 8) / 100) / 10,
    fullSnapshotMsgpackBytes: full,
  };
}
