# ADR 0003: Game codes are Colyseus room ids

- Status: accepted
- Date: 2026-12-19
- Issue: #15

## Context

Players share games with a 6-character code (bible Non-Negotiable #6). A code has to resolve to
exactly one live room. It has to be case-insensitive, and it must never collide with an active
room. An 11th player must be rejected with a clear `ROOM_FULL`, and unknown codes with
`INVALID_CODE`.

## Decision

- **The room id is the code.** `GameRoom.onCreate` allocates a code and assigns it to
  `this.roomId`. A code then resolves to its room with a plain id lookup, and no separate
  code→room map has to be kept in sync or cleaned up.
- **Allocation:** codes come from `node:crypto`. Codes are not part of the deterministic sim, so
  the seeded RNG is not needed here. A candidate is rejected if the matchmaker already lists it,
  or if this process has handed it to a room that is still live. The second check closes the race
  where two rooms are created at once. Codes are released when the room is disposed.
- **Private rooms:** each room is private, so Colyseus `join`/`joinOrCreate` can never place a
  player into a random game. A code is always required.
- **HTTP endpoints:** `POST /games` hosts and `POST /games/:code/join` joins. They wrap the
  matchmaker so that code normalization (`parseGameCode`) and error mapping to protocol
  `ErrorCode`s happen on the server. They return a standard Colyseus seat reservation that the
  client consumes.
- **Defence in depth:**
  - `maxClients = MAX_PLAYERS` caps the room for Colyseus' own routes as well.
  - A static `onAuth` rejects a protocol version mismatch before any seat is reserved.
- **Room seed:** 64 random bits (hex), generated per room and sent in `WELCOME`. All sim RNG
  streams fork from it.

## Consequences

- With several server processes, the "already listed" check goes through the shared matchmaker
  driver. Codes are 31^6 ≈ 887M, so cross-process races are negligible. A failed `create` would
  surface as `INTERNAL`.
- Reconnection (a later issue) keeps using the room id and needs no extra lookup.
