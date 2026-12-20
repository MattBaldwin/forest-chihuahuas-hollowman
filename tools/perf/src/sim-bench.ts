/**
 * Node-side sim measurements (#156): the authority's tick time with a full room, and the size of
 * the snapshot each client receives on the wire (msgpack, as Colyseus sends it).
 *
 * The room: 10 players driven by the same scripted inputs as single player's bots, in the world
 * generated from single player's seed. Chihuahuas have no sim entity yet; when they get one, this
 * room should add 4 per player (bible: max 4 per party) so the gate covers them.
 */
import { MAX_PLAYERS, SERVER_TICK_HZ, fullSnapshotMessage } from '@fch/protocol';
import { loadGameContent, worldContent } from '@fch/content';
import { TickProfiler, createSim, initSim } from '@fch/sim';
import { generateWorld } from '@fch/worldgen';
import { pack } from 'msgpackr';
import { botInput } from '../../../apps/client/src/scenes/test-bots';
import { SINGLE_PLAYER_SEED } from '../../../apps/client/src/net/single-player-seed';

export interface SimBenchResult {
  players: number;
  /** Chihuahua entities in the room (0 until the sim has them). */
  chihuahuas: number;
  warmupTicks: number;
  ticks: number;
  tickMs: { mean: number; p50: number; p95: number; max: number };
  systems: Record<string, number>;
  worldgenMs: number;
  /** Bytes of one client's SNAPSHOT message, msgpack-encoded, at the end of the run. */
  snapshotBytes: number;
  /** `snapshotBytes` × the tick rate: what each client receives per second. */
  snapshotBytesPerSecond: number;
}

const r3 = (v: number) => Math.round(v * 1000) / 1000;

export async function runSimBench(
  opts: { warmup?: number; ticks?: number } = {},
): Promise<SimBenchResult> {
  const warmupTicks = opts.warmup ?? 200;
  const ticks = opts.ticks ?? SERVER_TICK_HZ * 60;
  await initSim();
  const t0 = performance.now();
  const world = generateWorld({ seed: SINGLE_PLAYER_SEED, ...worldContent(loadGameContent()) });
  const worldgenMs = performance.now() - t0;
  const profiler = new TickProfiler(() => performance.now(), ticks);
  const sim = createSim({ seed: SINGLE_PLAYER_SEED, mode: 'MULTIPLAYER', world, profiler });
  const players = MAX_PLAYERS;
  for (let p = 0; p < players; p++) sim.addPlayer(`p${p}`, { displayName: `P${p}` });
  const run = (n: number) => {
    for (let i = 0; i < n; i++) {
      const tick = sim.tick + 1;
      for (let p = 0; p < players; p++) sim.applyInput(`p${p}`, botInput(p + 1, tick, tick));
      sim.tickOnce();
      sim.events.drain();
    }
  };
  run(warmupTicks);
  profiler.reset();
  // Measure each tick (raw values too, for the percentiles).
  run(ticks);
  const s = profiler.summary();
  const snapshot = fullSnapshotMessage(sim.snapshot(), sim.lastProcessedInput('p0'));
  const snapshotBytes = pack(snapshot).length;
  sim.dispose();
  return {
    players,
    chihuahuas: 0,
    warmupTicks,
    ticks: s.ticks,
    tickMs: { mean: r3(s.mean), p50: r3(s.p50), p95: r3(s.p95), max: r3(s.max) },
    systems: Object.fromEntries(s.systems.map((x) => [x.name, r3(x.mean)])),
    worldgenMs: Math.round(worldgenMs),
    snapshotBytes,
    snapshotBytesPerSecond: snapshotBytes * SERVER_TICK_HZ,
  };
}
