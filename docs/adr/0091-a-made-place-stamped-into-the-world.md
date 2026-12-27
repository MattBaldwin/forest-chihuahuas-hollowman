# ADR 0091: A made place is stamped into the generated world

- Status: proposed (used only by the look trial, `?look=trial`)
- Issue: #315, for #344

## Context

The look trial draws a composed place: its own ground, trees, tents, logs and tower. The world the
simulation runs in knew nothing of it. Enemies walked through drawn trunks and were stopped by trees
nobody could see (44 of them), things on the ground lay up to 2.2 m under it, and a rule in the
renderer (`steer.ts`) bent the player's input round the drawn trees, which the authority knew
nothing about.

Correcting that in the drawing alone cannot work: rules, client prediction, the AI's grid, sight and
rendering each read the world.

## Decision

- A place is **data**, a `WorldStamp`: ground heights on the world's own 4 m grid, upright posts,
  boxes, resource nodes, sites with their parts, and an oval boundary.
- `stampWorld(world, stamp)` in `packages/worldgen` lays it into a generated world and returns an
  ordinary `WorldData`. Generated trees, cover, logs, sites and nodes inside its rectangle go;
  heights blend into the generated ground over the stamp's `blend` (24 m here).
- Two optional fields are added to `WorldData`: `solids` (boxes) and `bounds`. `isInBounds` answers
  false outside `bounds`, so the AI's grid is solid there and spawns and paths stay inside. No
  system knows of the place or of any content ID.
- The world is made in two workers, the sim's and the page's. Both get the same stamp, so both make
  the same world.
- The trial's `stamp.json` is written from the drawn scene, and a test fails when the two differ.

## Consequences

- One world for rules, prediction, paths, sight and drawing. A test plays the simulation there: the
  player is stopped by what is drawn, cannot leave, and can search and gather; the Hollowed walk
  round trunks and the night wave reaches camp.
- Heights are exact only on the 4 m grid. Between its points the drawn ground differs, by 3 cm in
  the middle case and 41 cm at most; drawn figures and things are lifted by the difference.
- After any change to the trial's trees, props or ground, the stamp has to be written again:
  `WRITE_STAMP=1 npx vitest run tests/look-trial-stamp.test.ts` in `apps/client`.
- Single player only. A server does not send a stamp, so in multiplayer the trial still draws over
  the generated world and still bends the input. #344 has to settle that, by generating places like
  this one for every world.
