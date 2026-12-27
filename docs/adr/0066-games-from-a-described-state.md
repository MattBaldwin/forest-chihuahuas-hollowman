# ADR 0066: Games start from a described state, through the normal rules

- Status: accepted
- Date: 2026-12-25
- Issue: #306
- Related: #88 (single-player saves), ADR 0063 (shared camp stash)

## Context

The owner wants to play a slice of the game (explore, fight, build a crew) at three stages
without first playing up to them. Later, single-player saves (#88) will need to restore a game
in progress. Both are "start a game that is already some way along."

The quick way would be to write the state straight into components: set the level, put items in
equipment slots, fill the stash array. That skips the rules that keep them consistent: a level
grants perks, gear changes stats and the moveset, a two-handed weapon empties the off hand, and
items stack. A game built that way would differ from one a player reached, and every new system
would need its own shortcut.

## Decision

- **One path:** `createSim({ start: GameStartState })`. `GameStartState` is plain JSON: the day
  and phase, the stash, and per player their XP, gear, pack, flashlight charge and place. Every
  field is optional and defaults to a new game. Fields are only ever added.
- **Through the rules:**
  - XP is awarded with a new `START` source, so levels, level-up events and perks follow.
  - Gear is given, then put on with the `EQUIP` intent.
  - Items are given as pickups are.
  - The stash fills through a new `put` (reason `ADDED`), stacked as a deposit would be.
  - The flashlight's charge is set through its resource pool.
  - A state that can't be applied whole throws, so nothing is quietly dropped.
- **Placement:** a player starting out in the world stands on a trail point in the zone's ring
  or by the landmark. The point must be dry, gentle (rise over run ≤ 0.4), in bounds, and have
  nothing standing on it within 0.6 m (the top static hit equals the terrain). Worldgen keeps
  trails clear and runs them from camp through every ring, so the spot is reachable. The choice
  is deterministic.
- **Test starts:**
  - A `start-scenario` content type describes a start. `startStateForScenario` turns one into a
    `GameStartState`, and content validation rejects scenarios the rules can't build.
  - Only the single-player worker reads one, and only in builds with the test kit.
  - The menu entry is constant-folded out of production builds, and `check-bundle.mjs` fails a
    build that still has it.
  - The game server never takes a start from a client: `validateJoinOptions` keeps only known
    fields.
- **Saves (#88)** can build a `GameStartState` from a saved game and use the same path.

## Consequences

- A system that a player builds up over a game (crafting, the party, camp tiers, the Mark,
  discoveries) adds an optional field to the start state and applies it through its own actions.
  `docs/process/start-scenarios.md` says how.
- A started game raises its events like any other. The single-player host drains them before
  its first sync, so the client sees only the synced state, not a burst of "+6670 XP" toasts.
- `From scratch` is tested to equal a new game exactly: the same snapshot, the same events, and
  the same state 100 ticks in.
