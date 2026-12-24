# ADR 0064: A grounded character moves level first

- Status: accepted
- Date: 2026-12-24
- Issue: #294
- Related: ADR 0005 (client prediction), ADR 0027 (wire quantization)

## Context

#294 reported rubber-banding: one correction of 0.14 to 0.45 m when a player landed on a low solid
(a 0.5 m rock, or the camp fire) with 1 to 4 ticks of network delay. With no delay, the client and
the server agreed exactly.

Measured in the prediction harness, no correction over 5 cm came at the landing. Every one came on
the **first steps from standing**.

The cause is in the character move. Each tick the motor asked Rapier's character controller for one
sweep: the horizontal step plus that tick's gravity (`vy · dt`, 5 cm down into the ground, even
while standing). A standing character rests at about the controller's 0.02 m skin. While idle, that
rest height flickers by a tenth of a millimetre from tick to tick. From some of those heights, the
combined sweep goes wrong in one of two ways:

- **It stalls.** The horizontal step is stopped dead by a near-zero ground contact. Through the sim,
  7 of 300 first steps from standing on flat ground were lost. On a 44° slope, a crouch stalled
  halfway up.
- **It sinks.** The sweep misses the ground altogether (no contact reported) and puts the feet one
  gravity step, 5 cm, into it. The character then walks inside the ground, rising 0.1 mm a tick.

A level sweep from the same spots does neither.

The server idles a few more ticks than the client before the first input arrives (the delay), so the
two start from different rest heights. One side stalls or sinks and the other doesn't. That gap
(up to a sprint tick, replayed through the pending inputs) arrives as the correction.

## Decision

`PhysicsWorld.moveCharacter` takes the character's grounded flag from its last move (the motor
passes `CharacterBody.grounded`). A grounded character that isn't rising moves level first, and the
controller's snap-to-ground (0.3 m) keeps its feet down on flat ground, slopes and small drops. If
that level move doesn't end grounded (walking off an edge, or down a slope steeper than the snap
reaches), the move is made again in full, gravity included, as before. A character in the air, or
jumping, always makes the full move.

The client and the server run the same code, so prediction stays deterministic. Nothing on the wire
changes, and neither does bandwidth. A move costs one controller sweep, or two at an edge. Measured
with 10 players sprinting back and forth over the crest of a 44° hill (an edge every few ticks), the
sim tick took 0.21 ms against main's 0.25 ms: a level sweep that doesn't press into the ground is
cheaper, and that more than pays for the second sweep at the crest. Flat ground: 0.20 against
0.23 to 0.26 ms (medians of 7 runs of 1,200 ticks, two rounds).

### Rejected

- **Always level while grounded.** It removed the stall and the sink, but without gravity's reach a
  sprint down a 44° slope left the ground for 12 ticks, and falls off ledges started a tick later.
- **Two passes: level, then the fall.** The same slope and ledge changes. It also moves the collider
  between passes, which changes Rapier's query structure: putting it back cost an existing
  quantized-prediction test an extra 7 cm correction.
- **Retrying level only when the full move lost more than half its step.** Edges and slopes stayed
  identical, but it misses the sink: corrections up to 7.5 cm remained. Retrying on any loss broke
  two existing prediction tests and ledge timing, because the choice between the two moves flips on
  the same sub-millimetre differences.
- **Rapier's normal nudge factor** (1e-3 to 1e-2): 6 to 9 stalls in 300, no better.

## Consequences

- A step from standing is never stalled (`ground-stall.test.ts`: 0 of 300, 7 before).
- At a 0.5 m cylinder, from 8 directions, walking and sprinting, with 1, 2 and 4 ticks of delay,
  exact and wire-rounded: the worst correction is 1 mm. It was 0.45 m.
- What it keeps, through the sim, against numbers measured on main (`grounded-move.test.ts`):
  - Downhill over a crest at 44° and 30°, walking, sprinting and crouching: never in the air, speed
    along the slope within 2% of main (44°: 4.93, 8.67 and 2.27 m/s).
  - Off 0.25, 0.35 and 0.6 m ledges, over 12 starts each: the same ranges of air time and of ticks
    from the edge to landing as main. Whether a sprint off 0.35 m snaps or falls 3 ticks depends on
    where the stride meets the edge, on main as now (4 of 12 fall in both). Off 0.6 m, a walk lands
    4 to 8 ticks after the edge and a sprint 5 to 6, as on main.
  - Slopes of 46°, 50° and 60° and a trunk: never climbed (main and now: under 5 cm of give).
  - The 44° slope is walked up and over in every gait. On main, a crouch stalled halfway.
- There is no downed state in the sim yet. Crouching uses the same motor and is covered above.
- Existing prediction, determinism, physics and multiplayer-latency tests pass with their bounds
  unchanged.
