/**
 * Main-thread cost of one frame that finds a 100-snapshot backlog (#179), against a real
 * generated world and the real predictor. Each run: a session whose predictor has 40 inputs
 * pending receives 100 queued snapshots, then runs its frame's reconciliation. Prints the median
 * and p95 milliseconds per frame.
 *
 * Run with `pnpm --filter @fch/client reconcile:bench`. On a tree from before #179 (no
 * `reconcilePending`), each snapshot reconciles as it arrives, which gives the "before" number.
 */
import { worldColliders } from '@fch/worldgen';
import {
  DEFAULT_APPEARANCE,
  INPUT_BUTTON,
  PROTOCOL_VERSION,
  fromWire,
  toWire,
  type EntityState,
  type InputCommand,
  type SnapshotMessage,
} from '@fch/protocol';
import { createSim, initSim, Predictor, type PlayerMotionState } from '@fch/sim';
import { Emitter } from '../src/net/emitter';
import { GameSession } from '../src/net/game-session';
import type { GameTransport } from '../src/net/transport';
import { resetGameState } from '../src/state/game-store';
import { worldForSeed } from '../src/world';

const SEED = process.argv[2] ?? 'reconcile-bench';
const RUNS = Number(process.argv[3] ?? 40);
const BACKLOG = 100;
const SENT = 80; // the newest 40 stay pending (MAX_PENDING_INPUTS)

await initSim();
const world = worldForSeed(SEED);
const staticWorld = worldColliders(world);
// Where the authority spawns a player on this world.
const spawnSim = createSim({ seed: SEED, mode: 'MULTIPLAYER', world });
spawnSim.addPlayer('me', { displayName: 'Me' });
const spawn = spawnSim.getPlayerMotion('me') as PlayerMotionState;
spawnSim.dispose();

function input(seq: number): InputCommand {
  return {
    seq,
    tick: seq,
    moveX: seq % 10 < 5 ? 0 : 1,
    moveY: 1,
    yaw: spawn.yaw + seq * 0.03,
    pitch: 0,
    buttons: seq % 15 === 0 ? INPUT_BUTTON.JUMP : 0,
  };
}

// The authority's state after each input (the same code, so predictions agree, as they mostly do).
const authority = new Predictor({ staticWorld }, spawn);
const states: PlayerMotionState[] = [authority.state];
for (let seq = 1; seq <= SENT; seq++) states.push(authority.predict(input(seq)));
authority.dispose();

const identity = { playerId: 'me', displayName: 'Me', appearance: DEFAULT_APPEARANCE };
function entity(s: PlayerMotionState, tick: number): EntityState {
  const e: EntityState = {
    kind: 'PLAYER',
    transform: { x: s.x, y: s.y, z: s.z, yaw: s.yaw },
    velocity: { x: s.vx, y: s.vy, z: s.vz },
    player: {
      ...identity,
      pitch: s.pitch,
      grounded: s.grounded,
      movement: s.mode,
      connected: true,
      stamina: s.stamina,
    },
  };
  return fromWire(toWire(e, tick), identity);
}
function snapshot(tick: number, ack: number): SnapshotMessage {
  return {
    type: 'SNAPSHOT',
    tick,
    timeMs: tick * 50,
    phase: 'DAY',
    baseTick: null,
    ack,
    entities: { 1: entity(states[ack] as PlayerMotionState, tick) },
    removed: [],
  };
}
// Acks climb from 40 to 49 across the backlog: each reconcile replays 31 to 40 inputs.
const backlog = Array.from({ length: BACKLOG }, (_, k) =>
  snapshot(2 + k, SENT / 2 + Math.floor((k * 10) / BACKLOG)),
);

async function oneRun(): Promise<number> {
  const snapshots = new Emitter<SnapshotMessage>();
  const transport = {
    connect: async () => ({
      type: 'WELCOME' as const,
      protocolVersion: PROTOCOL_VERSION,
      playerId: 'me',
      entityId: 1,
      mode: 'MULTIPLAYER' as const,
      code: 'ABCDEF',
      seed: SEED,
      tick: 0,
    }),
    sendInput() {},
    sendIntent: () => 0,
    onSnapshot: (h: (m: SnapshotMessage) => void) => snapshots.on(h),
    onEvent: () => () => {},
    onIntentResult: () => () => {},
    onConnectionChange: () => () => {},
    onLobby: () => () => {},
    onDisconnect: () => () => {},
    disconnect() {},
    requestResync() {},
  };
  const session = new GameSession(transport as unknown as GameTransport, {
    interpolationDelayMs: 100,
    now: () => 0,
  });
  await session.start();
  session.enablePrediction((s) => new Predictor({ staticWorld }, s));
  const spawnMotion = { ...spawn };
  snapshots.emit({ ...snapshot(1, 0), motion: spawnMotion });
  const frame = (session as { reconcilePending?: () => void }).reconcilePending?.bind(session);
  frame?.();
  for (let seq = 1; seq <= SENT; seq++) session.sendInput(input(seq));

  // The measured frame: the backlog is delivered, then the frame reconciles.
  const start = performance.now();
  for (const m of backlog) snapshots.emit(m);
  frame?.();
  const ms = performance.now() - start;
  session.stop();
  resetGameState();
  return ms;
}

for (let i = 0; i < 3; i++) await oneRun(); // warm up the JIT
const times: number[] = [];
for (let i = 0; i < RUNS; i++) times.push(await oneRun());
times.sort((a, b) => a - b);
const at = (q: number) => times[Math.min(times.length - 1, Math.floor(q * times.length))] as number;
const mode =
  'reconcilePending' in GameSession.prototype ? 'coalesced (#179)' : 'one reconcile per snapshot';
console.log(
  `${mode}: ${BACKLOG}-snapshot backlog, ${RUNS} runs: median ${at(0.5).toFixed(2)} ms, ` +
    `p95 ${at(0.95).toFixed(2)} ms per frame`,
);
