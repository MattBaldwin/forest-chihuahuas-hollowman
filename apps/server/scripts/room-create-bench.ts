/**
 * How much hosting a game stalls the other rooms on the same process (#149).
 *
 * Starts the server in-process, then hosts `--rooms` games one after another over HTTP while a
 * 20 Hz interval (the same timer every room's `setSimulationInterval` uses) records the gap
 * between its ticks. A room on this process ticks exactly when that interval does, so the worst
 * gap is the worst stall another room sees. Prints JSON.
 *
 *   pnpm --filter @fch/server exec tsx scripts/room-create-bench.ts --rooms=5
 */
import { Writable } from 'node:stream';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { HOST_GAME_PATH, PROTOCOL_VERSION, TICK_MS, type JoinGameOptions } from '@fch/protocol';
import { createGameServer } from '../src/app';
import { loadConfig } from '../src/config';
import { createLogger } from '../src/logger';
import { GameRoom, type RoomCreatedReport } from '../src/rooms/game-room';
import { serverWorldVersion } from '../src/world';

const arg = (name: string, fallback: number) =>
  Number(process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? fallback);
const ROOMS = arg('rooms', 5);

const quiet = new Writable({ write: (_c, _e, done) => done() });
const server = createGameServer(
  loadConfig({ PORT: '0', HOST: '127.0.0.1', LOG_LEVEL: 'silent' }),
  createLogger('silent', quiet),
);
const created: RoomCreatedReport[] = [];
GameRoom.createdReporter = (r) => created.push(r);
const port = await server.listen();
const host = () =>
  fetch(`http://127.0.0.1:${port}${HOST_GAME_PATH}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      displayName: 'Bench',
      protocolVersion: PROTOCOL_VERSION,
      ...serverWorldVersion(),
    } satisfies JoinGameOptions),
  }).then(async (r) => {
    if (!r.ok) throw new Error(`host failed: ${r.status} ${await r.text()}`);
  });

// Warm up: content validation, Rapier init and the JIT, so the measured rooms are steady state.
await host();
await new Promise((r) => setTimeout(r, 500));
created.length = 0;

const gaps: number[] = [];
let last = performance.now();
const ticker = setInterval(() => {
  const now = performance.now();
  gaps.push(now - last);
  last = now;
}, TICK_MS);
const loop = monitorEventLoopDelay({ resolution: 5 });
loop.enable();
await new Promise((r) => setTimeout(r, 250));
const started = performance.now();
for (let i = 0; i < ROOMS; i++) await host();
const elapsed = performance.now() - started;
await new Promise((r) => setTimeout(r, 250));
clearInterval(ticker);
loop.disable();

const sorted = [...gaps].sort((a, b) => a - b);
const pct = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]!;
const round = (v: number) => Math.round(v * 10) / 10;
console.log(
  JSON.stringify(
    {
      rooms: ROOMS,
      hostMsMean: round(elapsed / ROOMS),
      worldgenMs: created.map((r) => r.worldgenMs),
      createMs: created.map((r) => r.createMs),
      tick: {
        intervalMs: TICK_MS,
        samples: gaps.length,
        p50: round(pct(0.5)),
        p95: round(pct(0.95)),
        max: round(sorted[sorted.length - 1]!),
        over75ms: gaps.filter((g) => g > TICK_MS * 1.5).length,
      },
      eventLoopDelayMaxMs: round(loop.max / 1e6),
    },
    null,
    2,
  ),
);
await server.shutdown();
process.exit(0);
