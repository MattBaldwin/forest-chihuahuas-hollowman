# 0094: Developer console commands are intents the authority runs in dev mode

- Status: accepted
- Issue: #30

## Context

Building and testing later systems needs a console: jump to night, move to a spot, read the
seed. Clients never decide an authoritative outcome (bible Non-Negotiable #3), so a console that
changed the game on the client alone would be wrong in multiplayer and would let a modified
client cheat in any game.

## Decision

- **A command is an intent.** The console sends `DEV_COMMAND { name, args }` (`@fch/protocol`,
  `dev.ts`) through the transport like any other intent. The authority (the server's room, or the
  single-player worker) runs it in the sim, and answers the player who typed it with a private
  `DEV_OUTPUT` event. The console prints only what the authority says.
- **Dev mode is the authority's.** `SimOptions.devMode` turns commands on for one game. Off,
  every command is refused with `DEV_MODE_OFF`, whatever the client sends. The server sets it from
  `DEV_MODE=on` (default off, warned in the log). Single player sets it in builds that have the
  console.
- **Commands are registered, not listed in a system.** Each command is a `DevCommand` (name,
  usage, summary, `run`) in its own file under `packages/sim/src/dev/commands/`. It acts only
  through `DevContext`, so it works the same on the server and in the worker. The built-ins are
  `help`, `phase [set PHASE]`, `tp <x> <z>` and `seed`. A later system adds its own with
  `sim.devCommands.register(...)` (spawn, force twist, scare tension) and changes no console code.
- **The client side is development builds only.** `DEV_CONSOLE` is on in development and test
  builds (`DEBUG_HANDLES`) or with `VITE_DEV_CONSOLE=on`. The console and overlay are a lazy chunk
  that a deployed build never fetches. The console key is `` ` ``, which also releases the
  pointer, so typing never moves the player.
- **The debug overlay reads, never writes.** It shows position, zone, phase, tick, entity counts
  by kind, and network rates (plus inputs waiting for an acknowledgement). Everything comes from
  the client's own state (`gameStore`, the net meter), with the zone from the scene's ring map.

## Consequences

- One code path for single player and multiplayer, so a command tested in single player behaves
  the same on a dev server.
- A public server stays safe by default: `DEV_MODE` must be turned on deliberately, and a
  modified client gains nothing from sending `DEV_COMMAND` without it.
- `DEV_OUTPUT` is free text for people, not a contract: tests may read it, game code must not.
