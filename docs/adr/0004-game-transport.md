# ADR 0004: GameTransport, entity mirror and snapshot interpolation

- Status: accepted
- Date: 2026-12-19
- Issue: #16

## Context

Single player (sim in a Web Worker) and multiplayer (Colyseus room) must share every client
system (bible: Transport abstraction). Remote entities must move smoothly at 20 Hz snapshots, and
the design has to leave room for prediction (#17) and delta snapshots later.

## Decision

- **`GameTransport` interface** in `apps/client/src/net/transport.ts`:
  - `connect` resolves with `WELCOME`.
  - `sendInput` and `sendIntent` send to the authority.
  - `onSnapshot`, `onEvent`, `onIntentResult` and `onDisconnect` deliver what comes back.
  - `disconnect` ends the session.
  - Messages are the `@fch/protocol` types in both directions.
  - Failures are `TransportError`s carrying a protocol `ErrorCode`. Two client-side codes were
    added: `SERVER_UNREACHABLE` and `DISCONNECTED`.
- **Implementations:**
  - `ColyseusTransport`: HTTP host/join by code, then a Colyseus room.
  - `LocalTransport`: the sim on the main thread. #18 replaces it with a worker transport.
  - `SimulatedNetworkTransport`: a dev-only decorator. It adds latency and jitter in each
    direction while keeping messages in order, as WebSockets over TCP do. It drops only inputs
    and snapshots.
  - Transports are dynamically imported, so the menu bundle stays free of the SDK and the sim.
- **`GameSession`** sits above the transport and does three jobs:
  - It feeds snapshots into the **`EntityMirror`**, which applies full and delta snapshots and
    keeps a per-entity transform history.
  - It publishes state to the UI store and binds the intent sink.
  - It sends inputs through **`InputSender`**. Every message carries the newest unacknowledged
    commands, up to `MAX_INPUTS_PER_MESSAGE`, so a lost message is covered by the next. The sim
    ignores sequence numbers it has already applied.
- **Interpolation:**
  - **`ServerClock`** estimates server time from snapshot arrivals. It ratchets up to the
    least-delayed arrival and otherwise drifts down slowly.
  - Entities are drawn `INTERPOLATION_DELAY_MS` (100 ms, two ticks) behind that estimate.
  - The simulator's jitter is added to the delay when it is active.
  - The local transport uses one tick, because it has no network.
- **Server:**
  - The room sends each client a full `SNAPSHOT` after every tick, with that client's `ack`.
  - Snapshots go through a per-client `SnapshotEncoder`. Today that is `FullSnapshotEncoder`. A
    delta encoder can replace it without changing the room or the client, because the mirror
    already applies deltas.
- **Shared arena:** the placeholder test arena (`@fch/sim/test-arena`) is used by the server room,
  the local transport and the renderer, so collision and visuals agree until worldgen lands.

## Consequences

- The local player is still drawn from snapshots (delayed). #17 adds prediction on top of
  `GameSession.inputs.pending`.
- Full snapshots cost about 1 kB per client per tick with 10 players, which is fine for now.
  Delta encoding is a drop-in when content grows.
- Host and Join go straight into the game until the lobby (#20) sits in between. The HUD shows
  the game code meanwhile.
