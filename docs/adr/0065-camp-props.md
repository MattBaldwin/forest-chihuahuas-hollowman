# ADR 0065: Camp props are content, placed by worldgen, and solid

- Status: accepted
- Date: 2026-12-24
- Issue: #280
- Related: ADR 0060 (the camera world), ADR 0064 (a grounded move is level first)

## Context

Players walked through the camp fire and the lantern post, and so did the camera. Both were drawn by
the client at hard-coded spots ((0, 0) and (1.5, −1.5)), and nothing in the sim knew they existed.
The static colliders the sim, server, client prediction and camera share all come from
`worldColliders(world)`.

## Decision

1. **A `camp-prop` content type.** Each prop has an offset from the camp centre, a yaw, the camp tier
   it appears at, a collider (upright cylinder: radius, height, `standable`), and a visual: the
   `CAMPFIRE` view, or a glTF `MODEL` with a scale and an optional `lamp` (where its light hangs, in
   metres, in the prop's frame). A new prop is one file. The tent (#55) and built structures (#53)
   take the same path.
2. **Worldgen places them** (`camp-props.ts`): starting-tier props in id order, on the terrain, in
   `WorldData.campProps`. `worldColliders` appends one cylinder per prop. The sim, the server, the
   client's prediction and the camera world all read it from there, and the client draws from the
   same list. The world's content hash covers the props, so a changed prop is a new world version.
3. **The props:**
   - **Fire ring:** r 0.9 m, 0.5 m tall, so it can't be stepped onto (autostep is 0.35 m).
   - **Lantern post:** r 0.28 m, measured at its foot, and 3.1 m tall. It moves from (1.5, −1.5) to
     (3.8, −5). At (1.5, −1.5) one spawn slot was 0.34 m from it, and the first player's
     flashlight burned a hot spot on its foot. Five other spots were tried with night spawn
     captures in both orientations (`docs/screenshots/camp-props-280/`). Portrait shows only
     about ±23° from the view's centre, so the post has to stand well ahead and a little to one
     side. At (3.8, −5) it is 5.3 m from the first spawn, right of the player and clear of the
     touch HUD in both orientations. Its arm points right, turned about 20° toward that view
     (yaw −0.55), so the lantern lights the post's visible side. Its light now hangs at the
     lantern on the arm; before, the light sat in the air beside the post. The lantern style
     goes from 4 to 40 cd: at 4–25 cd, seen through the night fog about 10 m away, it lit no
     pool on the ground. It still uses one pooled point light, with no new light or shader.
   - **Stash crate** (#38, from #295): r 0.5 m (the stash's reach radius), 0.42 m tall, so it is
     walked round, not stepped onto. Its prop has `role: 'STASH'`: the sim's stash stands where
     that prop does, on the terrain under it, and the client draws the crate from the same prop.
     The sim finds it by role, never by id. `DEFAULT_STASH` keeps the same numbers for worlds
     without camp props (test arenas), and a test holds the two equal. The client's
     `CampStashView`, which placed the crate from the stash's sync event, is gone.
4. **No standing in the fire.** A player can jump about 1.06 m, so a 0.5 m ring can be jumped onto.
   A primitive can say `standable: false`. A character resting on such a top slides off outward at
   up to 5 m/s, and can't push back in. While coming down within 0.4 m of its edge, it can't move
   inward, so autostep can't put it back on. Moving up is never blocked, so a jump over the fire
   still works.
   - I rejected a taller collider (1.3 m). It would stop projectiles over the fire, and at r 0.9 it
     is solid to the camera world, so it would pull the camera in.
   - The slide-off reads geometry, not contacts: the sim's static colliders are compound per chunk,
     and a contact can't say which part it is.
5. **Spawn slots skip solids.** Rings at 2 to 6 m, 10 spots each, in a fixed order. A spot where a
   standing capsule would overlap any static non-terrain collider is skipped, judged on the terrain
   height, so the top of a prop never counts as ground.

## Consequences

- Walking at the fire from 16 directions stops at the stones, within reach (1.6 m) of its edge.
  Jumping at it from 8 directions, letting go or sprinting into it, a player is on top for at most
  5 ticks and ends on the ground beside it. Without the slide-off they stood on the flames for 59
  to 66 ticks of 80.
- The client predicts the slide exactly. With no delay, server and predictor agree tick for tick.
  With delay, the rule adds no correction over the same world without it.
- Ten players spawn clear of every prop and of each other, in the same places every run.
- The camera world gets the props: the post is thin (the camera passes it, like a trunk) and the
  fire ring is solid.
- Worldgen version 6.
