# ADR 0092: The light goes where the body faces

- Status: accepted (owner's decision)
- Date: 2026-12-28
- Issue: #413
- Related: ADR 0053 (turn to move; this changes its decisions 2 and 8), #32 (light sources), #240

## Context

Since ADR 0053 the body turns to where it walks, but a player's flashlight went on pointing where
the camera looks. Walking across the view, the light left the hand sideways; running towards the
camera, it pointed out of the runner's back. The owner: "The flashlight should follow the direction
the player is facing, instead it always faces forward and looks odd."

Other players' lights already followed their bodies on screen, because their look isn't sent, while
the rules lit the way they looked. What was drawn as lit and what counted as lit could differ.

## Decision

1. **A light points along its holder's `Transform.yaw`**, for the rules (`aimOf` in
   `light/lights.ts`) and on every screen. Up and down it follows `Look.pitch`, as before.
2. **Standing still with a light on, the body comes round to the look**, at 300 degrees a second
   (`lookTurnRate`): half way round in 0.6 s. Without this nobody could look about at night. With
   the light off a standing body keeps its facing and the camera orbits freely, as in ADR 0053.
3. **Stopping turns nobody.** Someone who ran towards the camera and lets go stays facing it until
   the view turns more than 2 degrees (`lookSlack`) from where it was as they last walked
   (`MoverState.viewHeld`). From then on the body goes with the view until they walk again.
4. **Fights, blocks and dodges are as they were.** The body turns to the aim there already, and the
   light goes with it.
5. **Nobody stands in their own beam.** The holder of the shadowed flashlight and all they hold are
   on a render layer of their own (`keepFromOwnBeam`), which that lamp's shadow camera leaves out.
   In a blow the arm, back or club came between lamp and ground and cut the beam along a straight
   edge. Everybody else still throws a shadow in it, and the holder still does in every other light
   that throws them.
6. **Towards the camera the drawn light lands near.** Aimed as far off as the crosshair, it lit the
   ground behind the camera, and the lamp looked switched off. The more the body faces the camera,
   the nearer it lands, down to a metre beyond the hand, or less with the camera close in. Only the
   picture does this. The rules' light reaches on, so the picture may promise less than the rule,
   never more.
7. **Contracts.** `Look` still means where the camera looks, and `Transform.yaw` where the body
   faces. Nothing is added to the protocol. `AuthoritativeMotion.lit` (optional) takes the light's
   state from the snapshot into the client's prediction, which runs the same rule; `viewHeld` comes
   from its own history. Someone who joins again starts without one, on both sides.

## Consequences

- What is drawn as lit is what the rules count as lit, for every player. The one exception is the
  viewer's own light towards the camera, which is drawn shorter (6).
- A player can't light one way while walking another. To see what is behind, they stop or turn.
- Someone standing and looking round with a light on now changes `Transform.yaw`, which is sent.
  The night case of `net-budget.test.ts` (ten lights on, every camera sweeping) goes from 31.3 to
  31.5 kbps of 32.
- When a light is switched, the client learns of it one trip later and may turn the predicted body
  for that long. It is put right without moving the player.
- #240 (send the look for other players' beams) is left with the pitch, which is sent already.
