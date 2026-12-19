# ADR 0006: Single player runs the sim in a reusable Web Worker

- Status: accepted
- Date: 2026-12-19
- Issue: #18

## Context

Single player must reuse every system, share the multiplayer client code path except the
transport, and work offline once the page has loaded.

## Decision

- **`LocalGameHost`** (`apps/client/src/net/local-host.ts`) is the single-player authority:
  - It owns a sim and ticks it on a timer at the server rate.
  - It speaks the same `@fch/protocol` messages as the Colyseus room: `WELCOME`, `SNAPSHOT`
    with acks, `EVENTS` and `INTENT_RESULT`.
  - It sanitizes inputs exactly like the room.
- **The worker:** `net/worker/sim.worker.ts` is an ES module worker built by Vite's worker
  pipeline (`worker.format: 'es'`). It hosts the `LocalGameHost`, and it loads the sim and the
  physics WASM as soon as it starts.
- **`WorkerTransport`** implements `GameTransport` over `postMessage`.
  - Lifecycle messages (`START` / `STOP`) and protocol messages travel in a small envelope that
    carries a game id.
  - The worker is **reused** for the next game: it is stopped and returned to a pool, not
    terminated. The game id makes late messages from a finished game harmless.
- **Offline readiness:** shortly after boot the client:
  - spawns the sim worker,
  - preloads the main-thread sim for prediction,
  - preloads the transport chunk,
  - loads every font face,
  - and pins the game scene's assets.
    After that, Single Player needs no network, including on a second and later game.
- **`LocalTransport` (main-thread sim, #16) is removed.**

## Consequences

- The main thread still loads `@fch/sim`, but only for local-player prediction, the same as in
  multiplayer.
- Single player is still the test scene (local player plus scripted bots in the test arena) until
  worldgen and the real single-player setup land.
- Offline means after load. A cold start offline would need a service worker, which is out of
  scope here.
