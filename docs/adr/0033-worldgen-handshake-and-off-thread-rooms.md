# ADR 0033: World version handshake, and room worlds built off the room thread

- Status: accepted (agent's choice, within #149)
- Issue: #149
- Related: ADR 0015 (worldgen terrain), ADR 0022 (performance budgets), ADR 0025 (off-thread
  world on the client), ADR 0027 (wire format and `VERSION_MISMATCH`), bible Non-Negotiables 7, 9
  and 11

## Context

Clients never receive the world: they rebuild it from `WELCOME.seed`. That is only correct if the
client and the server run the same generator on the same content. The join handshake compared
only `PROTOCOL_VERSION`, so a client with other zone numbers (a stale cached build, a deploy in
progress) would have joined and silently desynced: different ground, colliders and trees.

On the server, `GameRoom.onCreate` called `generateWorld` on the thread that ticks every room.
Measured with `apps/server/scripts/room-create-bench.ts` (5 rooms hosted in a row on a 4-core
container): worldgen took 0.66–0.99 s, and the worst gap in a 20 Hz timer on the same thread was
1.17 s. Every other room on the process froze for about a second each time a game was hosted.
Building the new sim's static colliders in Rapier took another 40–70 ms (more on the first room).

## Decision

1. **The handshake carries the world version.**
   - `@fch/worldgen` exports `worldVersion(content)`: `WORLDGEN_VERSION` plus `worldContentHash`, a
     64-bit hash (two FNV-1a passes, 16 hex digits) of the canonical JSON (sorted keys) of
     everything `generateWorld` reads: zones, tree species, ground cover, POIs, POI parts and
     landmarks. It hashes all of that content, not only the zones, because all of it shapes the
     world. Any change to it, even one worldgen ignores, changes the hash. That is fine because a
     client and a server built from the same commit always match.
   - `JoinGameOptions` gains `worldgenVersion` and `worldContentHash` (additive). The server
     rejects a host or join whose values differ with `VERSION_MISMATCH` (426, "Your game is out of
     date. Refresh the page to update."), in `validateJoinOptions`, which runs at the HTTP
     endpoints, in `onAuth` and in `onJoin`.
   - `WelcomeMessage` gains the same two fields (optional, because single player's worker is part
     of the same build and leaves them out). The multiplayer client checks them on every WELCOME,
     which also covers a seat resumed after a reload. A mismatch ends the game with
     `VERSION_MISMATCH`.
   - The cross-engine test checks that a browser page computes the same hash as Node.
2. **Room worlds are generated on a worker thread.** `WorldgenPool` (`apps/server/src/worldgen/`)
   runs `roomWorld(seed)` on `node:worker_threads`.
   - It uses one worker per core minus one (for the ticks), at least 1 and at most 2.
   - Workers start with the server (`warm()`), validate the content once, take one job at a time,
     and are replaced if they crash or take longer than 60 s.
   - The reply transfers the world's typed-array buffers instead of copying them. The rest is a
     structured clone of about 3.5 MB, which takes 2–4 ms to receive.
   - `GameRoom.worldFor` now returns `WorldData | Promise<WorldData>`. Its default is
     `roomWorldOffThread`. Tests still swap in a cheap synchronous world (#186).
   - From source (tsx, Vitest), the worker is `worker.ts` loaded with tsx's loader. The production
     bundle emits it as `dist/worldgen-worker.js` next to `main.js`.
   - Worldgen stays deterministic, so a world built on a worker is bit-identical to one built on
     the main thread or in a browser.
3. **Terrain queries and static colliders are built in slices.**
   - `@fch/sim` gains `buildStaticPhysics(world)` (additive). It is a step generator: the terrain
     queries (`TerrainQueries`, whose feature index takes 20–30 ms), then one Rapier collider per
     step. These are the same colliders, in the same order, that `createSim` builds itself.
     `createSim` takes the result as `staticPhysics`.
   - The sim never reads a clock (lint forbids it). The server drives the generator with
     `runInSlices` (`apps/server/src/worldgen/slices.ts`), yielding with `setImmediate` whenever a
     slice has run 12.5 ms (a quarter of a tick).
4. **No pre-generated pool.** A spare world per process would hide the about 0.7 s a host waits for
   worldgen, but it would cost about 20 MB of heap per spare and a seed chosen before the room
   exists. The host already waits that long behind a loading screen, so this is not worth it now.

## Consequences

- With the same benchmark after the change (5 rooms), the worst gap in the 20 Hz timer was 68 ms
  (p95 59 ms), and no tick came later than 75 ms. Runs with 8 rooms showed at most one gap of
  77–95 ms per run. The longest event-loop stalls (47–57 ms) are mostly garbage collection, which
  grows with the worlds the process holds. Hosting takes as long as before (about 0.7–0.8 s).
- A worker uses about one core while it generates. On a one-core host it shares the core with the
  ticks, and the OS scheduler, not our code, interleaves them.
- Any change to world content, or to `WORLDGEN_VERSION`, locks out clients from other builds until
  they reload. This is intended.
- The room's `"room created"` log keeps `worldgenMs` and `createMs`. Both are now wall time, mostly
  spent waiting on the worker.
- Client worldgen was already off the main thread (ADR 0025): the world worker builds the rendered
  world in both modes, and the sim worker builds single player's authoritative world. A test
  (`apps/client/tests/off-thread-worldgen.test.ts`) walks the page's import graph and fails if
  anything the page loads generates a world.
