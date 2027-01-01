# Buildings to explore (#485)

A building holds one task. Starting it wakes the building's stalker. Finish the task and its chest
opens. Everything here is data: `packages/content/src/defs/building/`, `building-task/`, the
stalker in `enemy/` and the chest's tables in `loot-table/`. The rules live in
`packages/sim/src/buildings/buildings.ts` (ADR 0096).

## The rhythm

1. **Quiet.** Nobody is inside. Once someone steps in, the cabin is **asleep**. The task's items
   lie in its rooms (spots chosen by the seed).
2. **Start the task** (set the first item, or start the hold) and the hunt is on. After
   `wakeAfterSeconds` the stalker is **heard outside** (a `HEARD` warning). It comes in
   `arriveSeconds` later, never sooner than its warning time.
3. **Inside** it walks the rooms and searches each one. Half the time (`stopAtHideShare`) it stops
   at a hiding place. Its first search of a visit is plain. From the second on, seven rounds in
   ten (`lingerShare`) take it to the room where someone hides, and it stands at their hiding
   place for 3–5 s (`lingerSeconds`; `STALKER_LINGER`: breathing, a hand on the curtain). Keeping
   still is always safe. It hears a player running within `hearRadius`, through walls (and comes to them at a run, `runsToRunning`), and the task's
   hold within its `noiseRadius`, and goes to look. A player within `nearRadius` gets a `NEAR`
   warning. Its steps sound through walls (`STALKER_STEP`, with where it is).
4. **Seen, it chases** at its run speed. That is faster than a player's walk and clearly slower
   than their sprint, and the sprint costs stamina, so running buys a room, not an escape. Out of
   sight for `loseAfterSeconds`, it searches where it last saw them.
5. **Hiding.** Nobody can get in while it is looking at them (`SEEN`). Hidden and still, they are
   neither seen nor heard. Peeking while it stands at their spot makes it lean in: stop peeking
   within `leanSeconds` or be caught. Moving the stick, or `HIDE_LEAVE`, comes out.
6. **Caught** is the same as dying: the pack lies where they were caught and they wake by the
   fire. There is no revive window. After a catch it leaves.
7. With nobody seen for `leaveAfter` seconds, it **leaves**. It **comes back** after `returnAfter`
   seconds while the task is not done (after `lateReturnAfter` once it has been inside
   `lateAfterSeconds` over the hunt), sooner while someone works the hold (each second held cuts
   `drawnBackPerHeldSecond` of the wait left).
8. **Done:** it turns back and stays away. The chest gives each player **one roll per building per
   day**. At the first dawn with nobody inside, the building resets (task, items, chest).

**The rule that matters most:** nobody is caught without a warning at least `warnSeconds` (2.5 s)
before. The tests check it over fifty seeds of careless players.

**Crew** chihuahuas wait at the building's `crewWait` spot by the door while their player is
inside (`BUILDING_ENTERED`): they would give the player away, and nothing fights inside.

## The generator cabin

Four rooms round a middle wall, a front and a back door, and a hiding place in every room. Find two
batteries, set them in the generator, then crank it for 60 s, in three stretches of 20 s. Each
stretch ends in a clunk and a light coming on (`BUILDING_TASK_STAGE`). The crank grows louder through
a stretch (8 m to 16 m). Stopping keeps what is done, and the progress shows.

| The stalker (`enemy.cabin-stalker`)      |                                              |
| ---------------------------------------- | -------------------------------------------- |
| Walk / chase                             | 1.4 / 4.6 m/s (player walk 3.6, sprint 6.4)  |
| Heard outside after the task starts      | 6 s, then in 4 s later                       |
| Warning before any catch                 | at least 2.5 s                               |
| Hears running / near warning             | 12 m (comes at a run) / 9 m                  |
| Search a room / stand at a hiding place  | 5 s / 3 s; stops at one in half the rooms    |
| Peeking while it stands there            | caught 1 s later unless back in              |
| At your hiding place (second search on)  | 7 rounds in 10, for 3–5 s                    |
| Leaves after nobody seen / returns after | 20–35 s / 20–40 s; 15–25 s after 90 s inside |
| Catch reach                              | 1.1 m                                        |
| Killable                                 | no                                           |

Measured in the box arena, fifty seeds for each kind of player (the test holds the first two):

| Player                                                                                 | Never caught | Time inside (median) |
| -------------------------------------------------------------------------------------- | ------------ | -------------------- |
| Careful: hides on `NEAR`, keeps still, out once it has gone                            | 50 / 50      | 133 s                |
| Hasty: runs everywhere, hides 1.5 s late, peeks for 2 s, out as soon as it is 10 m off | 25 / 50      | 114 s                |
| "Human": hides 1 s after `NEAR`, peeks once a hide, one time in three out 3 s early    | 27 / 50      | 125 s                |

Everyone finishes in the end (being caught costs the pack and the walk back).

## The chest's odds

One roll by tier, at **fixed odds**: no ring, night or Mark scaling.

| Tier      | Chance |
| --------- | ------ |
| NORMAL    | 40 %   |
| UNCOMMON  | 30 %   |
| RARE      | 18 %   |
| EPIC      | 9 %    |
| LEGENDARY | 3 %    |

Each tier is its own table (`loot-table.cabin-chest-<tier>`) of that rarity's items: RARE holds
the Ranger's Pry-Axe, LEGENDARY the Heartwood Sliver. The odds are tested over 10,000 rolls of
the shipped chest, counted by each drop's rarity. Out in the forest the same items are in
`loot-table.gear` from the ring the bible gives their rarity (RARE from ring 3, EPIC from 4,
LEGENDARY only in 5).

Three items wait for the figure to show them: the Drowned Man's Waders (RARE) and the Cairnstone
Coat (EPIC) until it wears them, the Orchard Pruning Hook (EPIC) until it has a two-handed grip.
They drop nowhere until then, and the EPIC tier gives a RARE thing instead (so RARE comes up
27 % of the time, EPIC never).

## Adding a building

Add a `building` and (if new) a `building-task` in content, placed by the world (part B) with its
model's walls. The schema checks that every room has a hiding place, a door leads outside and
every room can be reached. No code changes.
