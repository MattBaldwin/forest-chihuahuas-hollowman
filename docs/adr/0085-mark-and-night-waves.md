# 0085: Mark is read from the AI, and the night's wave comes from the room's total

- Status: accepted
- Issue: #51 (Mark system and night convergence spawner; builds on ADR 0083's fire, #46's
  spawner and #45's AI runtime)

## Context

The bible: "hostile daytime encounters raise a player's Mark; at night, marked enemies converge on
camp. More Mark means a harder night and better rewards", "enemies angered by day show up at camp
that night", and Mark carries over on a team wipe. The AI has no events for a chase starting or
ending. The loot roller already had a `perMark` hook (0 until Mark exists), and progression already
paid more for night kills outside firelight. There is no HUD for Mark yet.

## Decision

**Off until the HUD shows it.** A session-preset switch `nightWaves`, off in every preset
(`SimOptions.nightWavesOn`, `?nightwaves=on` in test-kit builds). Off, the sim has no Mark and no
wave, as before. On, Mark exists as events only: `MARK_CHANGED` (private to its player) and
`DUSK_SUMMARY` (to everyone: each player's Mark, the room's total, tonight's wave size and the kinds
coming). The wave needs `enemySpawns`. Without it the summary carries `waveOff: 'ENEMY_SPAWNS_OFF'`
and a wave of 0.

**Mark watches the AI; it changes nothing in it.** The `mark` system (GAMEPLAY 56, after the AI and
the fire) reads every enemy's state and target each tick:

- An enemy in CHASE, ATTACK or DIVE at a player who is up is _engaged_ with that player for the day.
  One that only saw them (INVESTIGATE, SEARCH) is not, so sneaking past stays the clean way.
- Back to IDLE or PATROL while alive, with the player still up: **FLED**.
- At dusk, every enemy engaged with a player that day and not killed: **LEFT_ALIVE**.
- One enemy counts once per player per day, whichever source is larger. The larger one tops it up;
  it is never added twice. Kills add nothing.
- Only kinds that appear in some zone's enemy table count (the Hollowman's own). Wild chihuahuas
  and the practice dummy do not.
- **POI**: a POI definition gets an optional `mark`, given once per POI per player per day to a
  player who enters its radius. Only two hostile places have one (Hollowed Campsite 2, Bone Cairn
  3), so exploring is not punished.
- **NEST** is defined as data and wired to nothing until nests exist.

Each point of Mark remembers the enemy kind and the zone that gave it.

**Carry-over.** After a night survived, each player keeps `keepAfterDawn` (25%) of their Mark,
rounded down. After a team wipe (`TEAM_WIPED`, then the jump to dawn), they keep all of it. The
day's records (who went for whom, POIs entered) reset at dawn.

**Rewards use the player's own Mark.** The multiplier is `min(maxMultiplier, 1 + perMark × mark)`
(0.02 per point, capped at 2). It applies only at night outside firelight, where the night bonus
already applies:

- XP: the killer's multiplier on top of `nightOutsideLightMultiplier`.
- Loot: the opener's multiplier on top of `nightDark` for rarer finds.

Drops from a kill have no known opener and stay as they were. The loot roller's older `perMark`
stays 0: one multiplier, from content, not two.

**The wave uses the room's total.** It is `min(maxTotal, round(perMark × total × N^(e − 1)))`, with N
players and `e = 0.5`. A room of equally marked players therefore brings √N times one player's wave,
not N times. For a hard day each (three enemies left alive and one hostile place, 12 Mark):

| Players | Room total | Wave |
| ------- | ---------- | ---- |
| 1       | 12         | 6    |
| 4       | 48         | 12   |
| 10      | 120        | 19   |

The wave never exceeds `maxTotal` (24), and at most `liveCap` (8, sized for a phone) are alive at
once. The rest queue and come one per `spawnEverySeconds` (4) as others fall.

**Who comes.** At nightfall the queue is planned with the seeded RNG (`night-waves` fork):

- With `angeredShare` (0.7), a kind the players angered today, weighted by the Mark it gave.
- Otherwise, a NIGHT pick from the enemy tables of a zone the Mark was earned in, weighted the same
  way.

Each falls back to the other if one is empty, so players recognise who comes.

**Where they come from.** A ring around camp, from `minFromCamp` (26 m, beyond the fire's light) to
`maxFromCamp` (80 m). A point must be:

- out of every player's sight (`ai.watched`);
- under almost no light from any source (`maxLight`);
- outside the fire's keep-out;
- walkable;
- not within `fairDistance` (18 m) of any player outside camp.

The ring reaches past the players' 60 m view range: with ten players at camp facing every way, a
26–40 m ring was always in sight and no one ever spawned (found in the perf bench). Each spawn is
sent to camp with `ai.setHome`, so it walks in noticing nothing on the way, then fights as usual.
The fire still keeps it out (ADR 0083).

**Dawn.** The queue empties. Survivors are sent out to `leaveDistance` (100 m, past view range)
and despawn as soon as no one sees them.

## Consequences

- No AI state, event or contract changed. Mark reads `ai.enemies()` and `ai.view()`, and the wave
  is a second `ai.useSpawner` hook with its own members. The zone spawner is untouched.
- Additive contracts: protocol `MARK_CHANGED`, `DUSK_SUMMARY`, `MARK_REASONS`. Content
  `mark-source`, `mark-rules`, `poi.mark`, `session-preset.nightWaves`. Sim `SimOptions.nightWavesOn`,
  `sim.mark`, `sim.waves`, `sim.markSync()`, and `sim.skipToPhase()` (tests and tools).
- Budget: `perf:check`'s creatures-at-night room now also has the wave at its cap. A whole LONG
  night (300 s) at the cap with 10 bot players, zone creatures and wild chihuahuas is recorded in
  the PR.
- Mark set directly (`sim.mark.set`, tools) has no kind or zone, so it brings no wave. Real Mark
  always has a source.
- #51 stays open until the HUD shows Mark.
