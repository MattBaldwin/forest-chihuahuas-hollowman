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
`DUSK_SUMMARY` (to everyone at nightfall: each player's Mark, the room's total, tonight's wave size
and the kinds coming). The wave needs `enemySpawns`. Without it the summary carries `waveOff: 'ENEMY_SPAWNS_OFF'`
and a wave of 0.

**Mark watches the AI; it changes nothing in it.** The `mark` system (GAMEPLAY 56, after the AI and
the fire) reads every enemy's state and target each tick, **by DAY and through DUSK only** (bible:
"hostile daytime encounters"). From nightfall to the next day nothing counts: a wave enemy that
gives up at the fire's edge, or a hostile place entered at night, adds nothing, so kiting by the
fire cannot raise the night's rewards.

- An enemy in CHASE, ATTACK or DIVE at a player who is up is _engaged_ with that player for the day.
  One that only saw them (INVESTIGATE, SEARCH) is not, so sneaking past stays the clean way.
- Back to IDLE or PATROL while alive, with the player still up: **FLED**.
- At nightfall, every enemy engaged with a player that day and not killed: **LEFT_ALIVE**. That
  includes one that was despawned alive (the zone spawner clears far enemies): it is still out
  there.
- One enemy counts once per player per day, whichever source is larger. The larger one tops it up;
  it is never added twice. Kills add nothing.
- Only kinds that appear in some zone's enemy table count (the Hollowman's own). Wild chihuahuas
  and the practice dummy do not.
- **POI**: a POI definition gets an optional `mark`, given once per POI per player per day to a
  player who enters its radius. Only two hostile places have one (Hollowed Campsite 2, Bone Cairn
  3), so exploring is not punished.
- **NEST** is defined as data and wired to nothing until nests exist.

Each point of Mark remembers the enemy kind and the zone that gave it.

**Enemies by serial, not by entity id.** Entity ids are reused once an enemy is gone, so the day's
records (who went for whom, who was killed, the last state) are kept by a serial that never
repeats. An id seen again after its enemy went is a new enemy: a killed enemy's record cannot stop
the next one with its id from counting.

**Frozen at nightfall.** When dusk ends, the day's LEFT_ALIVE is counted and the night is frozen
(`mark.tonight()`): the players (every connected one, downed or not), their total, and the kinds
and zones angered. The summary announces exactly that, and the wave is planned from exactly that,
so what is announced is what comes. The multiplier is stable through the night too. A game
started at night has no nightfall: the wave then takes the same numbers at once.

**Disconnects.** A player's Mark is kept on their player entity, which stays through a reconnect
window (`setPlayerConnected`). Disconnected at nightfall, they are not in the summary, and their
Mark brings no wave that night: the players left do not face a wave for someone who is not
there. Back during the night, they get their Mark again on joining (`MARK_CHANGED`, `SYNC`), and
their own multiplier applies; the frozen wave does not change. At dawn their Mark fades like
everyone's (or is kept whole after a team wipe). A player who leaves for good is removed, and
their Mark with them.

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

**Who comes.** At nightfall the queue is planned from the frozen night with the seeded RNG
(`night-waves` fork):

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
  `sim.mark` (with `tonight()`), `sim.waves`, `sim.markSync()`, and `sim.skipToPhase()` (tests
  and tools).
- The first spawns of a game cost a long tick (about 42 ms with the wave, 16 ms without, in the
  10-player room), probably the lazy walkable grid being built. #377 builds the camp's surroundings
  while loading.
- Budget: `perf:check`'s creatures-at-night room now also has the wave at its cap. A whole LONG
  night (300 s) at the cap with 10 bot players, zone creatures and wild chihuahuas is recorded in
  the PR.
- Mark set directly (`sim.mark.set`, tools) has no kind or zone, so it brings no wave. Real Mark
  always has a source.
- #51 stays open until the HUD shows Mark.

## Before a burning fire (#394)

The wave's home is camp, and a burning fire's keep-out (ADR 0083) covers all of it. Every spot a
patrol could pick there was refused, the patrol counted as blocked, and the wave idled where it had
spawned. `AiRuntime.summon` now calls an enemy to a place, and an enemy whose home lies in the
keep-out lays siege to it (`ai/firelight.ts`):

- It comes in to the nearest spot it can stand on outside the safe zone and outside light it avoids,
  running while it is more than 20 m from there (a wave starts up to 80 m out), and then walks.
- At the edge it goes round at a walk, looking in. The edge is looked for again twice a second, so
  it moves in as the fire burns down. With the fire out it walks into camp.
- Someone by the fire whom it is alert to is kept in view: those after the same target stand in a
  row along the edge, 4 m apart, each pacing. Places in light from elsewhere, water or a wall are
  left out. Someone who steps out is chased, and at most two strike at once (ADR 0087).
- Nothing waits. One that gets nowhere for a second, or meets light it avoids, turns round, and if that
  way is shut too it draws back 4 m into the dark. Exceptions are the rules that hold it still:
  being watched, a stun, its own attack.
- A summoned enemy heeds whoever it meets once inside its leash, where `setHome` heeds no one until
  it is home.

- The row's middle is where that someone looks, not where they stand, and it drifts 9 m to and fro in
  60 s: they come and go. Otherwise the wave could stand behind the camera all night: a player who looked along the
  trail for four minutes saw nobody. They walk there round the edge; nobody is moved.
- `waves.atLeast` (0 in the content, `SimOptions.nightWaveAtLeast` for one game) come even without any
  Mark, from the tables of the zone camp is in. Who beat every visitor by day had an empty night.
- A Hollowed on the move is heard: an emitter with `onTheMove`, slowed steps through the leaves.
- Nobody standing in the safe ground is struck: from outside it no one gets a turn at them, and it is prowled
  round instead. Up to 0.9 m inside the edge they used to be, though the light said otherwise. A blow already on
  its way is broken off as they step in, and hits nobody there: before, it still landed, at any fuel level. An arm's
  length outside the safe ground they still strike.
- What looks lit is safe, and the other way round. The fire's light hardly falls off until it ends, 1.2 times as
  far out as its radius (`scene-lighting.ts`), so earth and grass are warm up to the edge of the safe ground at
  every fuel level. Before, that edge was dark at 8.9 m with a full fire, lit to about 5 m. Among the few lamps
  that are really lit, a low fire counts as a full one, or a nearer lantern would take its light away.
- `CampfireState.embersLeft`, of `embersFor`, tells clients how long fuel alone still lights it again: every
  second, and on the tick it is over. The coals of a dead fire glow by it (`emberGlow`), deep orange-red with a
  slow uneven pulse, down to grey ash exactly then. The fire's own light, low over them, shows the stones and a
  step of ground, 1.4 m at most, so it does not look safe. No light, draw call or shader is added. The flame's last light goes over into theirs in
  half a second (`DIES_DOWN`), drawing only: the ground is safe no more on the sim's tick.
- Struck by someone standing inside the light, where it may not follow, it backs 1.8 m further out for
  6 s, and then comes to the edge again.
- The fire burns out: they come in and circle, but nobody strikes for `breathSeconds` (13), and for
  `aloneSeconds` (25) after that one at a time, even if struck. Without it whoever let it go out was
  down 7 to 12 s later, before knowing why. For `embersSeconds` (30) fuel alone lights it again, no
  starter needed, and coming back it gives the same breath while its light grows. All three are the
  camp fire's content, and 0 by default. They hold for anyone within twice its light's radius.
- At dawn each is sent to a spot it can stand on, as near straight out as there is one, nearer than
  `leaveDistance` if need be. Sent into water or off the map it had no way to go, and stood by the
  fire all the next day.

Nothing here names a kind of enemy: it follows from `fearsFire`, `light` and `ai` in its content.
Fliers keep to their perches.
