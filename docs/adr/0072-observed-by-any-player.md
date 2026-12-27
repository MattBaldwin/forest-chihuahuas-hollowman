# 0072: Observed by any player: one stated field of view, decided by the sim

- Status: accepted
- Date: 2026-12-25
- Issue: #45

## Context

Snot Meat (#50) and Bark Skins (#48) move only when no player is looking at them. The Scare
Director uses the same question for "gone when you look again". Until now the AI asked it inline:
a 50° cone from each player's eyes, re-checked only on perception ticks.

The game is third person, and its view depends on how the phone is held:

- held upright, the portrait rig is a 74° vertical field of view on a 0.46 aspect, from a camera
  4.8 m back, raised and tilted 14° down: tall and narrow;
- held sideways, the landscape rig is 65° on a 2.16 aspect, from 3.4 m back: short and wide.

A creature must never move where any of those screens could show it. The server can't take a
client's word for what it sees.

## Decision

1. **The sim decides alone, from one stated field of view per player.** Each tick, the
   `observation` system (PRE_PHYSICS, order -30, before the enemy AI) fills `observedBy` on every
   entity with the `Observable` component. It uses each connected player's look yaw and pitch from
   the input command that player acts on this tick, so a player who turns holds a stalker on the
   same tick. A client never reports "I see it".
2. **The field of view is a cone that contains every camera view the game draws.**
   - Its half-angle is 60°.
   - Its tip is 5.5 m behind the eyes, against the look direction. Pulling a cone's tip back along
     its axis only widens it, so it contains every camera on the boom, however far collision pulls
     it in.
   - A client test (`apps/client/tests/observation-covers-camera.test.ts`) drives the real camera
     rigs at four aspect ratios (upright phone, sideways phone, 16:9, 2.5:1) and five pitches.
     Every screen point it unprojects, out to the observation range, must be observed by the sim.
     57° with a 5 m pullback already fails it, so the stated numbers are close to the minimum.
   - The test fails if a camera is widened without the field of view.
   - The consequence is honest: the camera behind a player shows what is just behind them, so a
     creature within about 5 m behind them is observed.
3. **Line of sight through static scenery.** Trunks, rocks and the ground hide an entity: one ray
   from the eyes to its centre.
4. **Darkness.**
   - Within `darkViewRange` (12 m) of a player, an entity in view is observed in any light: the
     rendered night is dim, not black, and a shape that close shows.
   - Further out, it is observed only where some visible light reaches it. The threshold is 0.02:
     the faintest light a player still sees, not the 0.3 that counts as lit for creatures that
     answer light. A flashlight's beam (18 m) reaches it at about 16.7 m, the end of the beam the
     client draws.
   - So a light holds a stalker in place, and the dark beyond 12 m is where things move.
   - Spawn points ignore darkness (`pointObserved`): a creature never appears where a screen could
     show it, however dim.
5. **Range per entity** (`Observable.range`, capped by `maxRange`, 60 m). The AI's stalkers use
   its `playerViewRange`.
6. **Cost.** Observables are bucketed each tick into a 16 m grid, and each player tests only the
   cells within the observation range. Lighting is asked once per entity per tick, and only for
   one beyond the dark view range and otherwise in view. Ten players and dozens of observables
   cost a few hundred cheap tests a tick.

The AI's old inline cone (`watchedBy`, `playerViewHalfAngleDegrees`, `playerEyeHeight`) is
removed. A stalker now reads `observedBy` every tick (only its foes' eyes count), and the spawner
asks `pointObserved`.

## Amendment (#48): cover, from where the camera is

Supervisor review of #45: a player sees from the camera, 1.5 to 5 m behind them and over a
shoulder, and a creature half behind a trunk still shows its head or sides. One ray from the eyes
to the centre would let a creature move in plain sight in both cases.

- An observable now has a `radius` and a `top`.
- It is unseen only when every line is blocked:
  - **from** the eyes and six stated camera places (`cameraPoints`): both shoulders, pulled in to
    1.5 m, the landscape boom (3.4 m) and the raised portrait boom (about 4.7 m back, 1.55 m up);
  - **to** its centre, head and both sides.
- The first clear line ends the test, eyes to centre first.
- Cost: one ray for a creature in the open, at most 28 for one hidden from everywhere, and rays only
  for pairs already in view, in range and visible.
- `apps/client/tests/observation-cover.test.ts` drives the real rigs (both orientations, both
  shoulders) with a trunk beside the player and a thin trunk in front of the creature.

## Consequences

- In open ground, a creature that moves only when unobserved can't close the last few metres on
  a player, whichever way they look: the camera shows a ring around them. It closes in from the
  dark beyond 12 m, behind cover, or while the player looks elsewhere. #48 and #50 design their
  approach around that (cover, darkness, the theft) rather than weakening this rule.
- The stated numbers live in `DEFAULT_OBSERVATION` (`packages/sim/src/observation/observation.ts`).
  A camera change that widens the view must widen them too; the client test says so.
- `Sim.observe` / `Sim.observedBy` / `Sim.observationCost` are additive API for the Scare Director
  and tools.
