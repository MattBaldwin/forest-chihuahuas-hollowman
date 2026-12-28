# ADR 0089: Bodies at rest skip the character controller

- Status: accepted
- Issue: #381

## Context

The night bench (10 players, creatures, chihuahuas and a full wave) ran at 2.45 ms a tick against
a 2.5 ms budget. Profiling showed the cost was not the lights (#375), as #381 first guessed, but
the character motor: about 1.5 ms. It moves every body through Rapier's kinematic character
controller each tick, about 33 bodies at about 32 µs each. Half of them wanted no move at all. They
were enemies and chihuahuas standing still, yet each still paid for a controller sweep (about
19 µs) that left it where it was.

## Decision

The character motor skips a body **at rest**. A body is at rest when all of these hold:

- it is not a player's;
- it is grounded;
- it wants no move: zero horizontal velocity and no vertical speed;
- its last controller move, with no move wanted, left it exactly where it was (in practice, 99.6 % of
  such moves do).

A skipped body keeps its position, its grounded flag and its physics body exactly as they were.

It moves again, through the controller as before, on the tick that any of these happens:

- it wants a move: its AI or anything else sets a velocity (this is how a shove or knockback would
  reach it; the sim has none for enemies today);
- its position is not where the motor left it: a teleport, or a placement by another system;
- it is not grounded;
- the static world changed anywhere: `PhysicsWorld.staticEpoch` counts colliders added or removed
  through `PhysicsWorld` (doors, walls, structures). This is global, not only near the body, which
  is simpler and errs towards waking. Nothing comes to rest on the tick of such a change (#401):
  physics queries meet a new collider only from the next step on, so that tick's move says nothing
  about it;
- a player's capsule comes within 0.5 m beyond the two radii. Players' capsules are the only bodies
  a non-player's move collides with: enemy capsules stop no character's move (#44), so another
  enemy can never push one;
- its recheck tick: every 10 ticks, staggered by entity id, a resting body moves anyway. This is a
  backstop for any cause the list misses.

Players never rest. They keep the shared path that client prediction replays, unchanged.

Everything here is sim state and the tick number: no clock, no randomness. The rest record lives in
the motor system's closure, not in a component, so no shared contract changes. A rest that is lost
(a new sim) only means one ordinary move. `PhysicsWorld.restBodies` switches the skip off, for
tests and the bench to compare.

## Consequences

- A body the controller would leave where it is now costs nothing, and the game plays exactly the
  same. Asked again with nothing changed (no move, the same static world, no player's capsule in
  reach), the controller gives the same answer, so skipping it changes no bit of the state. A test
  plays a fight with and without the skip and finds every body at exactly the same place each
  tick. A whole bench night, with and without, ends with every entity in the same place, state
  and health.
- Static colliders must be changed through `PhysicsWorld` (`addPrimitive`, `addHeightfield`,
  `removeStatic`), never through `world` directly, or resting bodies won't notice.
- Rejected (#401): the same skip for a body that wants a move but is held in place, pushing straight
  into a trunk. Such a move costs some 600 µs against 40 for a walking body, but asked again with
  nothing changed the controller does not always give the same answer: 27 of 12,641 held moves in
  random worlds where nothing else moved. The cure is that nobody keeps pushing.
- Rejected: a cheaper controller for idle bodies (a different path could disagree with the full
  one), and raising the budget or changing the bench.
