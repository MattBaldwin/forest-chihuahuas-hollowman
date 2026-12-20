/**
 * Network measurements (#159, ADR 0027): what each client of a full room receives per second.
 *
 * The room: 10 players driven by single player's scripted bot inputs in single player's world,
 * plus 4 chihuahuas per player. Chihuahuas have no sim entity yet, so they are added to each
 * tick's world snapshot here, trotting in a loose ring around their owner exactly as the
 * benchmark's stand-ins do (`apps/client/src/engine/perf/bench.ts`). When they get sim entities,
 * use those instead.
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
  wireFrame,
  type EntityState,
  type InterestPolicy,
  type WorldSnapshot,
} from '@fch/protocol';
import { loadGameContent, worldContent } from '@fch/content';
import { createSim, initSim, type Sim } from '@fch/sim';
import { generateWorld, type WorldData } from '@fch/worldgen';
import { pack } from 'msgpackr';
import { botInput } from '../../../apps/client/src/scenes/test-bots';
import { SINGLE_PLAYER_SEED } from '../../../apps/client/src/net/single-player-seed';

/**
 * Bytes Colyseus adds to a bytes message: its message code and the type string `SNAPSHOT`
 * (msgpack: 1 + 8). WebSocket framing is not counted, as before (#156).
 */
export const COLYSEUS_BYTES_HEADER = 10;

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
  interest?: InterestPolicy;
  /** Reuse a generated world (tests run several benches). */
  world?: WorldData;
}

export interface NetBenchResult {
  players: number;
  chihuahuas: number;
  rttMs: number;
  ticks: number;
  /** Per-client snapshot message sizes over the run (payload + Colyseus header), in bytes. */
  snapshotBytes: { mean: number; p95: number; max: number };
  /** Roster messages over the run, per client per second (diffs; 0 when nobody changes). */
  rosterBytesPerSecond: number;
  /** The first message a client gets: a keyframe, plus the full roster. */
  joinBytes: { keyframe: number; roster: number };
  /** Average downstream per client: snapshots and roster, bytes per second. */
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
  const oneWay = Math.round(rttMs / 2 / TICK_MS);
  await initSim();
  const world = opts.world ?? benchWorld();
  const sim: Sim = createSim({ seed: SINGLE_PLAYER_SEED, mode: 'MULTIPLAYER', world });
  const players = MAX_PLAYERS;
  const ids: number[] = [];
  for (let p = 0; p < players; p++) ids.push(sim.addPlayer(`p${p}`, { displayName: `P${p}` }));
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
  let joinKeyframe = 0;
  let snapshot = addChihuahuas(sim.snapshot(), perPlayer);
  roster.update(snapshot);
  const joinRoster = pack(roster.full()).length;

  for (let i = 0; i <= ticks; i++) {
    if (i > 0) {
      step();
      snapshot = addChihuahuas(sim.snapshot(), perPlayer);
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
  const bytesPerSecond = mean * SERVER_TICK_HZ + rosterPerSecond;
  return {
    players,
    chihuahuas: players * perPlayer,
    rttMs,
    ticks,
    snapshotBytes: {
      mean: Math.round(mean * 10) / 10,
      p95: percentile(sorted, 0.95),
      max: sorted.at(-1) ?? 0,
    },
    rosterBytesPerSecond: Math.round(rosterPerSecond),
    joinBytes: { keyframe: joinKeyframe, roster: joinRoster },
    bytesPerSecond: Math.round(bytesPerSecond),
    kbps: Math.round((bytesPerSecond * 8) / 100) / 10,
    fullSnapshotMsgpackBytes: full,
  };
}
