# ADR 0090: The AI's grid around camp is built while loading

- Status: accepted
- Issue: #377

## Context

The AI's walkable grid is built lazily, in 32 m square chunks, the first time an enemy asks about a
cell in one (#44). The first creatures of a game (a wild chihuahua at once, then zone creatures and
the night's wave) all need the ground around camp, so their first tick built several chunks at
about 4–6 ms each on a desktop core. In the `perf:check` night room that tick was 39–56 ms, 30–40 ms
of it grid. In single player it was about 8 ms, 4–5 ms of it grid. A phone runs the single-player
sim in a worker several times slower, so it showed as a hitch in the first seconds.

## Decision

- `NavGrid.buildAround(x, z, radius)` builds every chunk reaching within `radius` of a point, one
  per step of a generator, nearest first. It skips chunks already built.
- `Sim.prebuildNav()` drives it around the campfire, out to the night wave's farthest spawn
  (`maxFromCamp`, 80 m) plus `navPrebuildMargin` (16 m, agent's choice): 40 chunks. It builds
  nothing in a game where no creature the AI drives can come (no enemy spawns, night wave or wild
  chihuahuas).
- The loaders drive it before the first tick:
  - the server room in slices, like the static colliders (#149), so the rooms already on its
    thread keep ticking;
  - single player in its worker, while the loading screen is still up.
- The grid stays lazy beyond. A chunk is a pure function of the world, so a prebuilt chunk is
  exactly the lazily built one, and a game plays the same either way. Tests check both.

## Consequences

- The first spawn tick builds no grid: 39–40 ms → 7.3 ms in the night room, about 8 → 3–4 ms in
  single player, on a desktop core.
- Loading takes about 110–140 ms longer on a desktop core (40 chunks). On a phone it is several
  times that, inside the loading screen, where a hitch matters less than in play.
- The first tick of a sim (about 11–12 ms here) is now the first second's worst tick. That cost is
  the first run of every system and has nothing to do with the grid; it is left as it is.
- Rejected: building the grid inside `createSim`. It would block a server's thread with no chance
  to yield.
