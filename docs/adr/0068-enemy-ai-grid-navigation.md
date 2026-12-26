# ADR 0068: Enemy AI moves by a lazy grid, A* and steering, with no navmesh library

- Status: accepted
- Date: 2026-12-24
- Issue: #44
- Related: ADR 0064 (grounded move level first), #280 (camp-prop colliders), #42 (downed and death)

## Context

#44 adds the enemy AI framework. It covers perception, a state machine, light responses, a spawner
and navigation. Enemies must be stopped by every static collider (trunks, logs, blockers and #280's
camp props) and must find a way round them. Rivers and lakes must be avoided or forded. The sim runs
at 20 Hz in Node on the server, and in the browser in single player. Many enemies can be awake at
once.

The issue allows a navmesh or steering, with an ADR if a navmesh library is added.

## Decision

### Bodies

Every enemy is a Rapier character capsule, sized from its content `body`. The same `character-motor`
system and controller that move players also move enemies. Whatever stops a player therefore stops
an enemy. Steps, slopes, ground snapping and ADR 0064's level-first move all apply unchanged. The AI
only sets a desired velocity.

Enemy capsules are in a Rapier interaction group of their own (`ENEMY`). Every character move
filters that group out:

- **Players never collide with enemies.** Player moves are predicted on the client, which has no
  enemy capsules. A collision would mispredict, and the player would snap back on every bump.
  Before this change no collider was in the group, so player moves meet exactly what they met
  before.
- **Enemies never collide with each other.** A crowd of touching capsules cost the controller about
  three times as much: 5.7 ms against 2.0 ms a tick for 40 enemies around 10 players. Enemies keep
  a 0.3 m gap with separation steering instead, a 4 m spatial hash, so O(n).
- Enemies still collide with players' capsules, which is server-side only.
- `tests/prediction.test.ts` holds this to account: a player sprints past and through three enemies
  at a 2 + 2 tick delay, and every correction stays under 1 cm. With the filter removed, the same
  run corrects by 32 cm.

### Navigation

There is no navmesh library. The grid is built from the same `StaticPrimitive` list the physics
world gets (`worldColliders()`), so #280's camp props become obstacles without further work.

- **Lazy grid** (`ai/nav/grid.ts`): 0.5 m cells in 64 × 64 chunks, built only when a query first
  touches them. A cell is solid if:
  - an obstacle footprint is within the clearance (0.3 m), or
  - it is out of bounds, or
  - it is steeper than a 45° slope.

  Otherwise it stores its water depth in 5 cm steps. Each enemy compares that depth to its own
  `maxWadeDepth`, so one grid serves both waders and non-swimmers. Footprints flatten each primitive
  to an XZ capsule: tree cylinders, fallen-log capsules, boxes and spheres.

- **Bounded A\*** (`ai/nav/path.ts`): octile distance, no corner cutting, and a node budget (2,000).
  When the budget runs out, or the goal cannot be reached at all, it returns a partial path to the
  closest cell it reached. Paths are smoothed by grid line of sight.
- **Retry backoff.** After a search that does not reach its goal, the enemy waits before searching
  for the same goal again: 0.5 s, then 1, 2, 4 and at most 8 s (`pathRetrySeconds`,
  `pathRetryMaxSeconds`). A goal that moves more than 2 m is a new goal and resets the wait. Without
  the backoff, an enemy circling an unreachable noise searched 13 times in 20 s; with it, at most 7.
- **Only when needed.** An enemy walks straight at its goal while the grid line is clear. It asks
  for a path only when the line is blocked, it is stuck (under 0.25 m in 1 s), or the goal has
  moved more than 2 m. Path requests are queued. At most 2 searches run per tick, so the cost of a
  crowd is spread over ticks.

### The rest of the AI

- **Thinking is staggered.** Each enemy perceives once every 4 ticks (`(tick + eid) % 4`). It
  decides and presses buttons every tick.
- **The same combat rules as players.** Enemies act through `CombatControl`, the same buttons and
  move axes, so the combat core judges what they do.
- **Turning and committing (#310).** Each enemy turns at most `turnRateDegrees` a second (300 by
  default) and, during an attack's wind-up, at most `attackTurnRateDegrees` (120). From the strike
  until the attack ends it does not turn at all. `ATTACK_STARTED` gains three optional fields, so a
  client can animate the attack rather than snap: `move` (`<moveset id>:<kind>`), `yaw` (its facing
  as the attack starts) and `turnRate` (the wind-up turn limit, radians a second; absent for
  players).
- **Leash.** An enemy that gives up a chase at its leash walks home noticing nothing until it is
  back within its patrol radius plus 2 m. It never pays attention to anything outside its leash.
  Without this, a slower turn let it re-notice the player it had just left and follow them off its
  leash again.
- **Light is what the player sees.** The light an enemy answers (stun, avoid, vulnerability) and
  sees by is blocked by static geometry: each source that would light the point costs one static
  ray. The flashlight's content cone is 38°, the widest beam the client draws (19° each side on a
  phone held upright, as the owner plays; 16° sideways). Sideways, the sim errs a few degrees in
  the player's favour. A client test checks the cone against both beams, and any look setting
  with an `upright` twin is tested both ways.
- **Why a blow did nothing.** A hit on a `VULNERABLE_ONLY_IN` creature outside its light carries
  `immune: 'UNLIT'` on `ENTITY_DAMAGED` (additive), so the client can show the player why.
- **Not only enemies.** Nothing in the framework assumes a creature is hostile to players. Who it
  fights is its content `faction`: on `PLAYERS` (companions, #66) it hunts Hollow fighters and never
  a player, and the stalker rule counts only its foes' eyes. Navigation, steering, perception and
  light responses are the same for every faction. The names (`enemy` content type, `spawnEnemy`,
  the `ENEMY` collision group) are historical; the group also keeps friendly creatures out of
  player prediction. Two things are left for #66: a home that follows its player (the leash
  measures from `home`), and spawning by something other than the zone spawner, which only manages
  what it spawned itself.
- **Being downed is a query.** Whether a target counts is `isTargetable()` in `ai/targets.ts`. #42
  can change it without touching states or perception.

## Consequences

- **Measured cost** (local, generated world, 40 enemies chasing 10 players):
  - `enemy-ai` plus `enemy-movement`: about 0.33 ms a tick.
  - The whole tick: about 2.6 to 3.1 ms (0.45 ms with no enemies), mostly the character
    controller at about 0.04 ms per mover, the same as a player. A tick has 50 ms.
  - Memory: about 3.9 KiB of heap per enemy, measured as 400 enemies after 200 ticks. That
    includes its ECS entry, Rapier capsule, brain and its share of the nav chunks (4 KiB a chunk).
  - `tests/ai-cost.test.ts` checks the work counters: perceptions, rays, searches and nodes. It
    does not check wall time.
  - Building a chunk the first time costs a few milliseconds once. Chunks are kept for the session.
- **No new dependency.** Code is shared between the browser and Node.
- **Limits:**
  - The grid is 2-D. A bridge or overhang would need layers. There are none in the world today.
  - Steering is not full local avoidance (RVO). Crowds jostle a little.
- **Visual difference:** enemies can overlap a player slightly in a scrum, since players pass
  through them. It reads as melee contact. Revisit if the owner dislikes it. (Amended by ADR 0073:
  bodies now push each other softly.)
- **Future:** if levels gain floors, or crowds need better flow, swap in a navmesh behind
  `findPath` and the runtime's `requestPath`. The states never see paths.
