# ADR 0008: The lobby is sim rules plus one connection shared by two scenes

- Status: accepted
- Date: 2026-12-19
- Issue: #20

## Context

Multiplayer games start in a lobby: players gather, ready up and the host picks settings, then
everyone enters the game. Lobby outcomes (who hosts, whether the game may start, whether late
join is open) are authoritative decisions, and the connection must survive the move from the
lobby screen into the game.

## Decision

- **Rules in `@fch/sim`:** `Lobby` (`packages/sim/src/lobby.ts`) is pure state.
  - It covers membership in join order, host succession and ready flags.
  - Host-only settings: session length, difficulty and late join. Every patch is sanitized.
  - It owns the start rule: the host starts, and at least one player must be ready.
  - Late join (`lateJoinOpen`) is open in the lobby. After the start it is open only if the host
    allows it, and only until the end of Night 2 (`DEFAULT_LATE_JOIN_UNTIL_NIGHT`).
  - The room feeds it joins, drops and intents, and broadcasts its `state()` as a `LOBBY`
    message whenever `version` changes.
- **Protocol (additive):**
  - New types: `LobbyState`, `LobbySettings`, `Difficulty` and the `LOBBY` server message.
  - New intents: `UPDATE_LOBBY_SETTINGS` and `START_GAME`, alongside the existing `SET_READY`.
  - Refusals come back as `INTENT_RESULT` reasons: `NOT_HOST`, `NO_PLAYERS_READY` and
    `ALREADY_STARTED`.
- **Server:** the room steps the sim only once the game has started, and ignores input before
  that. Whether the room accepts new players is published in the room listing's metadata, so
  `POST /games/:code/join` can answer `LATE_JOIN_CLOSED` (409) without reserving a seat. `onJoin`
  checks again, which covers races and direct joins.
- **Client:**
  - The connection lives in `net/active-game.ts`, not in a scene.
  - The LOBBY scene opens it: host, join, or resume after a reload.
  - When the lobby reports `IN_GAME`, the LOBBY scene moves to the GAME scene with
    `{ attach: true }`. The GAME scene adopts the connection instead of opening a new one.
  - Leaving either scene for anything else closes the connection.
  - A player joining a started game passes straight through the lobby.
  - While in the lobby, the URL is the share link `/join/{CODE}`. A reload there resumes the seat
    (#19).
- **Display name:** a "Your name" field on the main menu, kept with the other settings in
  `localStorage`. The server trims and length-limits it; an empty name becomes the default.

## Consequences

- Later issues read `LobbySettings` (session length, difficulty) when they build the session.
  Today nothing reads them, and difficulty tuning is not defined yet.
- The day/night cycle does not exist yet, so the room's progress stays at Day 1 and late join
  stays open while the host allows it. When the phase system lands, it calls
  `lobby.setProgress()` each phase change.
