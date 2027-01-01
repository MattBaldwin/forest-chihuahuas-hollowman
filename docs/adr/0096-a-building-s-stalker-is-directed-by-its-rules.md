# ADR 0096: A building's stalker is an ordinary enemy, directed by the building's rules

- Status: accepted
- Issue: #485 (part A: the rules)

## Context

Buildings to explore (#485) have one task each. Starting it wakes a stalker that walks the rooms,
hears running and the task's noise, searches, leaves and comes back, and cannot be killed. Players
hide (enter, peek, leave), and being caught is the same as dying. The rules need the building's
rooms, doorways and hiding places, which the enemy AI (#44) knows nothing about. Everything must
stay data driven (no content id in a system), use the seeded RNG and change shared contracts only
additively.

## Decision

- **Two content types.** `building` holds rooms (boxes in the building's own frame), doorways,
  hiding places (`WARDROBE`, `UNDER_BED`, `CURTAIN`), the task socket, item spots, the chest (a
  loot table, `fixedOdds`), the stalker (an enemy), the outside spot and where the crew waits.
  `building-task` holds the task: `FETCH_AND_PLACE`, `HOLD` or `SET_IN_ORDER`, with the items to
  place and an optional hold (seconds, noise). Schema checks: every room has a hiding place, a
  door leads outside, every room can be reached, and every point lies in its room.
- **The stalker is an ordinary enemy body** with two additive fields: `unkillable` (its health
  floor is its maximum) and `stalker` (wake, arrive, warning, search, lean, leave and return
  times, hearing and catch distances). Its walk and chase are the enemy's `walkSpeed` and
  `runSpeed`.
- **One generic AI state, `DIRECTED`,** plus `AiRuntime.direct(eid, directive)`. The building's
  rules (`packages/sim/src/buildings/buildings.ts`) choose where it goes and at what pace. The AI
  keeps perception, path finding and steering. The AI also gains two additive hooks: `concealed`
  (a player in a hiding place is neither seen nor heard) and a per-fighter `sightedAt`, which the
  rules read to decide "it sees you".
- **A building system** at GAMEPLAY 60 (after the AI has perceived, before channels advance)
  tracks who is inside, hiding, the held task and the stalker. Hiding places, the socket and
  the chest are interaction providers (`HIDING_SPOT`, `TASK_SOCKET`, `BUILDING_CHEST`). Peek and
  leave are two intents.
- **The warning rule is the one the tests hold hardest.** Nobody is caught without a
  `STALKER_WARNING` at least `warnSeconds` before: heard outside (it comes in `arriveSeconds` ≥
  `warnSeconds` later, a schema check), heard on stepping in while it is about, and near.
- **Caught is dying.** `DownedRules.respawnNow(eid, 'CAUGHT')` takes the same path as bleeding
  out: the pack is left where they were caught and they wake by the fire, with no revive window.
  So a game with buildings needs the downed rules, and `createSim` refuses one without them.
- **Tension rises by data, not by code:** from its second search of a visit it is drawn to a
  hider's room and stands at their hiding place (`lingerShare`, `lingerSeconds`,
  `STALKER_LINGER`), it comes back sooner late in the hunt (`lateAfterSeconds`,
  `lateReturnAfter`), and a long hold comes in stretches that end in an event
  (`BUILDING_TASK_STAGE`) with its noise rising through each (`stages`, `noiseStartShare`).
- **After a catch it leaves,** and returns later like after a quiet spell. Otherwise it waits at
  the door for whoever comes back.
- **The crew waits outside** as data: `BUILDING_ENTERED` carries the wait spot (crew members have
  no bodies in the sim; the client parks them there).
- **The chest**: one roll per player per building per day. The building resets at the first
  dawn with nobody inside.

## Consequences

- A new kind of task is a new `kind` value handled in one place (the socket provider). A new
  building is content only. Its walls come from its model (part B); tests use boxes.
- The AI's `DIRECTED` state can serve any future scripted enemy; it changes nothing for others.
- Shared contracts changed additively only: new target kinds, refusals (`SEEN`, `LOCKED`,
  `NOTHING_TO_PLACE`), respawn reason `CAUGHT`, events, intents, `LootContext.fixedOdds`, system
  `buildings`.
